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
  const findStageFile = (pattern) => {
    const match = rootFiles.find((f) => pattern.test(f));
    return match ? path.join(resolved, match) : null;
  };
  const stageFiles = {
    "0": [{ label: "\u9009\u9898\u7ACB\u9879\u4E66", path: findStageFile(/选题|立项|topic/i) || path.join(resolved, "topic-brief.md"), exists: artifacts.hasTopicBrief }],
    "1": [{ label: "\u4E66\u540D\u5907\u9009\u6E05\u5355", path: findStageFile(/书名|naming|title/i) || path.join(resolved, "naming-candidates.md"), exists: artifacts.hasTitleList }],
    "2": [
      { label: "\u76EE\u5F55\u4E0E\u5927\u7EB2", path: findStageFile(/大纲|目录|outline/i) || path.join(resolved, "outline.md"), exists: artifacts.hasOutline },
      { label: "\u7406\u8BBA\u6846\u67B6\u8BF4\u660E\u4E66", path: path.join(resolved, "framework.md"), exists: artifacts.hasFramework }
    ],
    "3": [{ label: "\u5199\u4F5C\u89C4\u8303\u5361", path: findStageFile(/规范卡|style/i) || path.join(resolved, "style-card.md"), exists: artifacts.hasStyleCard }],
    "3.5": [{ label: "\u9879\u76EE\u72B6\u6001 (STATUS.md)", path: statusPath, exists: Boolean(statusRaw) }],
    "4": [{ label: "\u9879\u76EE\u72B6\u6001 (STATUS.md)", path: statusPath, exists: Boolean(statusRaw) }],
    "5": [{ label: "\u5BA1\u7A3F\u62A5\u544A", path: findStageFile(/审稿报告|review/i) || path.join(resolved, "review-report.md"), exists: artifacts.hasReviewReport }],
    "6": [
      { label: "\u4EA4\u4ED8\u8BF4\u660E", path: findStageFile(/交付说明|delivery/i) || path.join(resolved, "\u4EA4\u4ED8\u8BF4\u660E.md"), exists: artifacts.hasDeliveryNote },
      { label: "PDF \u6392\u7248\u6E90 (book_source.md)", path: path.join(resolved, "book_source.md"), exists: rootFiles.includes("book_source.md") }
    ]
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
    stageFiles,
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
      if (params.coverArt?.trim()) mdArgs.push("--cover-art", params.coverArt.trim());
      if (params.coverAccent?.trim()) mdArgs.push("--cover-accent", params.coverAccent.trim());
      if (params.sellingPoints?.trim()) mdArgs.push("--selling-points", params.sellingPoints.trim());
      if (params.coverLayout?.trim()) mdArgs.push("--cover-layout", params.coverLayout.trim());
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
      cover_art: z.string().optional(),
      cover_accent: z.string().optional(),
      selling_points: z.string().optional(),
      cover_layout: z.enum(["editorial", "fullbleed"]).optional(),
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
      coverArt: args.cover_art,
      coverAccent: args.cover_accent,
      sellingPoints: args.selling_points,
      coverLayout: args.cover_layout,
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
function assertInsideProject(projectDir, targetPath) {
  const root = path.resolve(projectDir);
  const resolvedTarget = path.isAbsolute(targetPath) ? path.resolve(targetPath) : path.resolve(root, targetPath);
  const rel = path.relative(root, resolvedTarget);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`\u62D2\u7EDD\u8BBF\u95EE\u9879\u76EE\u76EE\u5F55\u4E4B\u5916\u7684\u8DEF\u5F84: ${targetPath}`);
  }
  return resolvedTarget;
}
async function generateThumbnailsBatch(imagePaths, maxSide) {
  if (imagePaths.length === 0) return {};
  const pyCode = [
    "import base64, io, json, os, sys",
    "from PIL import Image",
    "payload = json.loads(sys.stdin.read())",
    'max_side = int(payload["max_side"])',
    "out = {}",
    'for p in payload["paths"]:',
    "    try:",
    "        with Image.open(p) as im:",
    "            w, h = im.size",
    '            fmt = "PNG" if p.lower().endswith(".png") and im.mode in ("RGBA", "LA") else "JPEG"',
    '            if fmt == "JPEG" and im.mode != "RGB":',
    '                im = im.convert("RGB")',
    "            im.thumbnail((max_side, max_side))",
    "            buf = io.BytesIO()",
    '            if fmt == "JPEG":',
    '                im.save(buf, format="JPEG", quality=78, optimize=True)',
    '                mime = "image/jpeg"',
    "            else:",
    '                im.save(buf, format="PNG", optimize=True)',
    '                mime = "image/png"',
    '            b64 = base64.b64encode(buf.getvalue()).decode("ascii")',
    '            out[p] = {"width": w, "height": h, "dataUrl": f"data:{mime};base64,{b64}"}',
    "    except Exception as e:",
    '        out[p] = {"error": str(e)}',
    "print(json.dumps(out, ensure_ascii=False))"
  ].join("\n");
  const res = await new Promise((resolve) => {
    const child = spawn("python", ["-c", pyCode], {
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.stderr.on("data", (c) => {
      stderr += c.toString("utf8");
    });
    child.on("error", (err) => resolve({ code: 1, stdout: "", stderr: String(err) }));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(JSON.stringify({ paths: imagePaths, max_side: maxSide }));
    child.stdin.end();
  });
  if (res.code === 0 && res.stdout.trim()) {
    try {
      return JSON.parse(res.stdout);
    } catch {
      return {};
    }
  }
  return {};
}
async function listDirInfo(targetDir) {
  const drives = [];
  if (process.platform === "win32") {
    for (const letter of "CDEFGHIJKL".split("")) {
      const dp = `${letter}:\\`;
      if (await isDir(dp)) drives.push(dp);
    }
  } else {
    drives.push("/");
  }
  const fallback = process.cwd();
  const current = targetDir?.trim() ? path.resolve(targetDir.trim()) : fallback;
  const validCurrent = await isDir(current) ? current : fallback;
  const parent = path.dirname(validCurrent);
  const parentDir = parent !== validCurrent ? parent : null;
  const subdirs = [];
  try {
    const entries = await fs.readdir(validCurrent, { withFileTypes: true });
    for (const ent of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".") || ent.name === "node_modules" || ent.name === "$RECYCLE.BIN" || ent.name === "System Volume Information") continue;
      const full = path.join(validCurrent, ent.name);
      subdirs.push({
        name: ent.name,
        path: full,
        isBook: await isBookProjectDir(full)
      });
    }
  } catch {
  }
  return {
    currentDir: validCurrent,
    parentDir,
    drives,
    subdirs: subdirs.slice(0, 80)
  };
}
server.registerTool(
  "browse_dirs",
  {
    title: "\u6D4F\u89C8\u672C\u5730\u5B50\u76EE\u5F55",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5217\u4E3E\u76D8\u7B26\u6216\u6307\u5B9A\u76EE\u5F55\u4E0B\u7684\u76F4\u5C5E\u5B50\u6587\u4EF6\u5939\uFF0C\u7528\u4E8E\u9009\u62E9\u65B0\u4E66\u5B58\u653E\u76EE\u5F55",
    inputSchema: {
      target_dir: z.string().optional()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ target_dir }) => {
    const info = await listDirInfo(target_dir);
    return {
      content: [{ type: "text", text: `\u5F53\u524D\u76EE\u5F55 ${info.currentDir}\uFF0C\u542B ${info.subdirs.length} \u4E2A\u5B50\u6587\u4EF6\u5939` }],
      structuredContent: info
    };
  }
);
server.registerTool(
  "create_dir",
  {
    title: "\u65B0\u5EFA\u672C\u5730\u6587\u4EF6\u5939",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728\u6307\u5B9A\u7236\u76EE\u5F55\u4E0B\u521B\u5EFA\u65B0\u6587\u4EF6\u5939\u5E76\u8FD4\u56DE\u6700\u65B0\u76EE\u5F55\u5217\u8868",
    inputSchema: {
      parent_dir: z.string().min(1),
      folder_name: z.string().min(1)
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ parent_dir, folder_name }) => {
    const cleanName = folder_name.trim();
    if (!cleanName || /[\\/:*?"<>|]/.test(cleanName) || cleanName === "." || cleanName === "..") {
      throw new Error(`\u6587\u4EF6\u5939\u540D\u79F0\u4E0D\u5408\u6CD5: ${folder_name}`);
    }
    const parentResolved = path.resolve(parent_dir);
    if (!await isDir(parentResolved)) {
      throw new Error(`\u7236\u76EE\u5F55\u4E0D\u5B58\u5728: ${parentResolved}`);
    }
    const targetPath = path.join(parentResolved, cleanName);
    await fs.mkdir(targetPath, { recursive: true });
    const info = await listDirInfo(targetPath);
    return {
      content: [{ type: "text", text: `\u5DF2\u65B0\u5EFA\u6587\u4EF6\u5939 ${targetPath}` }],
      structuredContent: {
        createdDir: targetPath,
        ...info
      }
    };
  }
);
server.registerTool(
  "init_book_project",
  {
    title: "\u521D\u59CB\u5316\u65B0\u4E66\u9879\u76EE\u9AA8\u67B6",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728\u5DE5\u4F5C\u53F0\u5185\u521B\u5EFA\u65B0\u4E66\u76EE\u5F55\u3001STATUS.md\u3001\u7ACB\u9879\u8349\u7A3F\u4E0E\u521D\u59CB\u8BCD\u8868",
    inputSchema: {
      project_dir: z.string().min(1),
      version: z.enum(["v1", "v2"]).default("v2"),
      brief: z.string().min(1),
      title: z.string().optional()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async (args) => {
    const resolved = path.resolve(args.project_dir);
    if (await exists(path.join(resolved, "STATUS.md")) || await exists(path.join(resolved, "drafts"))) {
      throw new Error(`\u76EE\u6807\u76EE\u5F55\u5DF2\u5305\u542B\u4E66\u7C4D\u9879\u76EE\u6587\u4EF6\uFF08STATUS.md \u6216 drafts/\uFF09\uFF0C\u8BF7\u6362\u4E00\u4E2A\u76EE\u5F55\u540D\uFF1A${resolved}`);
    }
    await fs.mkdir(path.join(resolved, "drafts", "figs"), { recursive: true });
    await fs.mkdir(path.join(resolved, "briefs"), { recursive: true });
    const briefClean = args.brief.trim();
    const inferredTitle = args.title?.trim() || briefClean.split(/[。！？\n]/)[0].trim().slice(0, 24) || path.basename(resolved);
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const statusMd = [
      `# \u9879\u76EE\u72B6\u6001\uFF08STATUS.md\uFF09`,
      ``,
      `- \u9879\u76EE\uFF1A${inferredTitle}`,
      `- \u5F53\u524D\u9636\u6BB5\uFF1AStage 0 \u9009\u9898\u7ACB\u9879\uFF08${args.version.toUpperCase()}\uFF09`,
      `- \u6700\u540E\u66F4\u65B0\uFF1A${today} \u5728\u521B\u4F5C\u5DE5\u574A\u521D\u59CB\u5316\u9879\u76EE\u9AA8\u67B6`,
      `- \u5DF2\u5B8C\u6210\u7AE0\u8282\uFF1A\u6682\u65E0`,
      `- \u5F85\u8FD4\u5DE5\u4E8B\u9879\uFF1A\u65E0`,
      `- \u963B\u585E\u95EE\u9898\uFF1A\u65E0`,
      `- \u5F85\u7528\u6237\u786E\u8BA4\u4E8B\u9879\uFF1AStage 0\u300A\u9009\u9898\u7ACB\u9879\u4E66\u300B\u5F85\u751F\u6210\u4E0E\u786E\u8BA4`,
      `- \u4E0B\u4E00\u6B65\uFF1A\u6839\u636E\u7528\u6237\u6838\u5FC3\u8BBE\u5B9A\u5B8C\u6210\u8BFB\u8005\u753B\u50CF\u3001\u9009\u9898\u4E09\u95EE\u81EA\u68C0\u30013\u20135 \u672C\u5BF9\u6807\u4E66\u62C6\u89E3\u5E76\u8F93\u51FA topic-brief.md`,
      `- \u5907\u6CE8\uFF1A\u7248\u672C\u9501\u5B9A ${args.version.toUpperCase()}`,
      ``
    ].join("\n");
    const topicMd = [
      `# \u9009\u9898\u7ACB\u9879\u539F\u59CB\u8BBE\u5B9A\uFF08Stage 0\uFF09`,
      ``,
      `- \u9009\u5B9A\u7248\u672C\uFF1A${args.version.toUpperCase()}`,
      `- \u6682\u5B9A\u4E3B\u9898\uFF1A${inferredTitle}`,
      `- \u7528\u6237\u539F\u59CB\u9700\u6C42\u4E0E\u6838\u5FC3\u8BBE\u5B9A\uFF1A`,
      ``,
      briefClean,
      ``
    ].join("\n");
    await fs.writeFile(path.join(resolved, "STATUS.md"), statusMd, "utf8");
    await fs.writeFile(path.join(resolved, "topic-brief.md"), topicMd, "utf8");
    await fs.writeFile(path.join(resolved, "sources.txt"), "# \u6765\u6E90\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1AS001 | \u4E8B\u5B9E\u9648\u8FF0 | \u6765\u6E90 | \u5DF2\u6838\u5B9E/\u5F85\u6838\u5B9E/\u65E0\u6CD5\u6838\u5B9E\uFF09\n", "utf8");
    await fs.writeFile(path.join(resolved, "roster.txt"), "# \u4EBA\u7269/\u6848\u4F8B\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1A\u540D\u5B57 | \u9996\u6B21\u51FA\u73B0\u7AE0\u8282 | \u8131\u654F\u72B6\u6001 | \u5907\u6CE8\uFF09\n", "utf8");
    await fs.writeFile(path.join(resolved, "terms.txt"), "# \u672F\u8BED\u53E3\u5F84\u8868\uFF08\u683C\u5F0F\uFF1A\u6807\u51C6\u8BCD=\u522B\u540D1,\u522B\u540D2\uFF09\n", "utf8");
    await fs.writeFile(path.join(resolved, "banned.txt"), "# \u7981\u7528\u8BCD\u8868\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF0Cre: \u5F00\u5934\u4E3A\u6B63\u5219\uFF09\n", "utf8");
    await saveRecentProject(resolved, args.version);
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: "text", text: `\u5DF2\u521D\u59CB\u5316\u65B0\u4E66\u9879\u76EE\u300A${inferredTitle}\u300B(${resolved})` }],
      structuredContent: { activeProject: overview }
    };
  }
);
server.registerTool(
  "read_project_file",
  {
    title: "\u8BFB\u53D6\u9879\u76EE\u6587\u672C\u6587\u4EF6",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6\u5F53\u524D\u4E66\u7C4D\u9879\u76EE\u5185\u6307\u5B9A\u6587\u672C\u6587\u4EF6\u7528\u4E8E\u5185\u5D4C\u9884\u89C8\u6216\u7F16\u8F91",
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir, file_path }) => {
    const resolvedRoot = path.resolve(project_dir);
    const target = assertInsideProject(resolvedRoot, file_path);
    const fileExists = await exists(target);
    let content = "";
    if (fileExists) {
      const st = await fs.stat(target);
      if (st.size > 1024 * 1024) {
        throw new Error(`\u6587\u4EF6\u8D85\u8FC7 1 MB\uFF0C\u8BF7\u5728\u5916\u90E8\u7F16\u8F91\u5668\u4E2D\u6253\u5F00\uFF1A${target}`);
      }
      content = await fs.readFile(target, "utf8");
    }
    return {
      content: [{ type: "text", text: `\u5DF2\u8BFB\u53D6 ${path.relative(resolvedRoot, target)}` }],
      structuredContent: {
        filePath: target,
        relPath: path.relative(resolvedRoot, target).replace(/\\/g, "/"),
        exists: fileExists,
        content
      }
    };
  }
);
server.registerTool(
  "save_project_file",
  {
    title: "\u4FDD\u5B58\u9879\u76EE\u6587\u672C\u6587\u4EF6",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u628A\u5DE5\u4F5C\u53F0\u7F16\u8F91\u7684\u5185\u5BB9\u5199\u56DE\u5F53\u524D\u4E66\u7C4D\u9879\u76EE\u5185\u7684\u6587\u4EF6",
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
      content: z.string()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir, file_path, content }) => {
    const resolvedRoot = path.resolve(project_dir);
    const target = assertInsideProject(resolvedRoot, file_path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
    return {
      content: [{ type: "text", text: `\u5DF2\u4FDD\u5B58 ${path.relative(resolvedRoot, target)}` }],
      structuredContent: {
        saved: true,
        filePath: target,
        relPath: path.relative(resolvedRoot, target).replace(/\\/g, "/")
      }
    };
  }
);
server.registerTool(
  "update_registry_entry",
  {
    title: "\u66F4\u65B0\u6216\u8FFD\u52A0\u767B\u8BB0\u7C3F\u6761\u76EE",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5B89\u5168\u66F4\u65B0\u6216\u8FFD\u52A0 sources.txt / roster.txt \u4E2D\u7684\u5355\u884C\u8BB0\u5F55\u5E76\u4FDD\u7559\u539F\u6709\u6CE8\u91CA",
    inputSchema: {
      project_dir: z.string(),
      kind: z.enum(["sources", "roster"]),
      action: z.enum(["update", "add"]),
      line_no: z.number().optional(),
      col1: z.string(),
      col2: z.string(),
      col3: z.string(),
      col4: z.string().optional()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir, kind, action, line_no, col1, col2, col3, col4 }) => {
    const resolved = path.resolve(project_dir);
    const fileName = kind === "sources" ? "sources.txt" : "roster.txt";
    const target = path.join(resolved, fileName);
    let raw = "";
    if (await exists(target)) {
      raw = await fs.readFile(target, "utf8");
    } else {
      raw = kind === "sources" ? "# \u6765\u6E90\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1AS001 | \u4E8B\u5B9E\u9648\u8FF0 | \u6765\u6E90 | \u5DF2\u6838\u5B9E/\u5F85\u6838\u5B9E/\u65E0\u6CD5\u6838\u5B9E\uFF09\n" : "# \u4EBA\u7269/\u6848\u4F8B\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1A\u540D\u5B57 | \u9996\u6B21\u51FA\u73B0\u7AE0\u8282 | \u8131\u654F\u72B6\u6001 | \u5907\u6CE8\uFF09\n";
    }
    const lines = raw.split(/\r?\n/);
    const clean = (s) => s.replace(/\|/g, "\uFF5C").replace(/\r?\n/g, " ").trim();
    if (action === "update") {
      if (!line_no || line_no < 1 || line_no > lines.length) {
        throw new Error(`\u65E0\u6548\u884C\u53F7: ${line_no}`);
      }
      const newLine = [clean(col1), clean(col2), clean(col3), clean(col4 || "")].join(" | ");
      lines[line_no - 1] = newLine;
    } else {
      let idOrName = clean(col1);
      if (kind === "sources" && !idOrName) {
        let maxNum = 0;
        for (const l of lines) {
          const m = l.trim().match(/^S(\d+)\s*\|/);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
        idOrName = `S${String(maxNum + 1).padStart(3, "0")}`;
      }
      const newLine = [idOrName, clean(col2), clean(col3), clean(col4 || (kind === "sources" ? "\u5F85\u6838\u5B9E" : ""))].join(" | ");
      while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      lines.push(newLine, "");
    }
    await fs.writeFile(target, lines.join("\n"), "utf8");
    const registries = await getProjectRegistries(resolved);
    return {
      content: [{ type: "text", text: `\u5DF2\u66F4\u65B0 ${fileName}` }],
      structuredContent: { registries }
    };
  }
);
server.registerTool(
  "get_visual_assets",
  {
    title: "\u626B\u63CF\u5C01\u9762\u4E0E\u7AE0\u8282\u63D2\u56FE\u8D44\u4EA7",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u626B\u63CF drafts/figs \u4E0E\u5C01\u9762\u56FE\u3001\u89E3\u6790\u7AE0\u56FE\u5F15\u7528\u5173\u7CFB\u4E0E\u53CC\u5C42\u5C01\u9762\u53C2\u6570",
    inputSchema: {
      project_dir: z.string()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir }) => {
    const resolved = path.resolve(project_dir);
    if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
    const draftsDir = path.join(resolved, "drafts");
    const figsDir = path.join(draftsDir, "figs");
    const foundImages = [];
    if (await isDir(figsDir)) {
      const files = (await fs.readdir(figsDir)).sort();
      for (const f of files) {
        if (!/\.(png|jpe?g|webp|svg)$/i.test(f)) continue;
        const fp = path.join(figsDir, f);
        const st = await fs.stat(fp).catch(() => null);
        if (!st || !st.isFile()) continue;
        foundImages.push({
          path: fp,
          relToDrafts: `figs/${f}`,
          relToRoot: `drafts/figs/${f}`,
          name: f,
          location: "figs",
          sizeBytes: st.size
        });
      }
    }
    const rootEntries = await fs.readdir(resolved).catch(() => []);
    for (const f of rootEntries.sort()) {
      if (!/\.(png|jpe?g|webp|svg)$/i.test(f)) continue;
      const fp = path.join(resolved, f);
      const st = await fs.stat(fp).catch(() => null);
      if (!st || !st.isFile()) continue;
      foundImages.push({
        path: fp,
        relToDrafts: f,
        relToRoot: f,
        name: f,
        location: "root",
        sizeBytes: st.size
      });
    }
    const chapterCoverage = [];
    const usedByMap = /* @__PURE__ */ new Map();
    const missingRefs = [];
    if (await isDir(draftsDir)) {
      const chFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
      for (const cf of chFiles) {
        const fp = path.join(draftsDir, cf);
        const content = await fs.readFile(fp, "utf8").catch(() => "");
        const title = extractFirstHeading(content, cf.replace(/\.(md|txt)$/i, ""));
        const refs = [];
        const imgRe = /!\[(.*?)\]\((.*?)\)/g;
        let m;
        while ((m = imgRe.exec(content)) !== null) {
          const alt = m[1].trim();
          const src = m[2].trim();
          const absRef = path.isAbsolute(src) ? path.resolve(src) : path.resolve(draftsDir, src);
          const ok = await exists(absRef);
          refs.push({ alt, src, exists: ok });
          if (ok) {
            const arr = usedByMap.get(absRef) ?? [];
            arr.push(cf);
            usedByMap.set(absRef, arr);
          } else {
            missingRefs.push({ chapter: cf, alt, src });
          }
        }
        chapterCoverage.push({ file: cf, path: fp, title, refs });
      }
    }
    const rasterPaths = foundImages.filter((i) => !i.name.toLowerCase().endsWith(".svg")).map((i) => i.path);
    const thumbs = await generateThumbnailsBatch(rasterPaths, 240);
    const images = foundImages.map((img) => {
      const th = thumbs[img.path];
      return {
        ...img,
        width: th?.width,
        height: th?.height,
        thumbUrl: th?.dataUrl || null,
        usedInChapters: usedByMap.get(path.resolve(img.path)) ?? []
      };
    });
    const bookSourcePath = path.join(resolved, "book_source.md");
    const frontMeta = await exists(bookSourcePath) ? parseBookSourceFrontMatter(await fs.readFile(bookSourcePath, "utf8")) : {};
    const statusPath = path.join(resolved, "STATUS.md");
    const statusParsed = await exists(statusPath) ? parseStatusMarkdown(await fs.readFile(statusPath, "utf8")) : {};
    return {
      content: [{ type: "text", text: `\u5DF2\u626B\u63CF\u89C6\u89C9\u8D44\u4EA7\uFF1A${images.length} \u5F20\u56FE\u7247\uFF0C${chapterCoverage.length} \u7AE0\u8282` }],
      structuredContent: {
        visuals: {
          projectDir: resolved,
          images,
          chapterCoverage,
          missingRefs,
          coverMeta: {
            hasBookSource: await exists(bookSourcePath),
            title: (frontMeta.title || statusParsed.project || path.basename(resolved)).replace(/^[《「]|[》」]$/g, "").trim(),
            subtitle: frontMeta.subtitle || "",
            author: frontMeta.author || "",
            cover: frontMeta.cover || "",
            coverArt: frontMeta.cover_art || "",
            coverAccent: frontMeta.cover_accent || "",
            sellingPoints: frontMeta.selling_points || "",
            coverLayout: frontMeta.cover_layout || "editorial"
          }
        }
      }
    };
  }
);
server.registerTool(
  "get_image_preview",
  {
    title: "\u83B7\u53D6\u5355\u5F20\u56FE\u7247\u9AD8\u6E05\u9884\u89C8",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u538B\u7F29\u8FD4\u56DE\u5355\u5F20\u5C01\u9762\u6216\u63D2\u56FE\u7684\u6E05\u6670\u9884\u89C8 Data URI",
    inputSchema: {
      project_dir: z.string(),
      image_path: z.string()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir, image_path }) => {
    const target = assertInsideProject(project_dir, image_path);
    if (!await exists(target)) throw new Error(`\u56FE\u7247\u4E0D\u5B58\u5728: ${target}`);
    const st = await fs.stat(target);
    if (target.toLowerCase().endsWith(".svg")) {
      const svgText = await fs.readFile(target, "utf8");
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText, "utf8").toString("base64")}`;
      return {
        content: [{ type: "text", text: "\u5DF2\u751F\u6210 SVG \u9884\u89C8" }],
        structuredContent: { imagePath: target, sizeBytes: st.size, dataUrl }
      };
    }
    const res = await generateThumbnailsBatch([target], 960);
    const item = res[target];
    return {
      content: [{ type: "text", text: "\u5DF2\u751F\u6210\u56FE\u7247\u9884\u89C8" }],
      structuredContent: {
        imagePath: target,
        sizeBytes: st.size,
        width: item?.width,
        height: item?.height,
        dataUrl: item?.dataUrl || null,
        error: item?.error
      }
    };
  }
);
server.registerTool(
  "insert_figure_to_chapter",
  {
    title: "\u5C06\u63D2\u56FE\u5199\u5165\u6307\u5B9A\u7AE0\u8282",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728\u6307\u5B9A\u7AE0\u8282\u6587\u7A3F\u672B\u5C3E\u8FFD\u52A0 ![\u56FE\u6CE8](figs/...) \u5757",
    inputSchema: {
      project_dir: z.string(),
      chapter_path: z.string(),
      image_rel_path: z.string(),
      caption: z.string().min(1)
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir, chapter_path, image_rel_path, caption }) => {
    const targetChapter = assertInsideProject(project_dir, chapter_path);
    if (!await exists(targetChapter)) throw new Error(`\u7AE0\u8282\u6587\u4EF6\u4E0D\u5B58\u5728: ${targetChapter}`);
    const content = await fs.readFile(targetChapter, "utf8");
    const cleanCaption = caption.replace(/[\[\]\r\n]/g, " ").trim();
    const cleanSrc = image_rel_path.replace(/\\/g, "/").trim();
    if (content.includes(`(${cleanSrc})`)) {
      throw new Error(`\u8BE5\u7AE0\u8282\u5DF2\u5F15\u7528\u56FE\u7247 ${cleanSrc}\uFF0C\u672A\u91CD\u590D\u63D2\u5165\u3002`);
    }
    const snippet = `

![${cleanCaption}](${cleanSrc})
`;
    await fs.writeFile(targetChapter, content.replace(/\s*$/, "") + snippet, "utf8");
    return {
      content: [{ type: "text", text: `\u5DF2\u5C06 ![${cleanCaption}](${cleanSrc}) \u5199\u5165 ${path.basename(targetChapter)}` }],
      structuredContent: { inserted: true }
    };
  }
);
server.registerTool(
  "update_cover_metadata",
  {
    title: "\u4FDD\u5B58\u53CC\u5C42\u5C01\u9762\u53C2\u6570\u81F3 book_source.md",
    description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u66F4\u65B0 book_source.md \u9876\u90E8 YAML Front Matter \u7684\u5C01\u9762\u4E0E\u5356\u70B9\u53C2\u6570",
    inputSchema: {
      project_dir: z.string(),
      cover: z.string().optional(),
      cover_art: z.string().optional(),
      cover_accent: z.string().optional(),
      selling_points: z.string().optional(),
      cover_layout: z.enum(["editorial", "fullbleed"]).optional()
    },
    _meta: { ui: { visibility: ["app"] } }
  },
  async ({ project_dir, cover, cover_art, cover_accent, selling_points, cover_layout }) => {
    const resolved = path.resolve(project_dir);
    const bookSourcePath = path.join(resolved, "book_source.md");
    if (!await exists(bookSourcePath)) {
      throw new Error("\u5F53\u524D\u9879\u76EE\u5C1A\u672A\u751F\u6210 book_source.md\uFF0C\u8BF7\u5148\u5728 Stage 6 \u751F\u6210\u6392\u7248\u6E90 Markdown \u540E\u518D\u5199\u5165\uFF0C\u6216\u76F4\u63A5\u5728\u4EA4\u4ED8\u4E2D\u5FC3\u4F20\u53C2\u6784\u5EFA\u3002");
    }
    const raw = await fs.readFile(bookSourcePath, "utf8");
    const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
    if (!fmMatch) {
      throw new Error("book_source.md \u7F3A\u5C11 YAML Front Matter (--- ... ---)\uFF0C\u65E0\u6CD5\u81EA\u52A8\u66F4\u65B0\u5C01\u9762\u5B57\u6BB5\u3002");
    }
    const updates = [
      ["cover", cover?.trim()],
      ["cover_art", cover_art?.trim()],
      ["cover_accent", cover_accent?.trim()],
      ["selling_points", selling_points?.trim()],
      ["cover_layout", cover_layout?.trim()]
    ];
    const lines = fmMatch[2].split(/\r?\n/);
    for (const [key, val] of updates) {
      const idx = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
      if (val) {
        const lineText = `${key}: ${JSON.stringify(val)}`;
        if (idx >= 0) lines[idx] = lineText;
        else lines.push(lineText);
      } else if (idx >= 0) {
        lines.splice(idx, 1);
      }
    }
    const nextContent = fmMatch[1] + lines.join("\n") + fmMatch[3] + raw.slice(fmMatch[0].length);
    await fs.writeFile(bookSourcePath, nextContent, "utf8");
    return {
      content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u53CC\u5C42\u5C01\u9762\u53C2\u6570\u81F3 book_source.md" }],
      structuredContent: { saved: true }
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
