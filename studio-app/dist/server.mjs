// src/server.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
var __dirname = path.dirname(fileURLToPath(import.meta.url));
var APP_URI = "ui://bestseller-book/studio.html";
function parseArgs(argv) {
  let pluginRoot = path.resolve(__dirname, "../..");
  let dataDir = path.join(pluginRoot, ".studio-data");
  for (const arg of argv) {
    if (arg.startsWith("--plugin-root=")) {
      pluginRoot = path.resolve(arg.slice("--plugin-root=".length));
    } else if (arg.startsWith("--data-dir=")) {
      dataDir = path.resolve(arg.slice("--data-dir=".length));
    }
  }
  return { pluginRoot, dataDir };
}
var { pluginRoot: PLUGIN_ROOT, dataDir: DATA_DIR } = parseArgs(process.argv.slice(2));
var RECENT_FILE = path.join(DATA_DIR, "recent.json");
async function loadRecentState() {
  try {
    const raw = await fs.readFile(RECENT_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      lastProjectDir: parsed.lastProjectDir,
      recentProjects: Array.isArray(parsed.recentProjects) ? parsed.recentProjects : [],
      preferredVersion: parsed.preferredVersion === "v1" ? "v1" : "v2"
    };
  } catch {
    return { recentProjects: [], preferredVersion: "v2" };
  }
}
async function saveRecentProject(projectDir, version) {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const state = await loadRecentState();
    const normalized = path.resolve(projectDir);
    const list = [normalized, ...state.recentProjects.filter((p) => path.resolve(p) !== normalized)].slice(0, 12);
    const next = {
      lastProjectDir: normalized,
      recentProjects: list,
      preferredVersion: version ?? state.preferredVersion ?? "v2"
    };
    await fs.writeFile(RECENT_FILE, JSON.stringify(next, null, 2), "utf8");
  } catch {
  }
}
async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}
async function isDir(target) {
  try {
    const st = await fs.stat(target);
    return st.isDirectory();
  } catch {
    return false;
  }
}
async function isBookProjectDir(dirPath) {
  if (!await isDir(dirPath)) return false;
  const markers = ["STATUS.md", "drafts", "briefs", "sources.txt", "terms.txt"];
  for (const m of markers) {
    if (await exists(path.join(dirPath, m))) return true;
  }
  return false;
}
function parseStatusMarkdown(content) {
  const result = {};
  const lines = content.split(/\r?\n/);
  const fieldMap = [
    ["project", /^[-*]\s*项目[：:]\s*(.+)$/],
    ["stage", /^[-*]\s*当前阶段[：:]\s*(.+)$/],
    ["updatedAt", /^[-*]\s*最后更新[：:]\s*(.+)$/],
    ["completedChapters", /^[-*]\s*已完成章节[：:]\s*(.+)$/],
    ["reworkItems", /^[-*]\s*待返工事项[：:]\s*(.+)$/],
    ["blockers", /^[-*]\s*阻塞问题[：:]\s*(.+)$/],
    ["pendingConfirmations", /^[-*]\s*待用户确认事项[：:]\s*(.+)$/],
    ["nextSteps", /^[-*]\s*下一步[：:]\s*(.+)$/],
    ["notes", /^[-*]\s*备注[：:]\s*(.+)$/]
  ];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    for (const [key, regex] of fieldMap) {
      const m = line.match(regex);
      if (m && m[1]) {
        result[key] = m[1].trim();
      }
    }
  }
  return result;
}
function inferStageId(stageText, artifacts, draftCount, briefCount) {
  const s = stageText || "";
  if (/Stage\s*6|交付/i.test(s)) return "6";
  if (/Stage\s*5|审稿/i.test(s)) return "5";
  if (/Stage\s*4|全稿/i.test(s)) return "4";
  if (/Stage\s*3\.5|简报/i.test(s)) return "3.5";
  if (/Stage\s*3(?!\.)|样章/i.test(s)) return "3";
  if (/Stage\s*2|大纲/i.test(s)) return "2";
  if (/Stage\s*1|书名|命名/i.test(s)) return "1";
  if (/Stage\s*0|立项/i.test(s)) return "0";
  if (artifacts.hasDeliveryNote || artifacts.hasHtmlEbook || artifacts.hasDocx || artifacts.hasEpub) return "6";
  if (artifacts.hasReviewReport) return "5";
  if (draftCount > 2) return "4";
  if (briefCount > 0) return "3.5";
  if (draftCount > 0 || artifacts.hasStyleCard) return "3";
  if (artifacts.hasOutline) return "2";
  if (artifacts.hasTitleList) return "1";
  if (artifacts.hasTopicBrief) return "0";
  return "0";
}
function countEffectiveChars(text) {
  return text.replace(/\s+/g, "").length;
}
function extractFirstHeading(text, fallbackName) {
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    return line.replace(/^#+\s*/, "").trim();
  }
  return fallbackName;
}
async function scanProjects(extraRoots = []) {
  const recent = await loadRecentState();
  const candidates = /* @__PURE__ */ new Set();
  const roots = [
    ...extraRoots,
    process.cwd(),
    path.join(process.cwd(), "books"),
    path.join(os.homedir(), ".gemini", "antigravity", "scratch")
  ];
  for (const p of recent.recentProjects) {
    candidates.add(path.resolve(p));
  }
  for (const root of roots) {
    const resolved = path.resolve(root);
    if (!await isDir(resolved)) continue;
    if (await isBookProjectDir(resolved)) {
      candidates.add(resolved);
    }
    try {
      const entries = await fs.readdir(resolved, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
        const sub = path.join(resolved, ent.name);
        if (await isBookProjectDir(sub)) {
          candidates.add(sub);
        }
        const subBooks = path.join(sub, "books");
        if (await isDir(subBooks)) {
          const bookEntries = await fs.readdir(subBooks, { withFileTypes: true });
          for (const b of bookEntries) {
            if (b.isDirectory()) {
              const bp = path.join(subBooks, b.name);
              if (await isBookProjectDir(bp)) candidates.add(bp);
            }
          }
        }
      }
    } catch {
    }
  }
  const projects = [];
  for (const dir of candidates) {
    if (!await isBookProjectDir(dir)) continue;
    const statusPath = path.join(dir, "STATUS.md");
    const draftsPath = path.join(dir, "drafts");
    const briefsPath = path.join(dir, "briefs");
    const hasStatus = await exists(statusPath);
    const hasDrafts = await isDir(draftsPath);
    const hasBriefs = await isDir(briefsPath);
    let draftCount = 0;
    if (hasDrafts) {
      const files = await fs.readdir(draftsPath);
      draftCount = files.filter((f) => /\.(md|txt)$/i.test(f)).length;
    }
    let name = path.basename(dir);
    let currentStage = "\u672A\u8BB0\u5F55";
    if (hasStatus) {
      const raw = await fs.readFile(statusPath, "utf8");
      const parsed = parseStatusMarkdown(raw);
      if (parsed.project && !/^（.*）$/.test(parsed.project)) name = parsed.project;
      if (parsed.stage) currentStage = parsed.stage;
    }
    projects.push({
      path: dir,
      name,
      hasStatus,
      hasDrafts,
      hasBriefs,
      draftCount,
      currentStage
    });
  }
  return projects.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}
async function countWordlistEntries(filePath) {
  if (!await exists(filePath)) return { exists: false, count: 0 };
  const content = await fs.readFile(filePath, "utf8");
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  return { exists: true, count: lines.length };
}
async function summarizeSources(filePath) {
  if (!await exists(filePath)) {
    return { exists: false, total: 0, verified: 0, pending: 0, unverifiable: 0 };
  }
  const content = await fs.readFile(filePath, "utf8");
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  let verified = 0;
  let pending = 0;
  let unverifiable = 0;
  for (const line of lines) {
    if (line.includes("\u5DF2\u6838\u5B9E")) verified++;
    else if (line.includes("\u65E0\u6CD5\u6838\u5B9E")) unverifiable++;
    else pending++;
  }
  return { exists: true, total: lines.length, verified, pending, unverifiable };
}
async function buildProjectOverview(projectDir) {
  const resolved = path.resolve(projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const rootFiles = await fs.readdir(resolved).catch(() => []);
  const artifacts = {
    hasTopicBrief: rootFiles.some((f) => /选题|立项|topic/i.test(f)),
    hasTitleList: rootFiles.some((f) => /书名|naming|title/i.test(f)),
    hasOutline: rootFiles.some((f) => /大纲|目录|outline/i.test(f)),
    hasFramework: rootFiles.includes("framework.md") || await exists(path.join(resolved, "references", "framework.md")),
    hasStyleCard: rootFiles.some((f) => /规范卡|style/i.test(f)),
    hasReviewReport: rootFiles.some((f) => /审稿报告|review/i.test(f)),
    hasDeliveryNote: rootFiles.some((f) => /交付说明|delivery/i.test(f)),
    hasDocx: rootFiles.some((f) => /\.docx$/i.test(f)),
    hasEpub: rootFiles.some((f) => /\.epub$/i.test(f)),
    hasPdf: rootFiles.some((f) => /\.pdf$/i.test(f)),
    hasHtmlEbook: rootFiles.some((f) => /手机精装版.*\.html$/i.test(f))
  };
  let statusRaw = "";
  let statusParsed = {};
  const statusPath = path.join(resolved, "STATUS.md");
  if (await exists(statusPath)) {
    statusRaw = await fs.readFile(statusPath, "utf8");
    statusParsed = parseStatusMarkdown(statusRaw);
  }
  const briefsDir = path.join(resolved, "briefs");
  const briefMap = /* @__PURE__ */ new Map();
  if (await isDir(briefsDir)) {
    const bFiles = (await fs.readdir(briefsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
    for (const f of bFiles) {
      const fp = path.join(briefsDir, f);
      const txt = await fs.readFile(fp, "utf8").catch(() => "");
      const key = f.replace(/\.(md|txt)$/i, "");
      briefMap.set(key, {
        file: f,
        path: fp,
        title: extractFirstHeading(txt, key)
      });
    }
  }
  const draftsDir = path.join(resolved, "drafts");
  const chapters = [];
  let totalChars = 0;
  if (await isDir(draftsDir)) {
    const dFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
    for (const f of dFiles) {
      const fp = path.join(draftsDir, f);
      const txt = await fs.readFile(fp, "utf8").catch(() => "");
      const chars = countEffectiveChars(txt);
      totalChars += chars;
      const stem = f.replace(/\.(md|txt)$/i, "");
      const matchedBrief = briefMap.get(stem);
      chapters.push({
        file: f,
        path: fp,
        title: extractFirstHeading(txt, stem),
        chars,
        hasTodoMark: txt.includes("[\u5F85\u6838\u5B9E]"),
        briefPath: matchedBrief?.path,
        briefFile: matchedBrief?.file
      });
    }
  }
  const extraBriefs = Array.from(briefMap.values()).filter(
    (b) => !chapters.some((c) => c.briefPath === b.path)
  );
  const figsDir = path.join(draftsDir, "figs");
  let figCount = 0;
  if (await isDir(figsDir)) {
    const figFiles = await fs.readdir(figsDir);
    figCount = figFiles.filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f)).length;
  }
  const wordlists = {
    terms: await countWordlistEntries(path.join(resolved, "terms.txt")),
    banned: await countWordlistEntries(path.join(resolved, "banned.txt")),
    roster: await countWordlistEntries(path.join(resolved, "roster.txt")),
    required: await countWordlistEntries(path.join(resolved, "required.txt")),
    aiFlavor: await countWordlistEntries(path.join(resolved, "ai_flavor.txt")),
    jargon: await countWordlistEntries(path.join(resolved, "jargon.txt")),
    sources: await summarizeSources(path.join(resolved, "sources.txt"))
  };
  const currentStageId = inferStageId(statusParsed.stage ?? "", artifacts, chapters.length, briefMap.size);
  async function readOptionalJson(fileName) {
    const fp = path.join(resolved, fileName);
    if (!await exists(fp)) return null;
    try {
      return JSON.parse(await fs.readFile(fp, "utf8"));
    } catch {
      return null;
    }
  }
  const toneSnapshots = {
    before: await readOptionalJson("tone-before.json"),
    after: await readOptionalJson("tone-after.json")
  };
  return {
    projectDir: resolved,
    projectName: statusParsed.project || path.basename(resolved),
    currentStageId,
    status: {
      exists: Boolean(statusRaw),
      path: statusPath,
      parsed: statusParsed,
      raw: statusRaw
    },
    artifacts,
    stats: {
      chapterCount: chapters.length,
      briefCount: briefMap.size,
      totalChars,
      figCount,
      todoChapters: chapters.filter((c) => c.hasTodoMark).length
    },
    chapters,
    extraBriefs,
    wordlists,
    toneSnapshots
  };
}
function runPythonScript(scriptPath, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn("python", [scriptPath, ...args], {
      cwd,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1"
      },
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}
async function parseSourcesFile(filePath) {
  if (!await exists(filePath)) return [];
  const content = await fs.readFile(filePath, "utf8");
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    const parts = raw.split("|").map((s) => s.trim());
    entries.push({
      id: parts[0] || `L${i + 1}`,
      claim: parts[1] || "",
      source: parts[2] || "",
      status: parts[3] || "\u5F85\u6838\u5B9E",
      lineNo: i + 1
    });
  }
  return entries;
}
async function parseRosterFile(filePath) {
  if (!await exists(filePath)) return [];
  const content = await fs.readFile(filePath, "utf8");
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    const parts = raw.split("|").map((s) => s.trim());
    entries.push({
      name: parts[0] || "",
      firstChapter: parts[1] || "",
      status: parts[2] || "",
      note: parts.slice(3).join(" | "),
      lineNo: i + 1
    });
  }
  return entries;
}
function parseBookSourceFrontMatter(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (v) meta[k] = v;
  }
  return meta;
}
async function collectDeliverables(resolved) {
  const entries = await fs.readdir(resolved, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  async function pick(kind, label, matcher) {
    const matched = files.filter(matcher);
    if (matched.length === 0) return { kind, label, exists: false };
    const name = matched[0];
    const fp = path.join(resolved, name);
    const st = await fs.stat(fp).catch(() => null);
    return {
      kind,
      label,
      exists: true,
      fileName: name,
      path: fp,
      sizeBytes: st?.size,
      mtime: st?.mtime.toISOString()
    };
  }
  return [
    await pick("docx", "\u7EC8\u7A3F DOCX", (n) => /\.docx$/i.test(n) && !n.startsWith("~$")),
    await pick("epub", "EPUB \u7535\u5B50\u4E66", (n) => /\.epub$/i.test(n)),
    await pick("html", "\u7CBE\u88C5 HTML \u7535\u5B50\u4E66", (n) => /手机精装版.*\.html$/i.test(n) || /\.html$/i.test(n)),
    await pick("pdf_sample", "\u6392\u7248\u6837\u5F20 PDF", (n) => /样张.*\.pdf$/i.test(n)),
    await pick("pdf", "\u94DC\u91D1\u6392\u7248 PDF", (n) => /\.pdf$/i.test(n) && !/样张/i.test(n)),
    await pick("pdf_md", "PDF \u6392\u7248\u6E90 MD", (n) => n === "book_source.md" || /稿件\.md$/i.test(n))
  ];
}
async function getProjectRegistries(projectDir) {
  const resolved = path.resolve(projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const sourcesPath = path.join(resolved, "sources.txt");
  const rosterPath = path.join(resolved, "roster.txt");
  const sources = await parseSourcesFile(sourcesPath);
  const roster = await parseRosterFile(rosterPath);
  const statusPath = path.join(resolved, "STATUS.md");
  const statusParsed = await exists(statusPath) ? parseStatusMarkdown(await fs.readFile(statusPath, "utf8")) : {};
  const bookSourcePath = path.join(resolved, "book_source.md");
  const frontMeta = await exists(bookSourcePath) ? parseBookSourceFrontMatter(await fs.readFile(bookSourcePath, "utf8")) : {};
  const rootFiles = await fs.readdir(resolved).catch(() => []);
  const coverCandidates = [];
  const coverRegex = /(?:^|[-_\s])(cover|封面)(?:[-_.\s]|$)/i;
  for (const f of rootFiles) {
    if (/\.(png|jpe?g|webp)$/i.test(f) && coverRegex.test(f)) {
      coverCandidates.push(path.join(resolved, f));
    }
  }
  const figsDir = path.join(resolved, "drafts", "figs");
  if (await isDir(figsDir)) {
    const figFiles = await fs.readdir(figsDir).catch(() => []);
    for (const f of figFiles) {
      if (/\.(png|jpe?g|webp)$/i.test(f) && coverRegex.test(f)) {
        coverCandidates.push(path.join(figsDir, f));
      }
    }
  }
  const coverWeight = (p) => {
    const base = path.basename(p).toLowerCase();
    if (/cover_full|完整封面/.test(base)) return 0;
    if (/cover_art|底画/.test(base)) return 2;
    return 1;
  };
  coverCandidates.sort((a, b) => coverWeight(a) - coverWeight(b) || a.localeCompare(b));
  const rawTitle = frontMeta.title || statusParsed.project || path.basename(resolved);
  const cleanTitle = rawTitle.replace(/^[《「]|[》」]$/g, "").trim();
  return {
    projectDir: resolved,
    sourcesPath,
    rosterPath,
    sources,
    roster,
    deliverables: await collectDeliverables(resolved),
    coverCandidates,
    defaults: {
      title: cleanTitle,
      subtitle: frontMeta.subtitle || "",
      author: frontMeta.author || "",
      slug: frontMeta.slug || path.basename(resolved),
      themes: frontMeta.themes || "",
      filePrefix: cleanTitle.replace(/[\\/:*?"<>|]/g, "").slice(0, 24) || path.basename(resolved),
      cover: coverCandidates[0] || ""
    }
  };
}
async function buildDeliverable(params) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const skillFolder = params.version === "v1" ? "local-bestseller-book" : "local-bestseller-book-v2";
  const skillBinDir = path.join(PLUGIN_ROOT, "skills", skillFolder, "bin");
  const pdfSkillDir = path.resolve(PLUGIN_ROOT, "..", "book-pdf-style", "skills", "local-book-pdf-style");
  const safePrefix = (params.filePrefix || params.title || path.basename(resolved)).replace(/[\\/:*?"<>|]/g, "").trim() || "book";
  const stripFlag = params.stripCites !== false;
  const coverPath = params.cover?.trim() || "";
  const steps = [];
  async function runStep(stepName, scriptPath, args, outputPath) {
    if (!await exists(scriptPath)) {
      steps.push({
        step: stepName,
        ok: false,
        exitCode: 1,
        outputPath,
        stdout: "",
        stderr: `\u811A\u672C\u4E0D\u5B58\u5728: ${scriptPath}`
      });
      return false;
    }
    const res = await runPythonScript(scriptPath, args, resolved);
    let sizeBytes;
    if (outputPath && await exists(outputPath)) {
      sizeBytes = (await fs.stat(outputPath)).size;
    }
    steps.push({
      step: stepName,
      ok: res.code === 0,
      exitCode: res.code,
      outputPath,
      sizeBytes,
      stdout: res.stdout,
      stderr: res.stderr
    });
    return res.code === 0;
  }
  const want = (t) => params.target === "all" || params.target === t;
  if (want("docx")) {
    const outDocx = path.join(resolved, `${safePrefix}.docx`);
    const args = ["--dir", "drafts/", "--title", params.title, "--output", outDocx];
    if (params.subtitle) args.push("--subtitle", params.subtitle);
    if (params.author) args.push("--author", params.author);
    if (coverPath) args.push("--cover", coverPath);
    if (stripFlag) args.push("--strip-cites");
    await runStep("\u751F\u6210\u7EC8\u7A3F DOCX", path.join(skillBinDir, "make_docx.py"), args, outDocx);
  }
  if (want("epub")) {
    const outEpub = path.join(resolved, `${safePrefix}.epub`);
    const args = ["--dir", "drafts/", "--title", params.title, "--output", outEpub];
    if (params.author) args.push("--author", params.author);
    if (coverPath) args.push("--cover", coverPath);
    if (stripFlag) args.push("--strip-cites");
    await runStep("\u751F\u6210 EPUB \u7535\u5B50\u4E66", path.join(skillBinDir, "make_epub.py"), args, outEpub);
  }
  if (want("html")) {
    const outHtml = path.join(resolved, `${safePrefix}-\u624B\u673A\u7CBE\u88C5\u7248.html`);
    const args = [
      "--dir",
      "drafts/",
      "--title",
      params.title,
      "--output",
      outHtml,
      "--preset",
      params.htmlPreset || "song"
    ];
    if (params.subtitle) args.push("--subtitle", params.subtitle);
    if (params.author) args.push("--author", params.author);
    if (params.slug) args.push("--slug", params.slug);
    if (stripFlag) args.push("--strip-cites");
    await runStep("\u751F\u6210\u7CBE\u88C5 HTML \u7535\u5B50\u4E66", path.join(skillBinDir, "make_html.py"), args, outHtml);
  }
  const needPdfSample = params.target === "pdf_sample";
  const needFullPdf = want("pdf");
  if (needPdfSample || needFullPdf) {
    const pdfMdPath = path.join(resolved, "book_source.md");
    let mdReady = await exists(pdfMdPath);
    if (!mdReady || params.regenPdfMd) {
      const mdArgs = ["--dir", "drafts/", "--title", params.title, "--output", pdfMdPath];
      if (params.subtitle) mdArgs.push("--subtitle", params.subtitle);
      if (params.author) mdArgs.push("--author", params.author);
      if (params.slug) mdArgs.push("--slug", params.slug);
      if (coverPath) mdArgs.push("--cover", coverPath);
      if (stripFlag) mdArgs.push("--strip-cites");
      mdReady = await runStep("\u751F\u6210 PDF \u6392\u7248\u6E90 Markdown", path.join(skillBinDir, "make_pdf_md.py"), mdArgs, pdfMdPath);
    }
    if (mdReady) {
      const buildPy = path.join(pdfSkillDir, "build.py");
      const checkPdfPy = path.join(pdfSkillDir, "bin", "check.py");
      const pageSize = params.pageSize || "a4";
      if (needPdfSample) {
        const outSample = path.join(resolved, `${safePrefix}-\u6392\u7248\u6837\u5F20.pdf`);
        const args = [
          pdfMdPath,
          "-o",
          outSample,
          "--page-size",
          pageSize,
          "--sample",
          "--asset-dir",
          draftsDir
        ];
        if (stripFlag) args.push("--strip-cites");
        const built = await runStep("\u6784\u5EFA\u94DC\u91D1\u6392\u7248\u6837\u5F20 PDF", buildPy, args, outSample);
        if (built) {
          await runStep("\u9A8C\u6536\u6837\u5F20 PDF", checkPdfPy, [outSample], outSample);
        }
      }
      if (needFullPdf) {
        const outPdf = path.join(resolved, `${safePrefix}.pdf`);
        const args = [pdfMdPath, "-o", outPdf, "--page-size", pageSize, "--asset-dir", draftsDir];
        if (stripFlag) args.push("--strip-cites");
        const built = await runStep("\u6784\u5EFA\u94DC\u91D1\u5168\u4E66 PDF", buildPy, args, outPdf);
        if (built) {
          await runStep("\u9A8C\u6536\u5168\u4E66 PDF", checkPdfPy, [outPdf], outPdf);
        }
      }
    }
  }
  return {
    target: params.target,
    allOk: steps.length > 0 && steps.every((s) => s.ok),
    steps,
    deliverables: await collectDeliverables(resolved)
  };
}
async function runCheckScript(params) {
  const resolved = path.resolve(params.projectDir);
  const draftsDir = path.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const skillFolder = params.version === "v1" ? "local-bestseller-book" : "local-bestseller-book-v2";
  const scriptPath = path.join(PLUGIN_ROOT, "skills", skillFolder, "bin", "check.py");
  if (!await exists(scriptPath)) {
    throw new Error(`\u627E\u4E0D\u5230\u68C0\u67E5\u811A\u672C: ${scriptPath}`);
  }
  const args = [scriptPath, "--dir", "drafts/"];
  if (typeof params.maxSentence === "number" && params.maxSentence > 0) {
    args.push("--max-sentence", String(params.maxSentence));
  }
  if (params.noHookCheck) {
    args.push("--no-hook-check");
  }
  let toneJsonPath = null;
  if (params.version === "v2") {
    await fs.mkdir(DATA_DIR, { recursive: true });
    toneJsonPath = path.join(DATA_DIR, `tone-report-${Date.now()}.json`);
    args.push("--tone-json", toneJsonPath);
  }
  const runResult = await new Promise((resolve, reject) => {
    const child = spawn("python", args, {
      cwd: resolved,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1"
      },
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
  let toneReport = null;
  if (toneJsonPath) {
    try {
      const rawTone = await fs.readFile(toneJsonPath, "utf8");
      toneReport = JSON.parse(rawTone);
    } catch {
      toneReport = null;
    } finally {
      await fs.unlink(toneJsonPath).catch(() => void 0);
    }
  }
  const issues = [];
  let section = null;
  let parsedErrorCount = null;
  let parsedWarningCount = null;
  for (const rawLine of runResult.stdout.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const errHeader = trimmed.match(/^\[ERROR\]\s*(\d+)\s*处[：:]/);
    if (errHeader) {
      section = "ERROR";
      parsedErrorCount = Number(errHeader[1]);
      continue;
    }
    const warnHeader = trimmed.match(/^\[WARNING\]\s*(\d+)\s*处[：:]/);
    if (warnHeader) {
      section = "WARNING";
      parsedWarningCount = Number(warnHeader[1]);
      continue;
    }
    if (/^检查结果[：:]/.test(trimmed)) {
      section = null;
      continue;
    }
    if (section && /^\s{2,}/.test(rawLine)) {
      issues.push({ level: section, text: trimmed });
    }
  }
  return {
    version: params.version,
    exitCode: runResult.code,
    passed: runResult.code === 0,
    errorCount: parsedErrorCount ?? issues.filter((i) => i.level === "ERROR").length,
    warningCount: parsedWarningCount ?? issues.filter((i) => i.level === "WARNING").length,
    issues: issues.slice(0, 200),
    stdout: runResult.stdout,
    stderr: runResult.stderr,
    toneReport
  };
}
async function readAppHtml() {
  const overridePath = process.env.BESTSELLER_APP_HTML;
  const htmlPath = overridePath ? path.resolve(overridePath) : path.join(PLUGIN_ROOT, "studio-app", "dist", "app.html");
  return fs.readFile(htmlPath, "utf8");
}
var server = new McpServer({
  name: "bestseller-book-studio",
  version: "0.1.0"
});
registerAppResource(
  server,
  "Bestseller Book Studio UI",
  APP_URI,
  {
    description: "\u975E\u865A\u6784\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A\u53EF\u89C6\u5316\u9762\u677F",
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false
      }
    }
  },
  async () => {
    const html = await readAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html
        }
      ]
    };
  }
);
registerAppTool(
  server,
  "open_studio",
  {
    title: "\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A",
    description: "\u6253\u5F00\u975E\u865A\u6784\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A\u53EF\u89C6\u5316\u9762\u677F\uFF0C\u67E5\u770B\u9636\u6BB5\u8FDB\u5EA6\u3001\u7AE0\u8282\u5B57\u6570\u4E0E\u5BA1\u7A3F\u72B6\u6001",
    inputSchema: {
      project_dir: z.string().optional().describe("\u53EF\u9009\uFF1A\u4E66\u7C4D\u9879\u76EE\u6839\u76EE\u5F55\u8DEF\u5F84"),
      workspace_dirs: z.array(z.string()).optional().describe("\u53EF\u9009\uFF1A\u989D\u5916\u626B\u63CF\u7684\u5DE5\u4F5C\u533A\u76EE\u5F55\u5217\u8868"),
      version: z.enum(["v1", "v2"]).optional().describe("\u53EF\u9009\uFF1A\u9ED8\u8BA4\u4F7F\u7528\u7684\u6280\u80FD\u7248\u672C v1 \u6216 v2")
    },
    _meta: {
      ui: {
        resourceUri: APP_URI
      },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A" },
          { type: "global", title: "\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A" }
        ]
      }
    }
  },
  async ({ project_dir, workspace_dirs, version }) => {
    const recent = await loadRecentState();
    const discovered = await scanProjects(workspace_dirs ?? []);
    const activeVersion = version ?? recent.preferredVersion ?? "v2";
    let targetDir = project_dir ? path.resolve(project_dir) : void 0;
    if (!targetDir && recent.lastProjectDir && await isBookProjectDir(recent.lastProjectDir)) {
      targetDir = recent.lastProjectDir;
    }
    if (!targetDir && discovered.length > 0) {
      targetDir = discovered[0].path;
    }
    let overview = null;
    let loadError = null;
    if (targetDir) {
      try {
        overview = await buildProjectOverview(targetDir);
        await saveRecentProject(targetDir, activeVersion);
      } catch (err) {
        loadError = err instanceof Error ? err.message : String(err);
      }
    }
    const summaryText = overview ? `\u5DF2\u6253\u5F00\u300A${overview.projectName}\u300B\uFF08${overview.projectDir}\uFF09\uFF0C\u5F53\u524D Stage ${overview.currentStageId}\uFF0C\u5DF2\u6709\u521D\u7A3F ${overview.stats.chapterCount} \u7AE0\uFF08${overview.stats.totalChars} \u5B57\uFF09\u3002` : `\u5DF2\u6253\u5F00\u975E\u865A\u6784\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A\uFF0C\u5171\u53D1\u73B0 ${discovered.length} \u4E2A\u4E66\u7C4D\u9879\u76EE\u3002`;
    return {
      content: [{ type: "text", text: summaryText }],
      structuredContent: {
        pluginRoot: PLUGIN_ROOT,
        preferredVersion: activeVersion,
        discoveredProjects: discovered,
        activeProject: overview,
        loadError
      }
    };
  }
);
server.registerTool(
  "scan_projects",
  {
    title: "\u626B\u63CF\u4E66\u7C4D\u9879\u76EE",
    description: "\u626B\u63CF\u6307\u5B9A\u5DE5\u4F5C\u533A\u6216\u9ED8\u8BA4\u76EE\u5F55\u4E0B\u7684\u975E\u865A\u6784\u7545\u9500\u4E66\u9879\u76EE",
    inputSchema: {
      workspace_dirs: z.array(z.string()).optional().describe("\u5F85\u626B\u63CF\u7684\u76EE\u5F55\u5217\u8868")
    }
  },
  async ({ workspace_dirs }) => {
    const projects = await scanProjects(workspace_dirs ?? []);
    return {
      content: [
        {
          type: "text",
          text: projects.length > 0 ? `\u53D1\u73B0 ${projects.length} \u4E2A\u4E66\u7C4D\u9879\u76EE\uFF1A
` + projects.map((p) => `- ${p.name} (${p.path}) [${p.currentStage}]`).join("\n") : "\u672A\u5728\u9ED8\u8BA4\u76EE\u5F55\u6216\u6307\u5B9A\u76EE\u5F55\u4E2D\u53D1\u73B0\u5305\u542B STATUS.md / drafts/ \u7684\u4E66\u7C4D\u9879\u76EE\u3002"
        }
      ],
      structuredContent: {
        projects
      }
    };
  }
);
server.registerTool(
  "get_project_overview",
  {
    title: "\u8BFB\u53D6\u4E66\u7C4D\u9879\u76EE\u6982\u89C8",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6\u6307\u5B9A\u4E66\u7C4D\u76EE\u5F55\u7684\u9636\u6BB5\u3001\u7AE0\u8282\u4E0E\u8BCD\u8868\u72B6\u6001",
    inputSchema: {
      project_dir: z.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84"),
      version: z.enum(["v1", "v2"]).optional()
    },
    _meta: {
      ui: {
        visibility: ["app"]
      }
    }
  },
  async ({ project_dir, version }) => {
    const overview = await buildProjectOverview(project_dir);
    await saveRecentProject(project_dir, version);
    return {
      content: [{ type: "text", text: `\u5DF2\u52A0\u8F7D\u300A${overview.projectName}\u300B` }],
      structuredContent: {
        activeProject: overview
      }
    };
  }
);
server.registerTool(
  "run_check",
  {
    title: "\u8FD0\u884C\u4E66\u7A3F\u68C0\u67E5\u811A\u672C",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5BF9\u5F53\u524D\u9879\u76EE drafts/ \u8FD0\u884C V1 \u6216 V2 \u7684 bin/check.py",
    inputSchema: {
      project_dir: z.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84"),
      version: z.enum(["v1", "v2"]).default("v2"),
      max_sentence: z.number().optional(),
      no_hook_check: z.boolean().optional()
    },
    _meta: {
      ui: {
        visibility: ["app"]
      }
    }
  },
  async ({ project_dir, version, max_sentence, no_hook_check }) => {
    const result = await runCheckScript({
      projectDir: project_dir,
      version,
      maxSentence: max_sentence,
      noHookCheck: no_hook_check
    });
    return {
      content: [
        {
          type: "text",
          text: `check.py (${version.toUpperCase()}) \u6267\u884C\u5B8C\u6210\uFF1A\u9000\u51FA\u7801 ${result.exitCode}\uFF0CERROR ${result.errorCount}\uFF0CWARNING ${result.warningCount}`
        }
      ],
      structuredContent: {
        checkResult: result
      }
    };
  }
);
server.registerTool(
  "get_registries",
  {
    title: "\u8BFB\u53D6\u767B\u8BB0\u7C3F\u4E0E\u4EA4\u4ED8\u7269\u72B6\u6001",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6 sources.txt\u3001roster.txt \u4E0E Stage 6 \u4EA4\u4ED8\u7269\u6E05\u5355",
    inputSchema: {
      project_dir: z.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84")
    },
    _meta: {
      ui: {
        visibility: ["app"]
      }
    }
  },
  async ({ project_dir }) => {
    const registries = await getProjectRegistries(project_dir);
    return {
      content: [
        {
          type: "text",
          text: `\u5DF2\u8BFB\u53D6\u767B\u8BB0\u7C3F\uFF1A\u6765\u6E90 ${registries.sources.length} \u6761\uFF0C\u4EBA\u7269/\u6848\u4F8B ${registries.roster.length} \u6761`
        }
      ],
      structuredContent: {
        registries
      }
    };
  }
);
server.registerTool(
  "build_deliverable",
  {
    title: "\u6784\u5EFA Stage 6 \u4EA4\u4ED8\u7269",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4E00\u952E\u5BFC\u51FA DOCX / EPUB / \u7CBE\u88C5 HTML / \u94DC\u91D1\u6392\u7248 PDF \u5E76\u6267\u884C\u9A8C\u6536",
    inputSchema: {
      project_dir: z.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84"),
      version: z.enum(["v1", "v2"]).default("v2"),
      target: z.enum(["docx", "epub", "html", "pdf_sample", "pdf", "all"]),
      title: z.string().min(1),
      subtitle: z.string().optional(),
      author: z.string().optional(),
      slug: z.string().optional(),
      file_prefix: z.string().optional(),
      html_preset: z.enum(["song", "magazine", "business", "warm"]).optional(),
      page_size: z.enum(["a4", "b5", "16k"]).optional(),
      cover: z.string().optional(),
      strip_cites: z.boolean().optional(),
      regen_pdf_md: z.boolean().optional()
    },
    _meta: {
      ui: {
        visibility: ["app"]
      }
    }
  },
  async (args) => {
    const result = await buildDeliverable({
      projectDir: args.project_dir,
      version: args.version,
      target: args.target,
      title: args.title,
      subtitle: args.subtitle,
      author: args.author,
      slug: args.slug,
      filePrefix: args.file_prefix,
      htmlPreset: args.html_preset,
      pageSize: args.page_size,
      cover: args.cover,
      stripCites: args.strip_cites,
      regenPdfMd: args.regen_pdf_md
    });
    const okCount = result.steps.filter((s) => s.ok).length;
    return {
      content: [
        {
          type: "text",
          text: `\u6784\u5EFA\u5B8C\u6210 (${args.target})\uFF1A${okCount}/${result.steps.length} \u6B65\u6210\u529F`
        }
      ],
      structuredContent: {
        buildResult: result
      }
    };
  }
);
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
main().catch((err) => {
  console.error("Fatal error in bestseller-book studio server:", err);
  process.exit(1);
});
