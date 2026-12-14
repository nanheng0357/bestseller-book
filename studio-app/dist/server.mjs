var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/server/context.ts
var context_exports = {};
__export(context_exports, {
  APP_URI: () => APP_URI,
  DATA_DIR: () => DATA_DIR,
  PLUGIN_ROOT: () => PLUGIN_ROOT,
  RECENT_FILE: () => RECENT_FILE,
  loadRecentState: () => loadRecentState,
  readAppHtml: () => readAppHtml,
  resetStudioPersistedState: () => resetStudioPersistedState,
  savePreferredVersion: () => savePreferredVersion,
  saveRecentProject: () => saveRecentProject
});
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
async function loadRecentState() {
  try {
    const raw = await fs.readFile(RECENT_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      lastProjectDir: parsed.lastProjectDir,
      recentProjects: Array.isArray(parsed.recentProjects) ? parsed.recentProjects : [],
      preferredVersion: parsed.preferredVersion === "v1" ? "v1" : "v2",
      freshStart: Boolean(parsed.freshStart)
    };
  } catch {
    return { recentProjects: [], preferredVersion: "v2", freshStart: false };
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
      preferredVersion: version ?? state.preferredVersion ?? "v2",
      freshStart: false
    };
    await fs.writeFile(RECENT_FILE, JSON.stringify(next, null, 2), "utf8");
  } catch {
  }
}
async function savePreferredVersion(version) {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const state = await loadRecentState();
    const next = {
      ...state,
      preferredVersion: version
    };
    await fs.writeFile(RECENT_FILE, JSON.stringify(next, null, 2), "utf8");
  } catch {
  }
}
async function resetStudioPersistedState() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true }).catch(() => []);
  for (const ent of entries) {
    if (ent.isFile() && ent.name !== "recent.json") {
      await fs.unlink(path.join(DATA_DIR, ent.name)).catch(() => void 0);
    }
  }
  const freshState = {
    recentProjects: [],
    preferredVersion: "v2",
    freshStart: true
  };
  await fs.writeFile(RECENT_FILE, JSON.stringify(freshState, null, 2), "utf8");
}
async function readAppHtml() {
  const overridePath = process.env.BESTSELLER_APP_HTML;
  const htmlPath = overridePath ? path.resolve(overridePath) : path.join(PLUGIN_ROOT, "studio-app", "dist", "app.html");
  return fs.readFile(htmlPath, "utf8");
}
var __dirname, APP_URI, PLUGIN_ROOT, DATA_DIR, RECENT_FILE;
var init_context = __esm({
  "src/server/context.ts"() {
    "use strict";
    __dirname = path.dirname(fileURLToPath(import.meta.url));
    APP_URI = "ui://bestseller-book/studio.html";
    ({ pluginRoot: PLUGIN_ROOT, dataDir: DATA_DIR } = parseArgs(process.argv.slice(2)));
    RECENT_FILE = path.join(DATA_DIR, "recent.json");
  }
});

// src/server/utils.ts
var utils_exports = {};
__export(utils_exports, {
  assertInsideProject: () => assertInsideProject,
  checkRuntimeEnvironment: () => checkRuntimeEnvironment,
  exists: () => exists,
  findHeadlessBrowserExecutable: () => findHeadlessBrowserExecutable,
  generateThumbnailsBatch: () => generateThumbnailsBatch,
  isBookProjectDir: () => isBookProjectDir,
  isDir: () => isDir,
  listDirInfo: () => listDirInfo,
  resolvePythonCommand: () => resolvePythonCommand,
  runPythonScript: () => runPythonScript
});
import { spawn } from "node:child_process";
import fs2 from "node:fs/promises";
import path2 from "node:path";
async function resolvePythonCommand() {
  if (cachedPythonCmd) return cachedPythonCmd;
  const candidates = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
  for (const cmd of candidates) {
    const ok = await new Promise((resolve) => {
      const child = spawn(cmd, ["--version"], { windowsHide: true });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
    });
    if (ok) {
      cachedPythonCmd = cmd;
      return cmd;
    }
  }
  cachedPythonCmd = "python";
  return "python";
}
async function exists(target) {
  try {
    await fs2.access(target);
    return true;
  } catch {
    return false;
  }
}
async function isDir(target) {
  try {
    const st = await fs2.stat(target);
    return st.isDirectory();
  } catch {
    return false;
  }
}
async function isBookProjectDir(dirPath) {
  if (!await isDir(dirPath)) return false;
  const markers = ["STATUS.md", "drafts", "briefs", "sources.txt", "terms.txt"];
  for (const m of markers) {
    if (await exists(path2.join(dirPath, m))) return true;
  }
  return false;
}
async function runPythonScript(scriptPath, args, cwd) {
  const pyCmd = await resolvePythonCommand();
  return new Promise((resolve, reject) => {
    const child = spawn(pyCmd, [scriptPath, ...args], {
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
async function checkRuntimeEnvironment(forceRefresh = false) {
  if (!forceRefresh && cachedEnvStatus && Date.now() - cachedEnvStatus.at < 6e4) {
    return cachedEnvStatus.val;
  }
  const pyCmd = await resolvePythonCommand();
  const probeScript = [
    "import importlib.util, json, sys",
    'mods = {"docx": "docx", "pil": "PIL", "reportlab": "reportlab", "pypdf": "pypdf"}',
    "pkgs = {k: (importlib.util.find_spec(v) is not None) for k, v in mods.items()}",
    'print(json.dumps({"version": sys.version.split()[0], "packages": pkgs}))'
  ].join("\n");
  const pyRes = await new Promise((resolve) => {
    const child = spawn(pyCmd, ["-c", probeScript], { windowsHide: true });
    let stdout = "";
    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.on("error", () => resolve({ ok: false, version: "", packages: { docx: false, pil: false, reportlab: false, pypdf: false } }));
    child.on("close", (code) => {
      if (code === 0 && stdout.trim()) {
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve({
            ok: true,
            version: parsed.version || "",
            packages: {
              docx: Boolean(parsed.packages?.docx),
              pil: Boolean(parsed.packages?.pil),
              reportlab: Boolean(parsed.packages?.reportlab),
              pypdf: Boolean(parsed.packages?.pypdf)
            }
          });
          return;
        } catch {
        }
      }
      resolve({ ok: false, version: "", packages: { docx: false, pil: false, reportlab: false, pypdf: false } });
    });
  });
  const pdfSkillDir = path2.resolve(PLUGIN_ROOT, "..", "book-pdf-style", "skills", "local-book-pdf-style");
  const pdfSkillReady = await exists(path2.join(pdfSkillDir, "build.py")) && await exists(path2.join(pdfSkillDir, "bin", "check.py"));
  const pkgNames = [
    ["docx", "python-docx"],
    ["pil", "pillow"],
    ["reportlab", "reportlab"],
    ["pypdf", "pypdf"]
  ];
  const missingPackages = pkgNames.filter(([k]) => !pyRes.packages[k]).map(([, pipName]) => pipName);
  const allReady = pyRes.ok && missingPackages.length === 0 && pdfSkillReady;
  const installHint = missingPackages.length > 0 ? `${pyCmd} -m pip install ${missingPackages.join(" ")}` : "";
  const val = {
    pythonCmd: pyCmd,
    pythonOk: pyRes.ok,
    pythonVersion: pyRes.version,
    packages: pyRes.packages,
    pdfSkillReady,
    allReady,
    missingPackages,
    installHint,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  cachedEnvStatus = { at: Date.now(), val };
  return val;
}
function assertInsideProject(projectDir, targetPath) {
  const root = path2.resolve(projectDir);
  const resolvedTarget = path2.isAbsolute(targetPath) ? path2.resolve(targetPath) : path2.resolve(root, targetPath);
  const rel = path2.relative(root, resolvedTarget);
  if (rel.startsWith("..") || path2.isAbsolute(rel)) {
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
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise((resolve) => {
    const child = spawn(pyCmd, ["-c", pyCode], {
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
async function findHeadlessBrowserExecutable() {
  if (cachedBrowserExe !== void 0) return cachedBrowserExe;
  const candidates = [];
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const pwDir = path2.join(localAppData, "ms-playwright");
    const dirs = await fs2.readdir(pwDir).catch(() => []);
    for (const d of dirs.sort().reverse()) {
      if (d.startsWith("chromium-")) {
        candidates.push(path2.join(pwDir, d, "chrome-win64", "chrome.exe"));
        candidates.push(path2.join(pwDir, d, "chrome-linux", "chrome"));
      }
    }
  }
  if (process.platform === "win32") {
    candidates.push(
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    );
  } else {
    candidates.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge");
  }
  for (const p of candidates) {
    if (await exists(p)) {
      cachedBrowserExe = p;
      return p;
    }
  }
  cachedBrowserExe = null;
  return null;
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
  const current = targetDir?.trim() ? path2.resolve(targetDir.trim()) : fallback;
  const validCurrent = await isDir(current) ? current : fallback;
  const parent = path2.dirname(validCurrent);
  const parentDir = parent !== validCurrent ? parent : null;
  const subdirs = [];
  try {
    const entries = await fs2.readdir(validCurrent, { withFileTypes: true });
    for (const ent of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".") || ent.name === "node_modules" || ent.name === "$RECYCLE.BIN" || ent.name === "System Volume Information") continue;
      const full = path2.join(validCurrent, ent.name);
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
var cachedPythonCmd, cachedEnvStatus, cachedBrowserExe;
var init_utils = __esm({
  "src/server/utils.ts"() {
    "use strict";
    init_context();
    cachedPythonCmd = null;
    cachedEnvStatus = null;
    cachedBrowserExe = void 0;
  }
});

// src/server.ts
init_context();
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

// src/server/tools/check.ts
import fs10 from "node:fs/promises";
import path10 from "node:path";
import { z } from "zod";

// src/server/p4tools.ts
init_context();
import fs5 from "node:fs/promises";
import path5 from "node:path";

// src/server/metadata.ts
init_utils();
import { spawn as spawn2 } from "node:child_process";
import fs3 from "node:fs/promises";
import path3 from "node:path";
function parseStatusMarkdown(content) {
  const result = {};
  const lines = content.split(/\r?\n/);
  const fieldMap = [
    ["project", /^[-*]\s*项目[：:]\s*(.+)$/],
    ["author", /^[-*]\s*作者[：:]\s*(.+)$/],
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
function inferLockedVersion(statusParsed, statusRaw) {
  const hints = [statusParsed.stage || "", statusParsed.notes || "", statusRaw.slice(0, 600)].join("\n");
  if (/版本锁定\s*[:：]?\s*V1\b|\bV1\b\s*经典版|\(V1\)|（V1）/i.test(hints)) return "v1";
  if (/版本锁定\s*[:：]?\s*V2\b|\bV2\b\s*四源融合|\(V2\)|（V2）/i.test(hints)) return "v2";
  return void 0;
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
function getChapterSortTuple(name) {
  const base = path3.basename(name);
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(base)) {
    return [0, 0, base];
  }
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(base)) {
    return [2, 0, base];
  }
  const chMatch = base.match(/第\s*(\d+)\s*[章讲课节回]/) || base.match(/^(\d+)(?:[-_.\s]|$)/);
  if (chMatch) {
    return [1, Number(chMatch[1]), base];
  }
  return [1, 99999, base];
}
function compareChapterNames(a, b) {
  const [ga, na, sa] = getChapterSortTuple(a);
  const [gb, nb, sb] = getChapterSortTuple(b);
  if (ga !== gb) return ga - gb;
  if (na !== nb) return na - nb;
  return sa.localeCompare(sb, "zh-CN");
}
function getChapterShortLabel(fileName, index) {
  const base = path3.basename(fileName);
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(base)) return "\u5E8F";
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(base)) return "\u8DCB";
  const chMatch = base.match(/第\s*(\d+)\s*[章讲课节回]/) || base.match(/^(\d+)(?:[-_.\s]|$)/);
  if (chMatch) return String(Number(chMatch[1]));
  return String(index + 1);
}
function getChapterSemanticKey(fileName) {
  const base = path3.basename(fileName);
  if (/^(?:序言?|自序|前言|引言|导言|preface|intro)/i.test(base)) return "preface";
  if (/^(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i.test(base)) return "epilogue";
  const chMatch = base.match(/第\s*(\d+)\s*[章讲课节回]/) || base.match(/^(\d+)(?:[-_.\s]|$)/);
  if (chMatch) return `ch:${Number(chMatch[1])}`;
  return null;
}
function sortToneReportFiles(report) {
  if (!report || typeof report !== "object") return report;
  const obj = report;
  if (!Array.isArray(obj.files)) return report;
  return {
    ...obj,
    files: [...obj.files].sort((a, b) => compareChapterNames(a.file || "", b.file || ""))
  };
}
function parseBookSourceFrontMatter(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
      try {
        const decoded = JSON.parse(v);
        v = decoded !== null && decoded !== void 0 ? String(decoded) : "";
      } catch {
        v = v.slice(1, -1);
      }
    } else if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) {
      v = v.slice(1, -1);
    }
    if (v) meta[k] = v;
  }
  return meta;
}
async function parseNamingCandidates(projectDir, rootFiles) {
  const file = rootFiles.find((f) => /书名|naming|title/i.test(f) && /\.(md|txt)$/i.test(f));
  if (!file) return [];
  const raw = await fs3.readFile(path3.join(projectDir, file), "utf8").catch(() => "");
  if (!raw) return [];
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    const m = ln.match(/《([^《》\n]{2,36})》/);
    if (!m) continue;
    const inside = m[1].trim();
    if (/选题立项|写作规范|交付说明|审稿报告/.test(inside)) continue;
    let title = inside;
    let subtitle = "";
    const colonMatch = inside.match(/^(.+?)[：:](.+)$/);
    if (colonMatch) {
      title = colonMatch[1].trim();
      subtitle = colonMatch[2].trim();
    } else {
      const nextSub = (lines[i + 1] || "").trim().match(/^[-*•]?\s*副标题[：:]\s*(.+)$/);
      if (nextSub) subtitle = nextSub[1].trim();
    }
    const key = `${title}|${subtitle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let sellingPoint = "";
    const afterTitle = ln.slice((m.index ?? 0) + m[0].length).replace(/^[\s—\-–:：|·]+/, "").trim();
    if (afterTitle && afterTitle.length <= 80 && !afterTitle.startsWith("#")) {
      sellingPoint = afterTitle;
    } else {
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
        const subLn = lines[j].trim();
        const spMatch = subLn.match(/^[-*•]?\s*(?:一句话卖点|核心卖点|卖点)[：:]\s*(.+)$/);
        if (spMatch) {
          sellingPoint = spMatch[1].trim();
          break;
        }
      }
    }
    results.push({ title, subtitle, sellingPoint });
    if (results.length >= 10) break;
  }
  return results;
}
function normalizePartLead(raw) {
  if (typeof raw === "string") {
    const paras = raw.split(/\r?\n\s*\r?\n/).map((s) => s.trim()).filter(Boolean);
    return paras.length > 0 ? paras : void 0;
  }
  if (Array.isArray(raw)) {
    const paras = raw.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean);
    return paras.length > 0 ? paras : void 0;
  }
  return void 0;
}
async function loadBookMeta(projectDir) {
  const metaPath = path3.join(projectDir, "book-meta.json");
  if (!await exists(metaPath)) return {};
  try {
    const raw = await fs3.readFile(metaPath, "utf8");
    const parsed = JSON.parse(raw);
    const parts = Array.isArray(parsed.parts) ? parsed.parts.filter((p) => p && typeof p.title === "string" && p.title.trim()).map((p) => {
      const lead = normalizePartLead(p.lead);
      return {
        title: p.title.trim(),
        chapters: Array.isArray(p.chapters) ? p.chapters.filter((c) => typeof c === "string" && c.trim()) : [],
        ...lead ? { lead } : {}
      };
    }) : void 0;
    const validTheme = parsed.visualTheme && ["copper", "business", "warm", "magazine"].includes(parsed.visualTheme) ? parsed.visualTheme : void 0;
    const reviewChecklist = parsed.reviewChecklist && typeof parsed.reviewChecklist === "object" && !Array.isArray(parsed.reviewChecklist) ? Object.fromEntries(
      Object.entries(parsed.reviewChecklist).map(([k, v]) => [k, Boolean(v)])
    ) : void 0;
    return {
      title: typeof parsed.title === "string" ? parsed.title : "",
      subtitle: typeof parsed.subtitle === "string" ? parsed.subtitle : "",
      author: typeof parsed.author === "string" ? parsed.author : "",
      flyleafImage: typeof parsed.flyleafImage === "string" ? parsed.flyleafImage : "",
      flyleafCaption: typeof parsed.flyleafCaption === "string" ? parsed.flyleafCaption : "",
      parts,
      targetTotalChars: typeof parsed.targetTotalChars === "number" && parsed.targetTotalChars > 0 ? parsed.targetTotalChars : void 0,
      minChapterChars: typeof parsed.minChapterChars === "number" && parsed.minChapterChars > 0 ? parsed.minChapterChars : void 0,
      maxChapterChars: typeof parsed.maxChapterChars === "number" && parsed.maxChapterChars > 0 ? parsed.maxChapterChars : void 0,
      visualTheme: validTheme,
      reviewChecklist
    };
  } catch {
    return {};
  }
}
async function saveBookMeta(projectDir, patch) {
  const metaPath = path3.join(projectDir, "book-meta.json");
  const prev = await loadBookMeta(projectDir);
  const cleanParts = patch.parts !== void 0 ? patch.parts.filter((p) => p && typeof p.title === "string" && p.title.trim()).map((p) => {
    const lead = normalizePartLead(p.lead);
    return {
      title: p.title.trim(),
      chapters: Array.isArray(p.chapters) ? p.chapters.map((c) => c.trim()).filter(Boolean) : [],
      ...lead ? { lead } : {}
    };
  }) : prev.parts;
  const merged = {
    title: patch.title !== void 0 ? patch.title.trim() : prev.title || "",
    subtitle: patch.subtitle !== void 0 ? patch.subtitle.trim() : prev.subtitle || "",
    author: patch.author !== void 0 ? patch.author.trim() : prev.author || "",
    cover: patch.cover !== void 0 ? patch.cover.trim() : prev.cover || "",
    flyleafImage: patch.flyleafImage !== void 0 ? patch.flyleafImage.trim() : prev.flyleafImage || "",
    flyleafCaption: patch.flyleafCaption !== void 0 ? patch.flyleafCaption.trim() : prev.flyleafCaption || "",
    parts: cleanParts,
    targetTotalChars: patch.targetTotalChars !== void 0 ? patch.targetTotalChars > 0 ? patch.targetTotalChars : void 0 : prev.targetTotalChars,
    minChapterChars: patch.minChapterChars !== void 0 ? patch.minChapterChars > 0 ? patch.minChapterChars : void 0 : prev.minChapterChars,
    maxChapterChars: patch.maxChapterChars !== void 0 ? patch.maxChapterChars > 0 ? patch.maxChapterChars : void 0 : prev.maxChapterChars,
    visualTheme: patch.visualTheme !== void 0 ? patch.visualTheme : prev.visualTheme,
    reviewChecklist: patch.reviewChecklist !== void 0 ? patch.reviewChecklist : prev.reviewChecklist
  };
  await fs3.writeFile(metaPath, JSON.stringify(merged, null, 2), "utf8");
}
async function cleanOldFlyleafFiles(figsDir, keepFileName) {
  const entries = await fs3.readdir(figsDir).catch(() => []);
  for (const f of entries) {
    if (/^flyleaf-guide\./i.test(f) && f !== keepFileName) {
      await fs3.unlink(path3.join(figsDir, f)).catch(() => void 0);
    }
  }
}
async function convertImageBufferToPng(buf, srcExt, destPng) {
  const tmpIn = `${destPng}.src${srcExt}`;
  await fs3.writeFile(tmpIn, buf);
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise((resolve) => {
    const child = spawn2(
      pyCmd,
      [
        "-c",
        'import sys; from PIL import Image; im = Image.open(sys.argv[1]); im.convert("RGBA" if im.mode in ("RGBA","LA","P") else "RGB").save(sys.argv[2], "PNG")',
        tmpIn,
        destPng
      ],
      { windowsHide: true }
    );
    let stderr = "";
    child.stderr.on("data", (c) => {
      stderr += c.toString("utf8");
    });
    child.on("error", (err) => resolve({ code: 1, stderr: String(err) }));
    child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
  });
  await fs3.unlink(tmpIn).catch(() => void 0);
  if (res.code !== 0) {
    throw new Error(`\u8F6C\u6362 ${srcExt} \u56FE\u7247\u4E3A PNG \u5931\u8D25\uFF0C\u8BF7\u6539\u7528 PNG \u6216 JPG \u56FE\u7247\uFF1A${res.stderr.slice(0, 120)}`);
  }
}
async function resolveOrSaveFlyleafImage(projectDir, opts) {
  const b64Raw = (opts.imageBase64 || "").trim();
  if (b64Raw) {
    let ext = path3.extname(opts.imageName || "").toLowerCase();
    let base64Body = b64Raw;
    const dataUriMatch = b64Raw.match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i);
    if (dataUriMatch) {
      const sub = dataUriMatch[1].toLowerCase();
      if (!ext) {
        ext = sub === "jpeg" ? ".jpg" : sub === "svg+xml" ? ".svg" : `.${sub.replace(/[^a-z0-9]/g, "") || "png"}`;
      }
      base64Body = dataUriMatch[2];
    }
    if (ext === ".svg") {
      throw new Error("\u6249\u9875\u5F15\u5BFC\u56FE\u6682\u4E0D\u652F\u6301 SVG \u683C\u5F0F\uFF0C\u8BF7\u4E0A\u4F20 PNG\u3001JPG \u6216 WEBP \u56FE\u7247\u3002");
    }
    if (![".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) {
      ext = ".png";
    }
    const buf = Buffer.from(base64Body, "base64");
    if (buf.byteLength === 0 || buf.byteLength > 8 * 1024 * 1024) {
      throw new Error("\u6249\u9875\u5F15\u5BFC\u56FE\u7247\u5927\u5C0F\u987B\u5728 1 B ~ 8 MB \u4E4B\u95F4");
    }
    const figsDir = path3.join(projectDir, "drafts", "figs");
    await fs3.mkdir(figsDir, { recursive: true });
    if (ext === ".webp" || ext === ".gif") {
      const outPng = path3.join(figsDir, "flyleaf-guide.png");
      await convertImageBufferToPng(buf, ext, outPng);
      await cleanOldFlyleafFiles(figsDir, "flyleaf-guide.png");
      return outPng;
    }
    const outName = `flyleaf-guide${ext}`;
    const outPath = path3.join(figsDir, outName);
    await fs3.writeFile(outPath, buf);
    await cleanOldFlyleafFiles(figsDir, outName);
    return outPath;
  }
  const p = (opts.imagePath || "").trim();
  if (!p) return "";
  const cand = path3.isAbsolute(p) ? path3.resolve(p) : path3.resolve(projectDir, p);
  if (await exists(cand)) {
    const ext = path3.extname(cand).toLowerCase() || ".png";
    if (ext === ".svg") {
      throw new Error("\u6249\u9875\u5F15\u5BFC\u56FE\u6682\u4E0D\u652F\u6301 SVG \u683C\u5F0F\uFF0C\u8BF7\u6539\u7528 PNG\u3001JPG \u6216 WEBP \u56FE\u7247\u3002");
    }
    const figsDir = path3.join(projectDir, "drafts", "figs");
    if (ext === ".webp" || ext === ".gif") {
      await fs3.mkdir(figsDir, { recursive: true });
      const buf = await fs3.readFile(cand);
      const outPng = path3.join(figsDir, "flyleaf-guide.png");
      await convertImageBufferToPng(buf, ext, outPng);
      await cleanOldFlyleafFiles(figsDir, "flyleaf-guide.png");
      return outPng;
    }
    const relToRoot = path3.relative(projectDir, cand);
    if (relToRoot.startsWith("..") || path3.isAbsolute(relToRoot)) {
      await fs3.mkdir(figsDir, { recursive: true });
      const destName = `flyleaf-guide${ext}`;
      const dest = path3.join(figsDir, destName);
      await fs3.copyFile(cand, dest);
      await cleanOldFlyleafFiles(figsDir, destName);
      return dest;
    }
    return cand;
  }
  return p;
}
function toPortableBookSourcePath(projectDir, filePath) {
  const clean = filePath.trim();
  if (!clean) return "";
  const abs = path3.isAbsolute(clean) ? path3.resolve(clean) : path3.resolve(projectDir, clean);
  const relDrafts = path3.relative(path3.join(projectDir, "drafts"), abs);
  if (relDrafts && !relDrafts.startsWith("..") && !path3.isAbsolute(relDrafts)) {
    return relDrafts.replace(/\\/g, "/");
  }
  const relRoot = path3.relative(projectDir, abs);
  if (relRoot && !relRoot.startsWith("..") && !path3.isAbsolute(relRoot)) {
    return relRoot.replace(/\\/g, "/");
  }
  return clean.replace(/\\/g, "/");
}
async function syncBookSourceFrontMatter(projectDir, bookSourcePath, updates) {
  if (!await exists(bookSourcePath)) return;
  const raw = await fs3.readFile(bookSourcePath, "utf8");
  const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
  if (!fmMatch) return;
  const lines = fmMatch[2].split(/\r?\n/);
  const upsert = (key, val, removeWhenEmpty = false) => {
    const clean = (val || "").trim();
    const idx = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
    if (clean) {
      const lineText = `${key}: ${clean}`;
      if (idx >= 0) lines[idx] = lineText;
      else lines.push(lineText);
    } else if (idx >= 0 && removeWhenEmpty) {
      lines.splice(idx, 1);
    }
  };
  if (updates.title !== void 0 && updates.title.trim()) {
    upsert("title", updates.title);
  }
  if (updates.subtitle !== void 0) {
    upsert("subtitle", updates.subtitle, true);
  }
  if (updates.author !== void 0 && updates.author.trim()) {
    upsert("author", updates.author);
  }
  if (updates.visualTheme !== void 0) {
    upsert("theme", updates.visualTheme);
  }
  if (updates.cover !== void 0) {
    upsert("cover", updates.cover ? toPortableBookSourcePath(projectDir, updates.cover) : "", true);
  }
  if (updates.flyleafImage !== void 0) {
    upsert("flyleaf_image", updates.flyleafImage ? toPortableBookSourcePath(projectDir, updates.flyleafImage) : "", true);
    const capOneLine = (updates.flyleafCaption || "").split(/\r?\n|\|/).map((s) => s.trim()).filter(Boolean).join(" | ");
    upsert("flyleaf_caption", updates.flyleafImage ? capOneLine : "", true);
  }
  const nextContent = fmMatch[1] + lines.join("\n") + fmMatch[3] + raw.slice(fmMatch[0].length);
  if (nextContent !== raw) {
    await fs3.writeFile(bookSourcePath, nextContent, "utf8");
  }
}

// src/server/scanner.ts
init_context();
import fs4 from "node:fs/promises";
import os from "node:os";
import path4 from "node:path";
init_utils();
async function scanProjects(extraRoots = []) {
  const recent = await loadRecentState();
  const candidates = /* @__PURE__ */ new Set();
  const roots = [
    ...extraRoots,
    process.cwd(),
    path4.join(process.cwd(), "books"),
    path4.join(os.homedir(), ".gemini", "antigravity", "scratch")
  ];
  for (const p of recent.recentProjects) {
    candidates.add(path4.resolve(p));
  }
  for (const root of roots) {
    const resolved = path4.resolve(root);
    if (!await isDir(resolved)) continue;
    if (await isBookProjectDir(resolved)) {
      candidates.add(resolved);
    }
    try {
      const entries = await fs4.readdir(resolved, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
        const sub = path4.join(resolved, ent.name);
        if (await isBookProjectDir(sub)) {
          candidates.add(sub);
        }
        const subBooks = path4.join(sub, "books");
        if (await isDir(subBooks)) {
          const bookEntries = await fs4.readdir(subBooks, { withFileTypes: true });
          for (const b of bookEntries) {
            if (b.isDirectory()) {
              const bp = path4.join(subBooks, b.name);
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
    const statusPath = path4.join(dir, "STATUS.md");
    const draftsPath = path4.join(dir, "drafts");
    const briefsPath = path4.join(dir, "briefs");
    const hasStatus = await exists(statusPath);
    const hasDrafts = await isDir(draftsPath);
    const hasBriefs = await isDir(briefsPath);
    let draftCount = 0;
    if (hasDrafts) {
      const files = await fs4.readdir(draftsPath);
      draftCount = files.filter((f) => /\.(md|txt)$/i.test(f)).length;
    }
    let name = path4.basename(dir);
    let currentStage = "\u672A\u8BB0\u5F55";
    if (hasStatus) {
      const raw = await fs4.readFile(statusPath, "utf8");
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
  const content = await fs4.readFile(filePath, "utf8");
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  return { exists: true, count: lines.length };
}
async function summarizeSources(filePath) {
  if (!await exists(filePath)) {
    return { exists: false, total: 0, verified: 0, pending: 0, unverifiable: 0 };
  }
  const content = await fs4.readFile(filePath, "utf8");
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
async function summarizeRoster(filePath) {
  if (!await exists(filePath)) {
    return { exists: false, total: 0, publicCase: 0, masked: 0, fictional: 0, pending: 0 };
  }
  const content = await fs4.readFile(filePath, "utf8");
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  let publicCase = 0;
  let masked = 0;
  let fictional = 0;
  let pending = 0;
  for (const line of lines) {
    const parts = line.split("|").map((s) => s.trim());
    const status = parts[2] || "";
    if (status.includes("\u865A\u6784")) fictional++;
    else if (status.includes("\u8131\u654F")) masked++;
    else if (status.includes("\u516C\u5F00")) publicCase++;
    else pending++;
  }
  return { exists: true, total: lines.length, publicCase, masked, fictional, pending };
}
function parseTargetCharsHint(text) {
  const mWan = text.match(/(?:约|目标|预计|篇幅)?\s*(\d+(?:\.\d+)?)\s*(?:-|~|–|至)?\s*(\d+(?:\.\d+)?)?\s*万字/);
  if (mWan) {
    const a = Number(mWan[1]);
    const b = mWan[2] ? Number(mWan[2]) : a;
    return Math.round((a + b) / 2 * 1e4);
  }
  const mK = text.match(/(?:约|目标|预计|篇幅)?\s*(\d+(?:\.\d+)?)\s*[kK]\s*字?/);
  if (mK) {
    return Math.round(Number(mK[1]) * 1e3);
  }
  const mZi = text.match(/(?:约|目标|预计|篇幅)?\s*(\d{3,5})\s*(?:-|~|–|至)?\s*(\d{3,5})?\s*字/);
  if (mZi) {
    const a = Number(mZi[1]);
    const b = mZi[2] ? Number(mZi[2]) : a;
    if (a >= 300) return Math.round((a + b) / 2);
  }
  return void 0;
}
function normalizeChapterHeadingKey(s) {
  return s.replace(/^#+\s*/, "").replace(/^[第\s]*\d+\s*[章讲课节回][：:\s.-]*/, "").replace(/^(?:序言?|自序|前言|引言|导言|后记|结语|尾声|附录)[：:\s.-]*/, "").replace(/[（(\[【][^）)\]】]*(?:字|万|k)[^）)\]】]*[）)\]】]/gi, "").replace(/[^\p{Script=Han}a-zA-Z0-9]+/gu, "").toLowerCase();
}
function findOutlineFileName(rootFiles) {
  return rootFiles.find((f) => /^(?:outline\.md|目录与大纲\.md|大纲\.md)$/i.test(f)) || rootFiles.find((f) => /大纲|outline/i.test(f) && /\.(md|txt)$/i.test(f));
}
function parseOutlineChapterPlan(rawLine, nextRawLine) {
  const line = rawLine.trim();
  if (!line || /^#+\s*(?:目录|全书大纲|出版|定位|核心卖点|分部|第[一二三四五六七八九十\d]+编|第[一二三四五六七八九十\d]+部)\b/i.test(line)) {
    return null;
  }
  const clean = line.replace(/^#{1,4}\s+/, "").replace(/^[-*]\s+/, "").trim();
  const isChapterLine = /^#{2,4}\s+(?:第\s*\d+\s*[章讲课节]|序言?|自序|前言|引言|后记|结语|尾声|Chapter\s+\d+)/i.test(line) || /^(?:第\s*\d+\s*[章讲课节]|Chapter\s+\d+)[：:\s]/i.test(clean) || /^(?:序言?|自序|前言|引言|后记|结语|尾声)(?:[：:\s（(]|$)/.test(clean);
  if (!isChapterLine) return null;
  let targetChars = parseTargetCharsHint(clean);
  if (!targetChars && nextRawLine) {
    const nextLine = nextRawLine.trim();
    if (!/^#{1,4}\s+/.test(nextLine)) {
      targetChars = parseTargetCharsHint(nextLine);
    }
  }
  const numMatch = clean.match(/第\s*(\d+)\s*[章讲课节]|Chapter\s+(\d+)/i);
  const chapterNum = numMatch ? Number(numMatch[1] || numMatch[2]) : void 0;
  const isPreface = /^(?:序言?|自序|前言|引言)/.test(clean);
  const isEpilogue = /^(?:后记|结语|尾声)/.test(clean);
  const displayTitle = clean.replace(/[（(\[【]\s*(?:约|目标|预计|篇幅)?\s*\d+[^）)\]】]*字[^）)\]】]*[）)\]】]/g, "").trim();
  if (!displayTitle) return null;
  return { chapterTitle: displayTitle, targetChars, chapterNum, isPreface, isEpilogue };
}
function matchChapterPlanToFile(plan, chapters, usedFiles) {
  let matched = chapters.find((c) => {
    if (usedFiles.has(c.file)) return false;
    const sem = getChapterSemanticKey(c.file);
    if (plan.isPreface && sem === "preface") return true;
    if (plan.isEpilogue && sem === "epilogue") return true;
    if (plan.chapterNum && sem === `ch:${plan.chapterNum}`) return true;
    return false;
  });
  const planKey = normalizeChapterHeadingKey(plan.chapterTitle);
  if (!matched && planKey.length >= 2) {
    matched = chapters.find((c) => {
      if (usedFiles.has(c.file)) return false;
      const cKey = normalizeChapterHeadingKey(c.title);
      return Boolean(cKey && (cKey.includes(planKey) || planKey.includes(cKey)));
    });
  }
  if (matched) usedFiles.add(matched.file);
  return matched;
}
async function parseOutlineComparison(projectDir, rootFiles, chapters) {
  const outlineName = findOutlineFileName(rootFiles);
  if (!outlineName) {
    return { hasOutline: false, totalPlanned: 0, matchedCount: 0, missingCount: 0, warningCount: 0, items: [] };
  }
  const outlinePath = path4.join(projectDir, outlineName);
  const raw = await fs4.readFile(outlinePath, "utf8").catch(() => "");
  if (!raw.trim()) {
    return { outlinePath, hasOutline: false, totalPlanned: 0, matchedCount: 0, missingCount: 0, warningCount: 0, items: [] };
  }
  const lines = raw.split(/\r?\n/);
  const rawPlans = [];
  for (let i = 0; i < lines.length; i++) {
    const plan = parseOutlineChapterPlan(lines[i], lines[i + 1]);
    if (plan) rawPlans.push(plan);
  }
  const usedFiles = /* @__PURE__ */ new Set();
  const items = rawPlans.map((plan) => {
    const matched = matchChapterPlanToFile(plan, chapters, usedFiles);
    const actualChars = matched ? matched.chars : 0;
    let status = matched ? "matched" : "missing";
    let diffRatio;
    if (matched && plan.targetChars && plan.targetChars > 0) {
      diffRatio = Number((actualChars / plan.targetChars).toFixed(2));
      if (diffRatio < 0.7) status = "under";
      else if (diffRatio > 1.3) status = "over";
    }
    return {
      chapterTitle: plan.chapterTitle,
      targetChars: plan.targetChars,
      matchedFile: matched?.file,
      matchedTitle: matched?.title,
      actualChars,
      status,
      diffRatio
    };
  });
  return {
    outlinePath,
    hasOutline: true,
    totalPlanned: items.length,
    matchedCount: items.filter((it) => it.status !== "missing").length,
    missingCount: items.filter((it) => it.status === "missing").length,
    warningCount: items.filter((it) => it.status === "under" || it.status === "over").length,
    items
  };
}
async function buildProjectOverview(projectDir) {
  const resolved = path4.resolve(projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const rootFiles = await fs4.readdir(resolved).catch(() => []);
  const artifacts = {
    hasTopicBrief: rootFiles.some((f) => /选题|立项|topic/i.test(f)),
    hasTitleList: rootFiles.some((f) => /书名|naming|title/i.test(f)),
    hasOutline: rootFiles.some((f) => /大纲|目录|outline/i.test(f)),
    hasFramework: rootFiles.includes("framework.md") || await exists(path4.join(resolved, "references", "framework.md")),
    hasStyleCard: rootFiles.some((f) => /规范卡|style/i.test(f)),
    hasReviewReport: rootFiles.some((f) => /审稿报告|review[-_ ]?report/i.test(f)),
    hasReaderReport: rootFiles.some((f) => /试读报告|reader[-_ ]?report/i.test(f)),
    hasClaims: rootFiles.includes("claims.txt"),
    hasDeliveryNote: rootFiles.some((f) => /交付说明|delivery/i.test(f)),
    hasDocx: rootFiles.some((f) => /\.docx$/i.test(f)),
    hasEpub: rootFiles.some((f) => /\.epub$/i.test(f)),
    hasPdf: rootFiles.some((f) => /\.pdf$/i.test(f)),
    hasHtmlEbook: rootFiles.some((f) => /手机精装版.*\.html$/i.test(f))
  };
  let statusRaw = "";
  let statusParsed = {};
  const statusPath = path4.join(resolved, "STATUS.md");
  if (await exists(statusPath)) {
    statusRaw = await fs4.readFile(statusPath, "utf8");
    statusParsed = parseStatusMarkdown(statusRaw);
  }
  const briefsDir = path4.join(resolved, "briefs");
  const briefMap = /* @__PURE__ */ new Map();
  const briefSemanticMap = /* @__PURE__ */ new Map();
  if (await isDir(briefsDir)) {
    const bFiles = (await fs4.readdir(briefsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const f of bFiles) {
      const fp = path4.join(briefsDir, f);
      const txt = await fs4.readFile(fp, "utf8").catch(() => "");
      const key = f.replace(/\.(md|txt)$/i, "");
      const item = {
        file: f,
        path: fp,
        title: extractFirstHeading(txt, key)
      };
      briefMap.set(key, item);
      const semKey = getChapterSemanticKey(f);
      if (semKey && !briefSemanticMap.has(semKey)) {
        briefSemanticMap.set(semKey, item);
      }
    }
  }
  const draftsDir = path4.join(resolved, "drafts");
  const chapters = [];
  let totalChars = 0;
  if (await isDir(draftsDir)) {
    const dFiles = (await fs4.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (let i = 0; i < dFiles.length; i++) {
      const f = dFiles[i];
      const fp = path4.join(draftsDir, f);
      const txt = await fs4.readFile(fp, "utf8").catch(() => "");
      const chars = countEffectiveChars(txt);
      totalChars += chars;
      const stem = f.replace(/\.(md|txt)$/i, "");
      const semKey = getChapterSemanticKey(f);
      const matchedBrief = briefMap.get(stem) ?? (semKey ? briefSemanticMap.get(semKey) : void 0);
      const imgMatches = txt.match(/!\[[^\]]*\]\([^)]+\)/g);
      chapters.push({
        file: f,
        path: fp,
        title: extractFirstHeading(txt, stem),
        shortLabel: getChapterShortLabel(f, i),
        chars,
        hasTodoMark: txt.includes("[\u5F85\u6838\u5B9E]"),
        imageCount: imgMatches ? imgMatches.length : 0,
        briefPath: matchedBrief?.path,
        briefFile: matchedBrief?.file
      });
    }
  }
  const extraBriefs = Array.from(briefMap.values()).filter(
    (b) => !chapters.some((c) => c.briefPath === b.path)
  );
  const figsDir = path4.join(draftsDir, "figs");
  let figCount = 0;
  const figSigParts = [];
  if (await isDir(figsDir)) {
    const figFiles = (await fs4.readdir(figsDir)).filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f)).sort();
    figCount = figFiles.length;
    for (const f of figFiles) {
      const st = await fs4.stat(path4.join(figsDir, f)).catch(() => null);
      if (st) figSigParts.push(`${f}:${st.size}:${Math.round(st.mtimeMs)}`);
    }
  }
  const figsSig = figSigParts.join("|");
  const wordlists = {
    terms: await countWordlistEntries(path4.join(resolved, "terms.txt")),
    banned: await countWordlistEntries(path4.join(resolved, "banned.txt")),
    roster: await countWordlistEntries(path4.join(resolved, "roster.txt")),
    required: await countWordlistEntries(path4.join(resolved, "required.txt")),
    aiFlavor: await countWordlistEntries(path4.join(resolved, "ai_flavor.txt")),
    jargon: await countWordlistEntries(path4.join(resolved, "jargon.txt")),
    sources: await summarizeSources(path4.join(resolved, "sources.txt")),
    rosterSummary: await summarizeRoster(path4.join(resolved, "roster.txt"))
  };
  const currentStageId = inferStageId(statusParsed.stage ?? "", artifacts, chapters.length, briefMap.size);
  const lockedVersion = inferLockedVersion(statusParsed, statusRaw);
  async function readOptionalJson(fileName) {
    const fp = path4.join(resolved, fileName);
    if (!await exists(fp)) return null;
    try {
      return JSON.parse(await fs4.readFile(fp, "utf8"));
    } catch {
      return null;
    }
  }
  const toneSnapshots = {
    before: sortToneReportFiles(await readOptionalJson("tone-before.json")),
    after: sortToneReportFiles(await readOptionalJson("tone-after.json"))
  };
  const deliverables = await collectDeliverables(resolved);
  const findStageFile = (pattern) => {
    const match = rootFiles.find((f) => pattern.test(f));
    return match ? path4.join(resolved, match) : null;
  };
  const stageBriefFiles = Array.from(briefMap.values()).slice(0, 12).map((b) => ({
    label: `\u7B80\u62A5\uFF1A${b.title.slice(0, 14)}`,
    path: b.path,
    exists: true
  }));
  const stageSampleDrafts = chapters.slice(0, 2).map((c) => ({
    label: `\u6837\u7AE0\uFF1A${c.shortLabel || c.file}`,
    path: c.path,
    exists: true
  }));
  const stageDraftLinks = chapters.slice(0, 8).map((c) => ({
    label: `${c.shortLabel ? `${c.shortLabel} ` : ""}${c.title.slice(0, 12)}`,
    path: c.path,
    exists: true
  }));
  const stageFiles = {
    "0": [{ label: "\u9009\u9898\u7ACB\u9879\u4E66", path: findStageFile(/选题|立项|topic/i) || path4.join(resolved, "topic-brief.md"), exists: artifacts.hasTopicBrief }],
    "1": [{ label: "\u4E66\u540D\u5907\u9009\u6E05\u5355", path: findStageFile(/书名|naming|title/i) || path4.join(resolved, "naming-candidates.md"), exists: artifacts.hasTitleList }],
    "2": [
      { label: "\u76EE\u5F55\u4E0E\u5927\u7EB2", path: findStageFile(/大纲|目录|outline/i) || path4.join(resolved, "outline.md"), exists: artifacts.hasOutline },
      { label: "\u7406\u8BBA\u6846\u67B6\u8BF4\u660E\u4E66", path: path4.join(resolved, "framework.md"), exists: artifacts.hasFramework }
    ],
    "3": [
      { label: "\u5199\u4F5C\u89C4\u8303\u5361", path: findStageFile(/规范卡|style/i) || path4.join(resolved, "style-card.md"), exists: artifacts.hasStyleCard },
      ...stageSampleDrafts
    ],
    "3.5": [
      { label: "\u9879\u76EE\u72B6\u6001 (STATUS.md)", path: statusPath, exists: Boolean(statusRaw) },
      ...stageBriefFiles
    ],
    "4": [
      { label: "\u9879\u76EE\u72B6\u6001 (STATUS.md)", path: statusPath, exists: Boolean(statusRaw) },
      ...stageDraftLinks
    ],
    "5": [
      { label: "\u5BA1\u7A3F\u62A5\u544A", path: findStageFile(/审稿报告|review[-_ ]?report/i) || path4.join(resolved, "review-report.md"), exists: artifacts.hasReviewReport },
      { label: "\u8BD5\u8BFB\u62A5\u544A", path: findStageFile(/试读报告|reader[-_ ]?report/i) || path4.join(resolved, "reader-report.md"), exists: artifacts.hasReaderReport },
      { label: "\u6838\u5FC3\u8BBA\u70B9\u6E05\u5355 (claims.txt)", path: path4.join(resolved, "claims.txt"), exists: artifacts.hasClaims }
    ],
    "6": [
      { label: "\u4EA4\u4ED8\u8BF4\u660E", path: findStageFile(/交付说明|delivery/i) || path4.join(resolved, "\u4EA4\u4ED8\u8BF4\u660E.md"), exists: artifacts.hasDeliveryNote },
      { label: "PDF \u6392\u7248\u6E90 (book_source.md)", path: path4.join(resolved, "book_source.md"), exists: rootFiles.includes("book_source.md") }
    ]
  };
  const bookMeta = await loadBookMeta(resolved);
  const namingCandidates = await parseNamingCandidates(resolved, rootFiles);
  const outlineComparison = await parseOutlineComparison(resolved, rootFiles, chapters);
  return {
    projectDir: resolved,
    projectName: bookMeta.title ? bookMeta.subtitle ? `\u300A${bookMeta.title}\uFF1A${bookMeta.subtitle}\u300B` : `\u300A${bookMeta.title}\u300B` : statusParsed.project || path4.basename(resolved),
    currentStageId,
    lockedVersion,
    bookMeta,
    namingCandidates,
    outlineComparison,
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
      briefCoveredChapters: chapters.filter((c) => Boolean(c.briefPath)).length,
      illustratedChapters: chapters.filter((c) => c.imageCount > 0).length,
      totalChars,
      figCount,
      figsSig,
      todoChapters: chapters.filter((c) => c.hasTodoMark).length
    },
    chapters,
    extraBriefs,
    wordlists,
    toneSnapshots,
    deliverables
  };
}
async function parseSourcesFile(filePath) {
  if (!await exists(filePath)) return [];
  const content = await fs4.readFile(filePath, "utf8");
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
  const content = await fs4.readFile(filePath, "utf8");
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
async function parseTermsFile(filePath) {
  if (!await exists(filePath)) return [];
  const content = await fs4.readFile(filePath, "utf8");
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    const eq = raw.indexOf("=");
    const standard = (eq >= 0 ? raw.slice(0, eq) : raw).trim();
    const aliases = eq >= 0 ? raw.slice(eq + 1).trim() : "";
    if (standard) {
      entries.push({ standard, aliases, lineNo: i + 1 });
    }
  }
  return entries;
}
async function parseBannedFile(filePath) {
  if (!await exists(filePath)) return [];
  const content = await fs4.readFile(filePath, "utf8");
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    const isRegex = raw.startsWith("re:");
    const pattern = (isRegex ? raw.slice(3) : raw).trim();
    if (pattern) {
      entries.push({ pattern, isRegex, lineNo: i + 1 });
    }
  }
  return entries;
}
async function parseRequiredFile(filePath) {
  if (!await exists(filePath)) return [];
  const content = await fs4.readFile(filePath, "utf8");
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith("#")) continue;
    const parts = raw.split("|");
    let trigger = (parts[0] || "").trim();
    const isRegex = trigger.startsWith("re:");
    if (isRegex) trigger = trigger.slice(3).trim();
    const items = parts.slice(1).join(" | ").trim();
    if (trigger) {
      entries.push({ trigger, isRegex, items, lineNo: i + 1 });
    }
  }
  return entries;
}
async function collectDeliverables(resolved) {
  const entries = await fs4.readdir(resolved, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  async function pick(kind, label, matcher) {
    const matched = files.filter(matcher);
    if (matched.length === 0) return { kind, label, exists: false };
    const name = matched[0];
    const fp = path4.join(resolved, name);
    const st = await fs4.stat(fp).catch(() => null);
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
    await pick("epub", "EPUB \u7535\u5B50\u4E66", (n) => /\.epub$/i.test(n) && !/试读样章/i.test(n)),
    await pick("html", "\u7CBE\u88C5 HTML \u7535\u5B50\u4E66", (n) => (/手机精装版.*\.html$/i.test(n) || /\.html$/i.test(n)) && !/试读样章/i.test(n)),
    await pick("pdf_sample", "\u6392\u7248\u6837\u5F20 PDF", (n) => n === "sample_typesetting.pdf" || /样张.*\.pdf$/i.test(n)),
    await pick("pdf", "\u94DC\u91D1\u6392\u7248 PDF", (n) => /\.pdf$/i.test(n) && !/样张/i.test(n)),
    await pick("pdf_md", "PDF \u6392\u7248\u6E90 MD", (n) => n === "book_source.md" || /稿件\.md$/i.test(n))
  ];
}
async function getProjectRegistries(projectDir) {
  const resolved = path4.resolve(projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const sourcesPath = path4.join(resolved, "sources.txt");
  const rosterPath = path4.join(resolved, "roster.txt");
  const termsPath = path4.join(resolved, "terms.txt");
  const bannedPath = path4.join(resolved, "banned.txt");
  const requiredPath = path4.join(resolved, "required.txt");
  const aiFlavorPath = path4.join(resolved, "ai_flavor.txt");
  const jargonPath = path4.join(resolved, "jargon.txt");
  const sources = await parseSourcesFile(sourcesPath);
  const roster = await parseRosterFile(rosterPath);
  const terms = await parseTermsFile(termsPath);
  const banned = await parseBannedFile(bannedPath);
  const required = await parseRequiredFile(requiredPath);
  const aiFlavor = await parseBannedFile(aiFlavorPath);
  const jargon = await parseBannedFile(jargonPath);
  const draftsDir = path4.join(resolved, "drafts");
  if (sources.length > 0 && await isDir(draftsDir)) {
    const chFiles = (await fs4.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    const backlinkMap = /* @__PURE__ */ new Map();
    for (const cf of chFiles) {
      const fp = path4.join(draftsDir, cf);
      const txt = await fs4.readFile(fp, "utf8").catch(() => "");
      const lines = txt.split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx++) {
        const re = /【[Ss](\d+)】/g;
        let m;
        while ((m = re.exec(lines[idx])) !== null) {
          const sid = `S${String(Number(m[1])).padStart(3, "0")}`;
          let perFile = backlinkMap.get(sid);
          if (!perFile) {
            perFile = /* @__PURE__ */ new Map();
            backlinkMap.set(sid, perFile);
          }
          const existing = perFile.get(cf);
          if (existing) {
            existing.count += 1;
          } else {
            perFile.set(cf, { file: cf, path: fp, lineNo: idx + 1, count: 1 });
          }
        }
      }
    }
    for (const s of sources) {
      const norm = s.id.trim().match(/(\d+)/);
      const key = norm ? `S${String(Number(norm[1])).padStart(3, "0")}` : s.id.trim();
      const mapForId = backlinkMap.get(key);
      s.citedIn = mapForId ? Array.from(mapForId.values()) : [];
    }
  }
  const statusPath = path4.join(resolved, "STATUS.md");
  const statusParsed = await exists(statusPath) ? parseStatusMarkdown(await fs4.readFile(statusPath, "utf8")) : {};
  const bookSourcePath = path4.join(resolved, "book_source.md");
  const frontMeta = await exists(bookSourcePath) ? parseBookSourceFrontMatter(await fs4.readFile(bookSourcePath, "utf8")) : {};
  const bookMeta = await loadBookMeta(resolved);
  const rootFiles = await fs4.readdir(resolved).catch(() => []);
  const coverCandidates = [];
  const flyleafCandidates = [];
  const coverRegex = /(?:^|[-_\s])(cover|封面)(?:[-_.\s]|$)/i;
  for (const f of rootFiles) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(f)) {
      const fp = path4.join(resolved, f);
      flyleafCandidates.push(fp);
      if (coverRegex.test(f)) coverCandidates.push(fp);
    }
  }
  const figsDir = path4.join(resolved, "drafts", "figs");
  if (await isDir(figsDir)) {
    const figFiles = await fs4.readdir(figsDir).catch(() => []);
    for (const f of figFiles) {
      if (/\.(png|jpe?g|webp|gif)$/i.test(f)) {
        const fp = path4.join(figsDir, f);
        flyleafCandidates.push(fp);
        if (coverRegex.test(f)) coverCandidates.push(fp);
      }
    }
  }
  const coverWeight = (p) => {
    const base = path4.basename(p).toLowerCase();
    if (/cover_full|完整封面/.test(base)) return 0;
    return 1;
  };
  coverCandidates.sort((a, b) => coverWeight(a) - coverWeight(b) || a.localeCompare(b));
  const flyleafWeight = (p) => {
    const base = path4.basename(p).toLowerCase();
    if (/flyleaf|qr|qrcode|brand|guide|二维码|微信|公众号|扉页/.test(base)) return 0;
    if (coverRegex.test(base)) return 2;
    return 1;
  };
  flyleafCandidates.sort((a, b) => flyleafWeight(a) - flyleafWeight(b) || a.localeCompare(b));
  let resolvedFlyleaf = frontMeta.flyleaf_image || bookMeta.flyleafImage || "";
  if (resolvedFlyleaf && !path4.isAbsolute(resolvedFlyleaf)) {
    const fromRoot = path4.resolve(resolved, resolvedFlyleaf);
    const fromDrafts = path4.resolve(resolved, "drafts", resolvedFlyleaf);
    if (await exists(fromRoot)) resolvedFlyleaf = fromRoot;
    else if (await exists(fromDrafts)) resolvedFlyleaf = fromDrafts;
  }
  const rawTitle = frontMeta.title || bookMeta.title || statusParsed.project || path4.basename(resolved);
  const cleanTitle = rawTitle.replace(/^[《「]|[》」]$/g, "").trim();
  const cleanSub = frontMeta.subtitle || bookMeta.subtitle || "";
  const deliveryNotePath = await exists(path4.join(resolved, "delivery-note.md")) && !await exists(path4.join(resolved, "\u4EA4\u4ED8\u8BF4\u660E.md")) ? path4.join(resolved, "delivery-note.md") : path4.join(resolved, "\u4EA4\u4ED8\u8BF4\u660E.md");
  const hasBookSource = await exists(bookSourcePath);
  const metaJsonPath = path4.join(resolved, "book-meta.json");
  let bookMetaNewer = false;
  let missingPartLead = false;
  if (hasBookSource) {
    const bsRaw = await fs4.readFile(bookSourcePath, "utf8").catch(() => "");
    const parts = bookMeta.parts ?? [];
    for (const pt of parts) {
      if (!bsRaw.includes(`@part ${pt.title}`)) {
        missingPartLead = true;
        break;
      }
      if (pt.lead && pt.lead.length > 0 && !bsRaw.includes(pt.lead[0].slice(0, 16))) {
        missingPartLead = true;
        break;
      }
    }
    if (await exists(metaJsonPath)) {
      const [bsStat, metaStat] = await Promise.all([
        fs4.stat(bookSourcePath).catch(() => null),
        fs4.stat(metaJsonPath).catch(() => null)
      ]);
      if (bsStat && metaStat && metaStat.mtimeMs > bsStat.mtimeMs + 1e3) {
        bookMetaNewer = true;
      }
    }
  }
  return {
    projectDir: resolved,
    sourcesPath,
    rosterPath,
    termsPath,
    bannedPath,
    requiredPath,
    aiFlavorPath,
    jargonPath,
    sources,
    roster,
    terms,
    banned,
    required,
    aiFlavor,
    jargon,
    envStatus: await checkRuntimeEnvironment(false),
    deliverables: await collectDeliverables(resolved),
    coverCandidates,
    flyleafCandidates,
    deliveryNotePath,
    metaSync: {
      hasBookSource,
      bookMetaNewer,
      missingPartLead
    },
    defaults: {
      title: cleanTitle,
      subtitle: cleanSub,
      author: frontMeta.author || statusParsed.author || bookMeta.author || "",
      slug: frontMeta.slug || path4.basename(resolved),
      themes: frontMeta.themes || "",
      filePrefix: cleanTitle.replace(/[\\/:*?"<>|]/g, "").slice(0, 24) || path4.basename(resolved),
      cover: coverCandidates[0] || "",
      flyleafImage: resolvedFlyleaf,
      flyleafCaption: (frontMeta.flyleaf_caption || bookMeta.flyleafCaption || "").replace(/\s*\|\s*/g, "\n"),
      visualTheme: bookMeta.visualTheme || "copper"
    }
  };
}
function normalizePartHeadingKey(title) {
  return title.replace(/^[#*\s]+/, "").replace(/^(?:PART\s*[0-9IVXivx]+|第\s*[一二三四五六七八九十百\d]+\s*[编部篇](?:分)?|[上中下]篇)[：:\s、.—\-]*/i, "").replace(/[^\p{Script=Han}a-zA-Z0-9]+/gu, "").toLowerCase();
}
async function extractPartsFromOutline(projectDir) {
  const resolved = path4.resolve(projectDir);
  const rootFiles = await fs4.readdir(resolved).catch(() => []);
  const outlineName = findOutlineFileName(rootFiles);
  if (!outlineName) {
    return { hasOutline: false, parts: [], totalParts: 0, totalPlannedInParts: 0, matchedChapters: 0 };
  }
  const outlinePath = path4.join(resolved, outlineName);
  const raw = await fs4.readFile(outlinePath, "utf8").catch(() => "");
  if (!raw.trim()) {
    return { hasOutline: false, outlinePath, parts: [], totalParts: 0, totalPlannedInParts: 0, matchedChapters: 0 };
  }
  const draftsDir = path4.join(resolved, "drafts");
  const chapters = [];
  if (await isDir(draftsDir)) {
    const dFiles = (await fs4.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const f of dFiles) {
      const txt = await fs4.readFile(path4.join(draftsDir, f), "utf8").catch(() => "");
      const stem = f.replace(/\.(md|txt)$/i, "");
      chapters.push({ file: f, title: extractFirstHeading(txt, stem) });
    }
  }
  const lines = raw.split(/\r?\n/);
  const rawParts = [];
  let currentPart = null;
  const partHeaderRe = /^#{1,3}\s+(?:PART\s*[0-9IVXivx]+|第\s*[一二三四五六七八九十百\d]+\s*[编部篇](?:分)?|[上中下]篇)(?:$|[：:\s、.—\-（(])/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (partHeaderRe.test(line)) {
      const cleanTitle = line.replace(/^#{1,3}\s+/, "").replace(/\*\*/g, "").replace(/[（(\[【]\s*(?:约|目标|预计|篇幅)?\s*\d+[^）)\]】]*字[^）)\]】]*[）)\]】]/g, "").trim();
      if (cleanTitle) {
        currentPart = { title: cleanTitle, planned: [] };
        rawParts.push(currentPart);
      }
      continue;
    }
    if (currentPart) {
      const plan = parseOutlineChapterPlan(line, lines[i + 1]);
      if (plan) currentPart.planned.push(plan);
    }
  }
  const existingMeta = await loadBookMeta(resolved);
  const existingParts = existingMeta.parts || [];
  const usedFiles = /* @__PURE__ */ new Set();
  const usedExistingIdx = /* @__PURE__ */ new Set();
  let matchedChapters = 0;
  let totalPlannedInParts = 0;
  const parts = rawParts.map((rp, pIdx) => {
    totalPlannedInParts += rp.planned.length;
    const chapFiles = [];
    for (const plan of rp.planned) {
      const matched = matchChapterPlanToFile(plan, chapters, usedFiles);
      if (matched) {
        chapFiles.push(matched.file);
        matchedChapters++;
      }
    }
    const newKey = normalizePartHeadingKey(rp.title);
    let matchedIdx = existingParts.findIndex((ep, idx) => !usedExistingIdx.has(idx) && ep.title.trim() === rp.title.trim());
    if (matchedIdx < 0 && newKey.length >= 2) {
      matchedIdx = existingParts.findIndex((ep, idx) => {
        if (usedExistingIdx.has(idx)) return false;
        const oldKey = normalizePartHeadingKey(ep.title);
        return Boolean(oldKey && (oldKey === newKey || oldKey.includes(newKey) || newKey.includes(oldKey)));
      });
    }
    if (matchedIdx < 0 && existingParts.length === rawParts.length && !usedExistingIdx.has(pIdx)) {
      matchedIdx = pIdx;
    }
    let preservedLead;
    if (matchedIdx >= 0) {
      usedExistingIdx.add(matchedIdx);
      const lead = existingParts[matchedIdx]?.lead;
      if (lead && lead.length > 0) preservedLead = [...lead];
    }
    return preservedLead ? { title: rp.title, chapters: chapFiles, lead: preservedLead } : { title: rp.title, chapters: chapFiles };
  });
  return {
    hasOutline: true,
    outlinePath,
    parts,
    totalParts: parts.length,
    totalPlannedInParts,
    matchedChapters
  };
}

// src/server/p4tools.ts
init_utils();
var CITE_INLINE_RE = /【(S(?:-new-\d+|\d+))】/g;
var CITE_STRIP_RE = /【S(?:-new-\d+|\d+)】/g;
async function exportMergedMarkdown(params) {
  const resolved = path5.resolve(params.projectDir);
  const draftsDir = path5.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const meta = await loadBookMeta(resolved);
  const title = (meta.title || path5.basename(resolved)).trim();
  const safePrefix = (params.filePrefix || title || "book").replace(/[\\/:*?"<>|]/g, "").trim() || "book";
  const files = (await fs5.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
  if (files.length === 0) {
    throw new Error("drafts/ \u76EE\u5F55\u6682\u65E0\u53EF\u5408\u5E76\u7684\u6587\u7A3F\u6587\u4EF6");
  }
  const parts = [
    `# \u300A${title}\u300B${meta.subtitle ? `\uFF1A${meta.subtitle}` : ""}`,
    meta.author ? `> \u4F5C\u8005\uFF1A${meta.author}` : "",
    "",
    "---",
    ""
  ].filter((x, i) => i !== 1 || Boolean(x));
  let totalChars = 0;
  for (const fn of files) {
    let raw = await fs5.readFile(path5.join(draftsDir, fn), "utf8");
    if (params.stripCites !== false) {
      raw = raw.replace(CITE_STRIP_RE, "");
    }
    raw = raw.trim();
    if (!raw) continue;
    totalChars += countEffectiveChars(raw);
    parts.push(raw, "", "---", "");
  }
  const outFile = `${safePrefix}-\u5168\u6587\u5408\u7A3F.md`;
  const outPath = assertInsideProject(resolved, outFile);
  await fs5.writeFile(outPath, parts.join("\n"), "utf8");
  const st = await fs5.stat(outPath);
  return {
    ok: true,
    fileName: outFile,
    path: outPath,
    chapterCount: files.length,
    charCount: totalChars,
    sizeBytes: st.size
  };
}
async function exportSampleBundle(params) {
  const resolved = path5.resolve(params.projectDir);
  const draftsDir = path5.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const nChaps = Math.max(1, Math.min(10, Math.round(params.sampleChapters || 2)));
  const skillFolder = params.version === "v1" ? "local-bestseller-book" : "local-bestseller-book-v2";
  const skillBinDir = path5.join(PLUGIN_ROOT, "skills", skillFolder, "bin");
  const meta = await loadBookMeta(resolved);
  const theme = params.visualTheme || meta.visualTheme || "copper";
  const htmlPreset = theme === "copper" ? "song" : theme;
  const safePrefix = (params.filePrefix || params.title || path5.basename(resolved)).replace(/[\\/:*?"<>|]/g, "").trim() || "book";
  const sampleHtmlPath = assertInsideProject(resolved, `${safePrefix}-\u8BD5\u8BFB\u6837\u7AE0(${nChaps}\u7BC7).html`);
  const sampleEpubPath = assertInsideProject(resolved, `${safePrefix}-\u8BD5\u8BFB\u6837\u7AE0(${nChaps}\u7BC7).epub`);
  const htmlArgs = [
    "--dir",
    "drafts/",
    "--title",
    `${params.title}\uFF08\u8BD5\u8BFB\u6837\u7AE0\uFF09`,
    "--output",
    sampleHtmlPath,
    "--preset",
    htmlPreset,
    "--sample-chapters",
    String(nChaps)
  ];
  if (params.subtitle) htmlArgs.push("--subtitle", params.subtitle);
  if (params.author) htmlArgs.push("--author", params.author);
  if (params.stripCites !== false) htmlArgs.push("--strip-cites");
  const epubArgs = [
    "--dir",
    "drafts/",
    "--title",
    `${params.title}\uFF08\u8BD5\u8BFB\u6837\u7AE0\uFF09`,
    "--output",
    sampleEpubPath,
    "--theme",
    theme,
    "--sample-chapters",
    String(nChaps)
  ];
  if (params.subtitle) epubArgs.push("--subtitle", params.subtitle);
  if (params.author) epubArgs.push("--author", params.author);
  if (params.stripCites !== false) epubArgs.push("--strip-cites");
  const htmlRes = await runPythonScript(path5.join(skillBinDir, "make_html.py"), htmlArgs, resolved);
  const epubRes = await runPythonScript(path5.join(skillBinDir, "make_epub.py"), epubArgs, resolved);
  const outputs = [];
  outputs.push({
    kind: "html",
    ok: htmlRes.code === 0,
    fileName: path5.basename(sampleHtmlPath),
    path: sampleHtmlPath,
    sizeBytes: await exists(sampleHtmlPath) ? (await fs5.stat(sampleHtmlPath)).size : void 0,
    error: htmlRes.code === 0 ? void 0 : htmlRes.stderr || htmlRes.stdout
  });
  outputs.push({
    kind: "epub",
    ok: epubRes.code === 0,
    fileName: path5.basename(sampleEpubPath),
    path: sampleEpubPath,
    sizeBytes: await exists(sampleEpubPath) ? (await fs5.stat(sampleEpubPath)).size : void 0,
    error: epubRes.code === 0 ? void 0 : epubRes.stderr || epubRes.stdout
  });
  return {
    ok: outputs.some((o) => o.ok),
    allOk: outputs.every((o) => o.ok),
    sampleChapters: nChaps,
    outputs
  };
}
async function saveReviewChecklist(projectDir, checklist) {
  const resolved = path5.resolve(projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const clean = Object.fromEntries(Object.entries(checklist).map(([k, v]) => [k, Boolean(v)]));
  await saveBookMeta(resolved, { reviewChecklist: clean });
  return clean;
}
async function readClaimsAndReports(projectDir) {
  const resolved = path5.resolve(projectDir);
  const claimsPath = path5.join(resolved, "claims.txt");
  const rootFiles = await fs5.readdir(resolved).catch(() => []);
  const reviewFile = rootFiles.find((f) => /审稿报告|review[-_ ]?report/i.test(f)) || "review-report.md";
  const readerFile = rootFiles.find((f) => /试读报告|reader[-_ ]?report/i.test(f)) || "reader-report.md";
  const reviewPath = path5.join(resolved, reviewFile);
  const readerPath = path5.join(resolved, readerFile);
  const claims = [];
  if (await exists(claimsPath)) {
    const raw = await fs5.readFile(claimsPath, "utf8");
    raw.split(/\r?\n/).forEach((ln, idx) => {
      const t = ln.trim();
      if (!t || t.startsWith("#")) return;
      const sep = t.indexOf("|");
      if (sep >= 0) {
        claims.push({
          chapter: t.slice(0, sep).trim(),
          claim: t.slice(sep + 1).trim(),
          lineNo: idx + 1
        });
      } else {
        claims.push({ chapter: "\u5168\u4E66", claim: t, lineNo: idx + 1 });
      }
    });
  }
  return {
    claimsPath,
    claims,
    reviewReport: {
      exists: await exists(reviewPath),
      fileName: reviewFile,
      path: reviewPath
    },
    readerReport: {
      exists: await exists(readerPath),
      fileName: readerFile,
      path: readerPath
    }
  };
}
async function saveClaimsFile(projectDir, entries) {
  const resolved = path5.resolve(projectDir);
  const claimsPath = assertInsideProject(resolved, "claims.txt");
  const lines = [
    "# \u6BCF\u7AE0\u6838\u5FC3\u8BBA\u70B9\u6E05\u5355\uFF08\u683C\u5F0F\uFF1A\u7B2CX\u7AE0 | \u4E00\u53E5\u8BDD\u6838\u5FC3\u8BBA\u70B9\uFF09",
    ...entries.filter((e) => e.claim.trim()).map((e) => `${(e.chapter || "\u5168\u4E66").trim()} | ${e.claim.trim()}`),
    ""
  ];
  await fs5.writeFile(claimsPath, lines.join("\n"), "utf8");
  return readClaimsAndReports(resolved);
}
async function auditProjectHealth(projectDir) {
  const resolved = path5.resolve(projectDir);
  const draftsDir = path5.join(resolved, "drafts");
  const sources = await parseSourcesFile(path5.join(resolved, "sources.txt"));
  const sourceMap = new Map(sources.map((s) => [s.id.trim(), s]));
  const usedSourceIds = /* @__PURE__ */ new Set();
  const orphanCitations = [];
  const pendingOccurrences = [];
  const chapterStructures = [];
  if (await isDir(draftsDir)) {
    const files = (await fs5.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const file of files) {
      const content = await fs5.readFile(path5.join(draftsDir, file), "utf8");
      const lines = content.split(/\r?\n/);
      const stem = file.replace(/\.(md|txt)$/i, "");
      const title = extractFirstHeading(content, stem);
      const chars = countEffectiveChars(content);
      let h2Count = 0;
      let quoteCount = 0;
      let warnCount = 0;
      let tableCount = 0;
      let figureCount = 0;
      let citeCount = 0;
      let inQuote = false;
      let inWarn = false;
      let inTable = false;
      for (let li = 0; li < lines.length; li++) {
        const rawLine = lines[li];
        const trimmed = rawLine.trim();
        if (/^##\s+/.test(trimmed)) h2Count++;
        if (/^!\[[^\]]*\]\([^)]+\)/.test(trimmed)) figureCount++;
        if (trimmed.startsWith("!>")) {
          if (!inWarn) warnCount++;
          inWarn = true;
          inQuote = false;
          inTable = false;
        } else if (trimmed.startsWith(">")) {
          if (!inQuote) quoteCount++;
          inQuote = true;
          inWarn = false;
          inTable = false;
        } else if (/^\|.*\|/.test(trimmed)) {
          if (!inTable) tableCount++;
          inTable = true;
          inQuote = false;
          inWarn = false;
        } else {
          inQuote = false;
          inWarn = false;
          inTable = false;
        }
        CITE_INLINE_RE.lastIndex = 0;
        let m;
        while ((m = CITE_INLINE_RE.exec(rawLine)) !== null) {
          citeCount++;
          const citeId = m[1];
          const src = sourceMap.get(citeId);
          if (!src) {
            if (orphanCitations.length < 100) {
              orphanCitations.push({
                citeId,
                file,
                lineNo: li + 1,
                snippet: trimmed.slice(0, 80)
              });
            }
          } else {
            usedSourceIds.add(citeId);
            if (src.status.includes("\u5F85\u6838\u5B9E") && pendingOccurrences.length < 100) {
              pendingOccurrences.push({
                citeId,
                claim: src.claim,
                file,
                lineNo: li + 1
              });
            }
          }
        }
      }
      const blockTotal = h2Count + quoteCount + warnCount + tableCount + figureCount;
      chapterStructures.push({
        file,
        title,
        chars,
        h2Count,
        quoteCount,
        warnCount,
        tableCount,
        figureCount,
        citeCount,
        plainStretchAlert: chars >= 1500 && blockTotal === 0
      });
    }
  }
  const unusedSources = sources.filter((s) => !usedSourceIds.has(s.id.trim())).map((s) => ({ id: s.id, claim: s.claim, status: s.status }));
  const claimsMeta = await readClaimsAndReports(resolved);
  return {
    orphanCitations,
    unusedSources,
    pendingOccurrences,
    chapterStructures,
    claimsCount: claimsMeta.claims.length,
    hasReviewReport: claimsMeta.reviewReport.exists,
    hasReaderReport: claimsMeta.readerReport.exists
  };
}
function sanitizeChapterFileName(raw) {
  const cleaned = path5.basename(raw.trim()).replace(/[\\/:*?"<>|]/g, "-");
  if (!cleaned) throw new Error("\u7AE0\u8282\u6587\u4EF6\u540D\u4E0D\u80FD\u4E3A\u7A7A");
  return /\.(md|txt)$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
}
async function createChapterScaffold(params) {
  const resolved = path5.resolve(params.projectDir);
  const draftsDir = path5.join(resolved, "drafts");
  const briefsDir = path5.join(resolved, "briefs");
  await fs5.mkdir(draftsDir, { recursive: true });
  const existing = (await fs5.readdir(draftsDir).catch(() => [])).filter((f) => /\.(md|txt)$/i.test(f));
  let maxSeq = 0;
  for (const fn of existing) {
    const m = fn.match(/^(\d{1,3})[-_.]/);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  const createdFiles = [];
  const skippedFiles = [];
  for (const item of params.items) {
    const title = item.title.trim();
    if (!title) continue;
    let fileName;
    if (item.fileName && item.fileName.trim()) {
      fileName = sanitizeChapterFileName(item.fileName);
    } else {
      maxSeq++;
      const seqStr = String(maxSeq).padStart(2, "0");
      const slugTitle = title.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28) || `chapter-${seqStr}`;
      fileName = `${seqStr}-${slugTitle}.md`;
    }
    const draftPath = assertInsideProject(resolved, path5.join("drafts", fileName));
    if (await exists(draftPath)) {
      skippedFiles.push(`drafts/${fileName}`);
      continue;
    }
    const heading = /^第\s*\d+\s*[章讲]|^(?:序言?|前言|后记|结语)/.test(title) ? title : title;
    const draftBody = [
      `# ${heading}`,
      "",
      "<!-- \u5F00\u7BC7\u94A9\u5B50\uFF1A\u7528\u771F\u5B9E\u75DB\u70B9\u573A\u666F\u3001\u53CD\u5E38\u8BC6\u4E8B\u5B9E\u6216\u5177\u4F53\u95EE\u9898\u5207\u5165\uFF08300 \u5B57\u5185\uFF09 -->",
      "",
      "## \u7B2C\u4E00\u8282 \u6838\u5FC3\u95EE\u9898\u62C6\u89E3",
      "",
      "\u5F85\u64B0\u5199\u6B63\u6587\u5185\u5BB9\u3002",
      "",
      "## \u7B2C\u4E8C\u8282 \u53EF\u843D\u5730\u7684\u65B9\u6CD5\u4E0E\u884C\u52A8\u6E05\u5355",
      "",
      "> \u793A\u4F8B\uFF1A\u6B64\u5904\u586B\u5199\u771F\u5B9E\u6848\u4F8B\u6216\u5B9E\u64CD\u6B65\u9AA4\u3002",
      ""
    ].join("\n");
    await fs5.writeFile(draftPath, draftBody, "utf8");
    createdFiles.push(`drafts/${fileName}`);
    if (item.createBrief) {
      await fs5.mkdir(briefsDir, { recursive: true });
      const briefPath = assertInsideProject(resolved, path5.join("briefs", fileName));
      if (!await exists(briefPath)) {
        const briefBody = [
          `# \u5199\u4F5C\u7B80\u62A5 \xB7 ${heading}`,
          "",
          `- \u672C\u7AE0\u4E00\u53E5\u8BDD\u4E3B\u65E8\uFF1A\u5F85\u8865\u5145`,
          `- \u76EE\u6807\u7BC7\u5E45\uFF1A\u7EA6 ${item.targetChars || 5e3} \u5B57`,
          `- \u5F00\u7BC7\u94A9\u5B50\u8BBE\u60F3\uFF1A\u5F85\u8865\u5145`,
          `- \u6838\u5FC3\u8BBA\u70B9\uFF083\u20135 \u6761\uFF09\uFF1A`,
          `  1. `,
          `  2. `,
          `- \u5F85\u5F15\u7528\u6765\u6E90\u4E0E\u771F\u5B9E\u6848\u4F8B\u7F16\u53F7\uFF1A\u5F85\u5173\u8054 sources.txt / roster.txt`,
          ""
        ].join("\n");
        await fs5.writeFile(briefPath, briefBody, "utf8");
        createdFiles.push(`briefs/${fileName}`);
      }
    }
  }
  return { createdFiles, skippedFiles };
}
async function renameChapterFile(params) {
  const resolved = path5.resolve(params.projectDir);
  const oldBase = sanitizeChapterFileName(params.oldFileName);
  const newBase = sanitizeChapterFileName(params.newFileName);
  if (oldBase === newBase) {
    return { renamed: false, oldFileName: oldBase, newFileName: newBase };
  }
  const oldPath = assertInsideProject(resolved, path5.join("drafts", oldBase));
  const newPath = assertInsideProject(resolved, path5.join("drafts", newBase));
  if (!await exists(oldPath)) {
    throw new Error(`\u627E\u4E0D\u5230\u539F\u7AE0\u8282\u6587\u4EF6: drafts/${oldBase}`);
  }
  if (await exists(newPath)) {
    throw new Error(`\u76EE\u6807\u6587\u4EF6\u540D\u5DF2\u5B58\u5728: drafts/${newBase}`);
  }
  await fs5.rename(oldPath, newPath);
  const oldBrief = path5.join(resolved, "briefs", oldBase);
  const newBrief = path5.join(resolved, "briefs", newBase);
  if (await exists(oldBrief) && !await exists(newBrief)) {
    await fs5.rename(oldBrief, newBrief).catch(() => void 0);
  }
  const meta = await loadBookMeta(resolved);
  if (meta.parts && meta.parts.length > 0) {
    let touched = false;
    const nextParts = meta.parts.map((pt) => ({
      ...pt,
      chapters: pt.chapters.map((ch) => {
        if (ch === oldBase) {
          touched = true;
          return newBase;
        }
        return ch;
      })
    }));
    if (touched) {
      await saveBookMeta(resolved, { parts: nextParts });
    }
  }
  return { renamed: true, oldFileName: oldBase, newFileName: newBase };
}
async function searchProjectText(params) {
  const resolved = path5.resolve(params.projectDir);
  const q = params.query;
  if (!q.trim()) {
    throw new Error("\u8BF7\u8F93\u5165\u641C\u7D22\u5173\u952E\u8BCD");
  }
  const flags = params.caseSensitive ? "" : "i";
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(params.isRegex ? q : escaped, flags);
  if (matcher.test("")) {
    throw new Error("\u641C\u7D22\u8868\u8FBE\u5F0F\u4E0D\u53EF\u5339\u914D\u7A7A\u5B57\u7B26\u4E32");
  }
  const targets = [];
  const wantScope = params.scope || "all";
  if (wantScope === "all" || wantScope === "drafts") {
    const dDir = path5.join(resolved, "drafts");
    if (await isDir(dDir)) {
      const files = (await fs5.readdir(dDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
      for (const f of files) targets.push({ file: `drafts/${f}`, path: path5.join(dDir, f), scope: "drafts" });
    }
  }
  if (wantScope === "all" || wantScope === "briefs") {
    const bDir = path5.join(resolved, "briefs");
    if (await isDir(bDir)) {
      const files = (await fs5.readdir(bDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
      for (const f of files) targets.push({ file: `briefs/${f}`, path: path5.join(bDir, f), scope: "briefs" });
    }
  }
  if (wantScope === "all" || wantScope === "root") {
    const rFiles = (await fs5.readdir(resolved).catch(() => [])).filter((f) => /\.(md|txt)$/i.test(f)).sort((a, b) => a.localeCompare(b, "zh-CN"));
    for (const f of rFiles) targets.push({ file: f, path: path5.join(resolved, f), scope: "root" });
  }
  const matches = [];
  const MAX_RESULTS = 200;
  for (const t of targets) {
    const raw = await fs5.readFile(t.path, "utf8").catch(() => "");
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (matcher.test(lines[i])) {
        matches.push({
          file: t.file,
          path: t.path,
          lineNo: i + 1,
          lineText: lines[i].trim().slice(0, 140),
          scope: t.scope
        });
        if (matches.length >= MAX_RESULTS) break;
      }
    }
    if (matches.length >= MAX_RESULTS) break;
  }
  return {
    totalMatches: matches.length,
    truncated: matches.length >= MAX_RESULTS,
    matches
  };
}
async function updateProjectStatus(params) {
  const resolved = path5.resolve(params.projectDir);
  const statusPath = assertInsideProject(resolved, "STATUS.md");
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  let raw = "";
  if (await exists(statusPath)) {
    raw = await fs5.readFile(statusPath, "utf8");
  } else {
    const meta = await loadBookMeta(resolved);
    raw = `# \u9879\u76EE\u72B6\u6001\uFF1A${meta.title || path5.basename(resolved)}

- \u9879\u76EE\uFF1A${meta.title || path5.basename(resolved)}
`;
  }
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const upsertLine = (label, value) => {
    if (value === void 0) return;
    const clean = value.trim();
    const re = new RegExp(`^[-*]\\s*${label}[\uFF1A:]`);
    const idx = lines.findIndex((l) => re.test(l.trim()));
    const text = `- ${label}\uFF1A${clean || "\u6682\u65E0"}`;
    if (idx >= 0) {
      lines[idx] = text;
    } else {
      lines.push(text);
    }
  };
  upsertLine("\u5F53\u524D\u9636\u6BB5", params.stage);
  upsertLine("\u6700\u540E\u66F4\u65B0", today);
  upsertLine("\u5DF2\u5B8C\u6210\u7AE0\u8282", params.completedChapters);
  upsertLine("\u963B\u585E\u95EE\u9898", params.blockers);
  upsertLine("\u4E0B\u4E00\u6B65", params.nextSteps);
  upsertLine("\u5907\u6CE8", params.notes);
  await fs5.writeFile(statusPath, lines.join(eol), "utf8");
  return { ok: true, updatedAt: today, path: statusPath };
}
var STAGE_TRANSITIONS = {
  "0": {
    toStage: "1",
    stageLabel: "Stage 1 \u4E66\u540D\u547D\u540D",
    nextSteps: "\u751F\u6210 3\u20135 \u4E2A\u5907\u9009\u4E66\u540D\u5E76\u5728\u8C46\u74E3/\u4EAC\u4E1C\u67E5\u91CD\uFF0C\u62CD\u677F\u786E\u5B9A\u6B63\u5F0F\u4E3B\u526F\u6807\u9898"
  },
  "1": {
    toStage: "2",
    stageLabel: "Stage 2 \u76EE\u5F55\u5927\u7EB2",
    nextSteps: "\u8BBE\u8BA1\u5168\u4E66\u7F16/\u7AE0\u7ED3\u6784\u4E0E\u6BCF\u7AE0\u6838\u5FC3\u4E3B\u65E8\uFF0C\u8F93\u51FA outline.md \u4E0E framework.md"
  },
  "2": {
    toStage: "3",
    stageLabel: "Stage 3 \u6837\u7AE0\u8BD5\u5199",
    nextSteps: "\u8BD5\u5199\u7B2C 1 \u7AE0\u4E0E\u53E6\u9009 1 \u7AE0\u6837\u7AE0\uFF0C\u5EFA\u7ACB style-card.md \u4E0E\u5168\u4E66\u8BCD\u8868"
  },
  "3": {
    toStage: "3.5",
    stageLabel: "Stage 3.5 \u7AE0\u8282\u7B80\u62A5",
    nextSteps: "\u4E3A\u5168\u4E66\u5404\u7AE0\u751F\u6210\u4E00\u9875\u65BD\u5DE5\u7B80\u62A5\uFF08\u94A9\u5B50\u3001\u8BBA\u70B9\u3001\u6848\u4F8B\u4E0E\u53BBAI\u52A8\u4F5C\uFF09\u5E76\u51BB\u7ED3"
  },
  "3.5": {
    toStage: "4",
    stageLabel: "Stage 4 \u5168\u7A3F\u5199\u4F5C",
    nextSteps: "\u6309\u51BB\u7ED3\u7B80\u62A5\u5199\u4F5C\u5168\u4E66\u5404\u7AE0\u81F3 drafts/\uFF0C\u540C\u6B65\u767B\u8BB0 sources.txt \u4E0E roster.txt"
  },
  "4": {
    toStage: "5",
    stageLabel: "Stage 5 \u5BA1\u7A3F\u8D28\u68C0",
    nextSteps: "\u8FD0\u884C check.py \u6E05\u96F6 ERROR\uFF0C\u5B8C\u6210\u5F15\u6587\u6838\u5BF9\u4E0E 31 \u70B9\u53BB AI \u5473\u7EC8\u7A3F\u6DA6\u8272"
  },
  "5": {
    toStage: "6",
    stageLabel: "Stage 6 \u6392\u7248\u4EA4\u4ED8",
    nextSteps: "\u786E\u8BA4\u7CBE\u88C5\u5C01\u9762\u4E0E\u7AE0\u8282\u914D\u56FE\uFF0C\u5B8C\u6210 DOCX/EPUB/HTML/\u94DC\u91D1 PDF \u4E94\u4EF6\u5957\u4EA4\u4ED8"
  },
  "6": {
    toStage: "6",
    stageLabel: "Stage 6 \u6392\u7248\u4EA4\u4ED8",
    nextSteps: "\u5DF2\u5904\u4E8E\u6700\u7EC8\u4EA4\u4ED8\u9636\u6BB5\uFF0C\u5B8C\u6210\u5168\u5957\u68C0\u67E5\u4E0E ZIP \u5F52\u6863\u5373\u53EF\u4EA4\u4ED8"
  }
};
async function advanceStageGate(params) {
  const fromStage = params.currentStageId && STAGE_TRANSITIONS[params.currentStageId] ? params.currentStageId : "0";
  const next = STAGE_TRANSITIONS[fromStage];
  const alreadyFinal = fromStage === "6";
  const res = await updateProjectStatus({
    projectDir: params.projectDir,
    stage: next.stageLabel,
    nextSteps: next.nextSteps
  });
  return {
    ok: res.ok,
    fromStage,
    toStage: next.toStage,
    stageLabel: next.stageLabel,
    alreadyFinal,
    updatedAt: res.updatedAt,
    path: res.path
  };
}

// src/server/p8tools.ts
import fs8 from "node:fs/promises";
import path8 from "node:path";

// src/server/p6tools.ts
init_context();
import { spawn as spawn4 } from "node:child_process";
import fs7 from "node:fs/promises";
import os2 from "node:os";
import path7 from "node:path";
import { pathToFileURL } from "node:url";

// src/server/p3tools.ts
init_context();
import { spawn as spawn3 } from "node:child_process";
import crypto from "node:crypto";
import fs6 from "node:fs/promises";
import path6 from "node:path";
init_utils();
var MAX_HTML_PREVIEW_BYTES = 25 * 1024 * 1024;
async function readHtmlPreview(projectDir, targetPath) {
  const safePath = assertInsideProject(projectDir, targetPath);
  if (!/\.(?:html|htm)$/i.test(safePath)) {
    throw new Error("\u4EC5\u652F\u6301\u9884\u89C8 .html / .htm \u7535\u5B50\u4E66\u6587\u4EF6");
  }
  const st = await fs6.stat(safePath);
  if (st.size > MAX_HTML_PREVIEW_BYTES) {
    throw new Error(`HTML \u6587\u4EF6\u8D85\u8FC7 25 MB \u8BD5\u8BFB\u4E0A\u9650\uFF08\u5F53\u524D ${(st.size / 1024 / 1024).toFixed(1)} MB\uFF09`);
  }
  const content = await fs6.readFile(safePath, "utf8");
  return {
    path: safePath,
    fileName: path6.basename(safePath),
    sizeBytes: st.size,
    content
  };
}
function getBackupFilePath(projectDir) {
  const hash = crypto.createHash("sha1").update(path6.resolve(projectDir)).digest("hex").slice(0, 12);
  return path6.join(DATA_DIR, `replace-backup-${hash}.json`);
}
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function compileRuleRegex(rule) {
  const flags = rule.caseSensitive ? "g" : "gi";
  const source = rule.isRegex ? rule.pattern : escapeRegExp(rule.pattern);
  const re = new RegExp(source, flags);
  if (re.test("")) {
    throw new Error(`\u66FF\u6362\u8868\u8FBE\u5F0F\u4E0D\u53EF\u5339\u914D\u7A7A\u5B57\u7B26\u4E32: ${rule.pattern}`);
  }
  re.lastIndex = 0;
  return re;
}
async function previewGlobalReplace(params) {
  const resolved = path6.resolve(params.projectDir);
  const draftsDir = path6.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const rules = [];
  if (params.mode === "terms") {
    const terms = await parseTermsFile(path6.join(resolved, "terms.txt"));
    const rawRules = [];
    for (const t of terms) {
      const aliases = t.aliases.split(/[,，、;；]/).map((a) => a.trim()).filter((a) => a.length > 0 && a !== t.standard);
      for (const alias of aliases) {
        rawRules.push({
          pattern: alias,
          replacement: t.standard,
          isRegex: false,
          caseSensitive: true,
          label: `${alias} \u2192 ${t.standard}`
        });
      }
    }
    rawRules.sort((a, b) => b.pattern.length - a.pattern.length);
    rules.push(...rawRules);
  } else {
    const pat = params.searchPattern || "";
    if (!pat.trim()) {
      throw new Error("\u8BF7\u586B\u5199\u8981\u67E5\u627E\u7684\u5173\u952E\u8BCD\u6216\u6B63\u5219\u8868\u8FBE\u5F0F");
    }
    rules.push({
      pattern: pat,
      replacement: params.replaceText ?? "",
      isRegex: Boolean(params.isRegex),
      caseSensitive: Boolean(params.caseSensitive),
      label: `${pat} \u2192 ${params.replaceText ?? ""}`
    });
  }
  const compiled = rules.map((r) => ({ rule: r, regex: compileRuleRegex(r) }));
  const files = (await fs6.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
  const matches = [];
  const affectedFiles = /* @__PURE__ */ new Set();
  const MAX_MATCHES = 300;
  for (const file of files) {
    const filePath = path6.join(draftsDir, file);
    const content = await fs6.readFile(filePath, "utf8");
    const lines = content.split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      let nextLine = line;
      let hitRuleLabel;
      let hitText = "";
      let hitRepl = "";
      if (params.mode === "terms") {
        let changed = false;
        const labels = [];
        for (const { rule, regex } of compiled) {
          regex.lastIndex = 0;
          if (!regex.test(nextLine)) continue;
          const std = rule.replacement;
          const isSubOfStd = std.includes(rule.pattern);
          regex.lastIndex = 0;
          let lineChangedByThisRule = false;
          nextLine = nextLine.replace(regex, (m, ...args) => {
            const offset = args[args.length - 2];
            if (isSubOfStd) {
              const ctxStart = Math.max(0, offset - std.length);
              const ctxEnd = Math.min(nextLine.length, offset + m.length + std.length);
              const slice = nextLine.slice(ctxStart, ctxEnd);
              if (slice.includes(std)) {
                return m;
              }
            }
            lineChangedByThisRule = true;
            if (!hitText) {
              hitText = m;
              hitRepl = rule.replacement;
            }
            return rule.replacement;
          });
          if (lineChangedByThisRule) {
            changed = true;
            labels.push(rule.label);
          }
        }
        if (changed && nextLine !== line) {
          hitRuleLabel = labels.join("\uFF1B");
        }
      } else {
        const { rule, regex } = compiled[0];
        regex.lastIndex = 0;
        if (regex.test(line)) {
          regex.lastIndex = 0;
          nextLine = line.replace(regex, (m) => {
            if (!hitText) {
              hitText = m;
              hitRepl = rule.replacement;
            }
            return rule.replacement;
          });
          if (nextLine !== line) {
            hitRuleLabel = rule.label;
          }
        }
      }
      if (nextLine !== line) {
        affectedFiles.add(file);
        if (matches.length < MAX_MATCHES) {
          matches.push({
            id: `${file}:${li + 1}`,
            file,
            path: filePath,
            lineNo: li + 1,
            beforeLine: line,
            afterLine: nextLine,
            matchedText: hitText,
            replacement: hitRepl,
            ruleLabel: hitRuleLabel
          });
        }
      }
    }
  }
  const backupPath = getBackupFilePath(resolved);
  return {
    mode: params.mode,
    ruleCount: rules.length,
    rulesSummary: rules.slice(0, 20).map((r) => r.label),
    totalMatches: matches.length,
    truncated: matches.length >= MAX_MATCHES,
    filesAffected: affectedFiles.size,
    hasUndoBackup: await exists(backupPath),
    matches
  };
}
async function applyGlobalReplace(params) {
  const resolved = path6.resolve(params.projectDir);
  if (!Array.isArray(params.edits) || params.edits.length === 0) {
    throw new Error("\u6CA1\u6709\u5F85\u5E94\u7528\u7684\u66FF\u6362\u6761\u76EE");
  }
  const byFile = /* @__PURE__ */ new Map();
  for (const ed of params.edits) {
    const draftsPath = path6.join("drafts", path6.basename(ed.file));
    const safePath = assertInsideProject(resolved, draftsPath);
    if (!byFile.has(safePath)) byFile.set(safePath, []);
    byFile.get(safePath).push(ed);
  }
  await fs6.mkdir(DATA_DIR, { recursive: true });
  const backupFiles = [];
  const nextWrites = [];
  for (const [filePath, fileEdits] of byFile.entries()) {
    const raw = await fs6.readFile(filePath, "utf8");
    const eol = raw.includes("\r\n") ? "\r\n" : "\n";
    const lines = raw.split(/\r?\n/);
    let replacedLines = 0;
    for (const ed of fileEdits) {
      const idx = ed.lineNo - 1;
      if (idx >= 0 && idx < lines.length && lines[idx] === ed.beforeLine && ed.afterLine !== ed.beforeLine) {
        lines[idx] = ed.afterLine;
        replacedLines++;
      }
    }
    if (replacedLines > 0) {
      backupFiles.push({ path: filePath, content: raw });
      nextWrites.push({ path: filePath, content: lines.join(eol), replacedLines });
    }
  }
  if (nextWrites.length === 0) {
    return { updatedFiles: 0, replacedCount: 0, backupCreatedAt: null, message: "\u6587\u4EF6\u5185\u5BB9\u5DF2\u53D8\u5316\u6216\u65E0\u9700\u66F4\u65B0" };
  }
  const backupCreatedAt = (/* @__PURE__ */ new Date()).toISOString();
  await fs6.writeFile(
    getBackupFilePath(resolved),
    JSON.stringify({ projectDir: resolved, createdAt: backupCreatedAt, files: backupFiles }, null, 2),
    "utf8"
  );
  let replacedCount = 0;
  for (const w of nextWrites) {
    await fs6.writeFile(w.path, w.content, "utf8");
    replacedCount += w.replacedLines;
  }
  return {
    updatedFiles: nextWrites.length,
    replacedCount,
    backupCreatedAt,
    files: nextWrites.map((w) => path6.basename(w.path))
  };
}
async function undoGlobalReplace(projectDir) {
  const resolved = path6.resolve(projectDir);
  const backupPath = getBackupFilePath(resolved);
  if (!await exists(backupPath)) {
    throw new Error("\u5F53\u524D\u9879\u76EE\u6CA1\u6709\u53EF\u64A4\u56DE\u7684\u6279\u91CF\u66FF\u6362\u8BB0\u5F55");
  }
  const raw = await fs6.readFile(backupPath, "utf8");
  const parsed = JSON.parse(raw);
  const restored = [];
  for (const f of parsed.files || []) {
    const safePath = assertInsideProject(resolved, f.path);
    await fs6.writeFile(safePath, f.content, "utf8");
    restored.push(path6.basename(safePath));
  }
  await fs6.unlink(backupPath).catch(() => void 0);
  return {
    restoredFiles: restored.length,
    files: restored,
    backupCreatedAt: parsed.createdAt
  };
}
function extractMarkdownSection(raw, headingRegex) {
  const lines = raw.split(/\r?\n/);
  let capturing = false;
  const buf = [];
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      if (capturing) break;
      if (headingRegex.test(line)) {
        capturing = true;
      }
      continue;
    }
    if (capturing) buf.push(line);
  }
  return buf.join("\n").trim();
}
async function readBlurbPackage(projectDir) {
  const resolved = path6.resolve(projectDir);
  const blurbPath = path6.join(resolved, "blurb.md");
  if (!await exists(blurbPath)) {
    return {
      blurb200: "",
      blurb50: "",
      authorBio100: "",
      rawMarkdown: "",
      path: blurbPath,
      exists: false
    };
  }
  const rawMarkdown = await fs6.readFile(blurbPath, "utf8");
  return {
    blurb200: extractMarkdownSection(rawMarkdown, /内容简介.*200|200\s*字版|长简介/),
    blurb50: extractMarkdownSection(rawMarkdown, /内容简介.*50|50\s*字版|一句话|短简介/),
    authorBio100: extractMarkdownSection(rawMarkdown, /作者简介/),
    rawMarkdown,
    path: blurbPath,
    exists: true
  };
}
async function saveBlurbPackage(params) {
  const resolved = path6.resolve(params.projectDir);
  const blurbPath = path6.join(resolved, "blurb.md");
  const b200 = (params.blurb200 || "").trim();
  const b50 = (params.blurb50 || "").trim();
  const bio = (params.authorBio100 || "").trim();
  const rawMarkdown = [
    "# \u56FE\u4E66\u914D\u5957\u7B80\u4ECB\uFF08blurb\uFF09",
    "",
    "## \u5185\u5BB9\u7B80\u4ECB\uFF08200 \u5B57\u7248\uFF09",
    "",
    b200 || "\uFF08\u5F85\u8865\u5145 150\u2013250 \u5B57\u5185\u5BB9\u7B80\u4ECB\uFF09",
    "",
    "## \u5185\u5BB9\u7B80\u4ECB\uFF0850 \u5B57\u7248\uFF09",
    "",
    b50 || "\uFF08\u5F85\u8865\u5145 50 \u5B57\u5185\u6838\u5FC3\u7B80\u4ECB\uFF09",
    "",
    "## \u4F5C\u8005\u7B80\u4ECB\uFF08100 \u5B57\u5185\uFF09",
    "",
    bio || "\uFF08\u5F85\u8865\u5145 100 \u5B57\u5185\u4F5C\u8005\u7B80\u4ECB\uFF09",
    ""
  ].join("\n");
  await fs6.writeFile(blurbPath, rawMarkdown, "utf8");
  return {
    blurb200: b200,
    blurb50: b50,
    authorBio100: bio,
    rawMarkdown,
    path: blurbPath,
    exists: true
  };
}
async function exportProjectArchive(projectDir, filePrefix) {
  const resolved = path6.resolve(projectDir);
  const meta = await loadBookMeta(resolved);
  const rawPrefix = (filePrefix || meta.title || path6.basename(resolved)).replace(/[\\/:*?"<>|]/g, "").trim() || "book";
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10).replace(/-/g, "");
  const archiveName = `${rawPrefix}-archive-${today}.zip`;
  const archivePath = assertInsideProject(resolved, archiveName);
  const pyCode = [
    "import json, os, sys, zipfile",
    "payload = json.loads(sys.stdin.read())",
    'root = payload["root"]',
    'out_zip = payload["out_zip"]',
    'exts = (".docx", ".epub", ".html", ".pdf", ".md", ".txt", ".json")',
    'include_dirs = ("drafts", "briefs", "exports", "references")',
    "added = 0",
    'with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:',
    "    for name in sorted(os.listdir(root)):",
    "        fp = os.path.join(root, name)",
    "        if os.path.isfile(fp) and os.path.abspath(fp) != os.path.abspath(out_zip) and name.lower().endswith(exts):",
    "            zf.write(fp, name)",
    "            added += 1",
    "    for dname in include_dirs:",
    "        dp = os.path.join(root, dname)",
    "        if not os.path.isdir(dp):",
    "            continue",
    "        for cur_root, _, files in os.walk(dp):",
    "            for fn in sorted(files):",
    "                fp = os.path.join(cur_root, fn)",
    "                rel = os.path.relpath(fp, root)",
    "                zf.write(fp, rel)",
    "                added += 1",
    'print(json.dumps({"added": added, "sizeBytes": os.path.getsize(out_zip)}))'
  ].join("\n");
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise((resolve) => {
    const child = spawn3(pyCmd, ["-c", pyCode], {
      cwd: resolved,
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
    child.stdin.write(JSON.stringify({ root: resolved, out_zip: archivePath }));
    child.stdin.end();
  });
  if (res.code !== 0) {
    throw new Error(`\u6253\u5305\u5F52\u6863\u5931\u8D25: ${res.stderr || res.stdout || "\u672A\u77E5\u9519\u8BEF"}`);
  }
  const parsed = JSON.parse(res.stdout.trim());
  return {
    ok: true,
    archivePath,
    fileName: archiveName,
    fileCount: parsed.added,
    sizeBytes: parsed.sizeBytes
  };
}

// src/server/p6tools.ts
init_utils();
async function runInlinePythonJson(pyCode, payload) {
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise((resolve) => {
    const child = spawn4(pyCmd, ["-c", pyCode], {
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
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
  if (res.code !== 0 || !res.stdout.trim()) {
    throw new Error(res.stderr || res.stdout || "Python \u5DE5\u5177\u6267\u884C\u5931\u8D25");
  }
  return JSON.parse(res.stdout.trim());
}
async function uploadVisualImage(params) {
  const resolved = path7.resolve(params.projectDir);
  const figsDir = path7.join(resolved, "drafts", "figs");
  await fs7.mkdir(figsDir, { recursive: true });
  const b64Match = params.imageBase64.match(/^data:([^;]+);base64,(.+)$/s);
  const b64Body = b64Match ? b64Match[2] : params.imageBase64;
  const buf = Buffer.from(b64Body, "base64");
  if (buf.length === 0) {
    throw new Error("\u56FE\u7247\u6570\u636E\u4E3A\u7A7A");
  }
  const rawExt = (path7.extname(params.fileName || "") || ".png").toLowerCase();
  const allowed = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
  const srcExt = allowed.has(rawExt) ? rawExt : ".png";
  const baseStem = path7.basename(params.fileName || "image", path7.extname(params.fileName || "")).replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "asset";
  const prefix = params.kind === "cover" && !/^cover[-_]/i.test(baseStem) && !baseStem.startsWith("\u5C01\u9762") ? "cover_" : "";
  const targetExt = srcExt === ".webp" || srcExt === ".gif" ? ".png" : srcExt;
  let destName = `${prefix}${baseStem}${targetExt}`;
  let destPath = assertInsideProject(resolved, path7.join("drafts", "figs", destName));
  if (await exists(destPath)) {
    destName = `${prefix}${baseStem}_${Date.now().toString().slice(-5)}${targetExt}`;
    destPath = assertInsideProject(resolved, path7.join("drafts", "figs", destName));
  }
  if (srcExt === ".webp" || srcExt === ".gif") {
    await convertImageBufferToPng(buf, srcExt, destPath);
  } else {
    await fs7.writeFile(destPath, buf);
  }
  if (params.kind === "cover") {
    await syncBookSourceFrontMatter(resolved, path7.join(resolved, "book_source.md"), {
      cover: destPath
    });
  }
  const st = await fs7.stat(destPath);
  return {
    ok: true,
    fileName: destName,
    path: destPath,
    relToDrafts: `figs/${destName}`,
    sizeBytes: st.size
  };
}
async function optimizeProjectImages(params) {
  const resolved = path7.resolve(params.projectDir);
  const maxDim = Math.max(800, Math.min(3e3, Math.round(params.maxWidth || 1600)));
  const candidates = [];
  const figsDir = path7.join(resolved, "drafts", "figs");
  if (await isDir(figsDir)) {
    const entries = await fs7.readdir(figsDir);
    for (const f of entries) {
      if (/\.(png|jpe?g)$/i.test(f)) candidates.push(path7.join(figsDir, f));
    }
  }
  const rootEntries = await fs7.readdir(resolved).catch(() => []);
  for (const f of rootEntries) {
    if (/^(?:cover|封面).*\.(png|jpe?g)$/i.test(f)) {
      candidates.push(path7.join(resolved, f));
    }
  }
  if (candidates.length === 0) {
    return { optimizedCount: 0, totalBefore: 0, totalAfter: 0, savedBytes: 0, details: [] };
  }
  const pyCode = [
    "import io, json, os, sys",
    "from PIL import Image, ImageOps",
    "payload = json.loads(sys.stdin.read())",
    'max_dim = int(payload["max_dim"])',
    "details = []",
    "tot_before = 0",
    "tot_after = 0",
    'for p in payload["paths"]:',
    "    try:",
    "        before = os.path.getsize(p)",
    "        tot_before += before",
    "        ext = os.path.splitext(p)[1].lower()",
    "        with Image.open(p) as im0:",
    "            im = ImageOps.exif_transpose(im0)",
    "            w, h = im.size",
    '            limit = max_dim + 400 if "cover" in os.path.basename(p).lower() else max_dim',
    "            resized = False",
    "            if max(w, h) > limit:",
    "                scale = limit / float(max(w, h))",
    "                im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)",
    "                resized = True",
    "            buf = io.BytesIO()",
    '            if ext in (".jpg", ".jpeg"):',
    '                if im.mode != "RGB": im = im.convert("RGB")',
    '                im.save(buf, format="JPEG", quality=85, optimize=True)',
    "            else:",
    '                im.save(buf, format="PNG", optimize=True)',
    "            raw_bytes = buf.getvalue()",
    "            if len(raw_bytes) < before or resized:",
    "                if len(raw_bytes) <= before:",
    '                    with open(p, "wb") as fh: fh.write(raw_bytes)',
    "                    after = len(raw_bytes)",
    "                else:",
    "                    after = before",
    "            else:",
    "                after = before",
    "            tot_after += after",
    "            if after < before:",
    '                details.append({"name": os.path.basename(p), "before": before, "after": after, "saved": before - after})',
    "    except Exception:",
    "        pass",
    'print(json.dumps({"optimizedCount": len(details), "totalBefore": tot_before, "totalAfter": tot_after, "savedBytes": max(0, tot_before - tot_after), "details": details}, ensure_ascii=False))'
  ].join("\n");
  return runInlinePythonJson(pyCode, { paths: candidates, max_dim: maxDim });
}
async function cleanUnusedImages(params) {
  const resolved = path7.resolve(params.projectDir);
  const figsDir = path7.resolve(resolved, "drafts", "figs");
  const meta = await loadBookMeta(resolved);
  const protectedAbs = /* @__PURE__ */ new Set();
  if (meta.flyleafImage) {
    protectedAbs.add(path7.resolve(resolved, meta.flyleafImage).toLowerCase());
  }
  const bsPath = path7.join(resolved, "book_source.md");
  if (await exists(bsPath)) {
    const bsFm = parseBookSourceFrontMatter(await fs7.readFile(bsPath, "utf8").catch(() => ""));
    if (bsFm.cover) {
      protectedAbs.add(path7.resolve(resolved, bsFm.cover).toLowerCase());
      protectedAbs.add(path7.resolve(resolved, "drafts", bsFm.cover).toLowerCase());
    }
    if (bsFm.flyleaf_image) {
      protectedAbs.add(path7.resolve(resolved, bsFm.flyleaf_image).toLowerCase());
      protectedAbs.add(path7.resolve(resolved, "drafts", bsFm.flyleaf_image).toLowerCase());
    }
  }
  const draftsDir = path7.join(resolved, "drafts");
  const refNames = /* @__PURE__ */ new Set();
  if (await isDir(draftsDir)) {
    const dFiles = (await fs7.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f));
    for (const f of dFiles) {
      const txt = await fs7.readFile(path7.join(draftsDir, f), "utf8").catch(() => "");
      const matches = txt.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g);
      for (const m of matches) {
        refNames.add(path7.basename(m[1].trim()).toLowerCase());
      }
    }
  }
  const deleted = [];
  let freedBytes = 0;
  for (const fp of params.filePaths) {
    const safe = assertInsideProject(resolved, fp);
    if (!safe.toLowerCase().startsWith(figsDir.toLowerCase() + path7.sep)) {
      continue;
    }
    const base = path7.basename(safe).toLowerCase();
    if (protectedAbs.has(safe.toLowerCase()) || refNames.has(base)) {
      continue;
    }
    if (await exists(safe)) {
      const st = await fs7.stat(safe);
      await fs7.unlink(safe);
      deleted.push(path7.basename(safe));
      freedBytes += st.size;
    }
  }
  return { deletedCount: deleted.length, deleted, freedBytes };
}
async function batchImportWordlist(params) {
  const resolved = path7.resolve(params.projectDir);
  const fileMap = {
    sources: "sources.txt",
    roster: "roster.txt",
    terms: "terms.txt",
    banned: "banned.txt",
    required: "required.txt",
    ai_flavor: "ai_flavor.txt",
    jargon: "jargon.txt"
  };
  const targetPath = assertInsideProject(resolved, fileMap[params.kind]);
  const existingRaw = await exists(targetPath) ? await fs7.readFile(targetPath, "utf8") : "";
  const existingLines = existingRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const existingSet = new Set(existingLines.filter((l) => !l.startsWith("#")));
  const inputLines = params.rawText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  const regexToVerify = [];
  const candidateRows = [];
  const errors = [];
  let skippedDuplicates = 0;
  for (let i = 0; i < inputLines.length; i++) {
    const line = inputLines[i];
    if (params.kind === "sources") {
      const parts = line.split("|").map((s) => s.trim());
      if (parts.length < 2 || !parts[0]) {
        errors.push(`\u7B2C ${i + 1} \u884C\u683C\u5F0F\u4E0D\u5B8C\u6574\uFF08\u9700 "\u7F16\u53F7 | \u4E8B\u5B9E\u9648\u8FF0 | \u6765\u6E90 | \u72B6\u6001"\uFF09`);
        continue;
      }
      const norm = `${parts[0]} | ${parts[1]} | ${parts[2] || ""} | ${parts[3] || "\u5F85\u6838\u5B9E"}`;
      if (existingSet.has(norm)) {
        skippedDuplicates++;
        continue;
      }
      existingSet.add(norm);
      candidateRows.push(norm);
    } else if (params.kind === "roster") {
      const parts = line.split("|").map((s) => s.trim());
      if (!parts[0]) continue;
      const status = parts[2] || "\u516C\u5F00\u6848\u4F8B";
      if (/虚构|虚拟/.test(status)) {
        errors.push(`\u7B2C ${i + 1} \u884C\u542B\u8FDD\u7981\u72B6\u6001\u300C${status}\u300D\u5DF2\u88AB\u62E6\u622A`);
        continue;
      }
      const norm = `${parts[0]} | ${parts[1] || "\u7B2C1\u7AE0"} | ${status} | ${parts.slice(3).join(" | ")}`;
      if (existingSet.has(norm)) {
        skippedDuplicates++;
        continue;
      }
      existingSet.add(norm);
      candidateRows.push(norm);
    } else if (params.kind === "terms") {
      const eq = line.indexOf("=");
      const norm = eq >= 0 ? `${line.slice(0, eq).trim()}=${line.slice(eq + 1).split(/[,，]/).map((s) => s.trim()).filter(Boolean).join(",")}` : line;
      if (existingSet.has(norm)) {
        skippedDuplicates++;
        continue;
      }
      existingSet.add(norm);
      candidateRows.push(norm);
    } else if (params.kind === "banned" || params.kind === "ai_flavor" || params.kind === "jargon") {
      if (line.startsWith("re:")) regexToVerify.push(line.slice(3).trim());
      if (existingSet.has(line)) {
        skippedDuplicates++;
        continue;
      }
      existingSet.add(line);
      candidateRows.push(line);
    } else if (params.kind === "required") {
      if (!line.includes("|")) {
        errors.push(`\u7B2C ${i + 1} \u884C\u7F3A\u5C11 "|" \u5206\u9694\u7B26\uFF08\u9700 "\u89E6\u53D1\u8BCD | \u5FC5\u5907\u98791,\u5FC5\u5907\u98792"\uFF09`);
        continue;
      }
      const [trig, ...rest] = line.split("|");
      const trigClean = trig.trim();
      if (trigClean.startsWith("re:")) regexToVerify.push(trigClean.slice(3).trim());
      const norm = `${trigClean} | ${rest.join("|").trim()}`;
      if (existingSet.has(norm)) {
        skippedDuplicates++;
        continue;
      }
      existingSet.add(norm);
      candidateRows.push(norm);
    }
  }
  if (regexToVerify.length > 0) {
    const checkRes = await runInlinePythonJson(
      'import json, re, sys\np = json.loads(sys.stdin.read())\nbad = []\nfor rx in p["patterns"]:\n    try:\n        re.compile(rx)\n    except re.error as e:\n        bad.append(f"{rx}: {e}")\nprint(json.dumps({"bad": bad}, ensure_ascii=False))',
      { patterns: regexToVerify }
    );
    if (checkRes.bad.length > 0) {
      throw new Error(`\u68C0\u6D4B\u5230\u65E0\u6548 Python \u6B63\u5219\u8868\u8FBE\u5F0F\uFF1A${checkRes.bad.join("\uFF1B")}`);
    }
  }
  if (candidateRows.length > 0) {
    const prefix = existingRaw && !existingRaw.endsWith("\n") ? "\n" : "";
    await fs7.writeFile(targetPath, existingRaw + prefix + candidateRows.join("\n") + "\n", "utf8");
  }
  return {
    addedCount: candidateRows.length,
    skippedDuplicates,
    errors
  };
}
async function cloneProjectConfig(params) {
  const targetDir = path7.resolve(params.targetProjectDir);
  const sourceDir = path7.resolve(params.sourceProjectDir);
  if (!await isDir(targetDir)) throw new Error(`\u76EE\u6807\u9879\u76EE\u4E0D\u5B58\u5728: ${targetDir}`);
  if (!await isDir(sourceDir)) throw new Error(`\u6E90\u9879\u76EE\u4E0D\u5B58\u5728: ${sourceDir}`);
  if (targetDir === sourceDir) throw new Error("\u6E90\u9879\u76EE\u4E0E\u76EE\u6807\u9879\u76EE\u4E0D\u53EF\u4E3A\u540C\u4E00\u76EE\u5F55");
  const copiedFiles = [];
  for (const k of params.includeWordlists) {
    const fname = `${k}.txt`;
    const srcPath = path7.join(sourceDir, fname);
    if (!await exists(srcPath)) continue;
    const srcLines = (await fs7.readFile(srcPath, "utf8")).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    if (srcLines.length === 0) continue;
    const dstPath = assertInsideProject(targetDir, fname);
    const dstRaw = await exists(dstPath) ? await fs7.readFile(dstPath, "utf8") : "";
    const dstSet = new Set(dstRaw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")));
    const toAdd = srcLines.filter((l) => !dstSet.has(l));
    if (toAdd.length > 0) {
      const sep = dstRaw && !dstRaw.endsWith("\n") ? "\n" : "";
      await fs7.writeFile(dstPath, dstRaw + sep + toAdd.join("\n") + "\n", "utf8");
      copiedFiles.push(`${fname} (+${toAdd.length} \u6761)`);
    }
  }
  let syncedMeta = false;
  if (params.includeMeta) {
    const srcMeta = await loadBookMeta(sourceDir);
    await saveBookMeta(targetDir, {
      visualTheme: srcMeta.visualTheme,
      targetTotalChars: srcMeta.targetTotalChars,
      minChapterChars: srcMeta.minChapterChars,
      maxChapterChars: srcMeta.maxChapterChars
    });
    syncedMeta = true;
  }
  return { copiedFiles, syncedMeta };
}
async function generatePromoKit(projectDir) {
  const resolved = path7.resolve(projectDir);
  const meta = await loadBookMeta(resolved);
  const blurb = await readBlurbPackage(resolved);
  const title = meta.title || path7.basename(resolved);
  const subtitle = meta.subtitle || "";
  const author = meta.author || "\u4F5C\u8005\u7F72\u540D";
  const draftsDir = path7.join(resolved, "drafts");
  const chapterTitles = [];
  if (await isDir(draftsDir)) {
    const files = (await fs7.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
    for (const f of files) {
      const raw = await fs7.readFile(path7.join(draftsDir, f), "utf8").catch(() => "");
      chapterTitles.push(extractFirstHeading(raw, f.replace(/\.(md|txt)$/i, "")));
    }
  }
  const promoDir = path7.join(resolved, "exports", "promo");
  await fs7.mkdir(promoDir, { recursive: true });
  const outPath = assertInsideProject(resolved, path7.join("exports", "promo", "promo-kit.md"));
  const content = [
    `# \u300A${title}\u300B\u65B0\u4E66\u5BA3\u53D1\u7269\u6599\u5957\u4EF6`,
    "",
    `> \u751F\u6210\u65F6\u95F4\uFF1A${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)} \xB7 \u4F5C\u8005\uFF1A${author}`,
    "",
    "## 1. \u6838\u5FC3\u5356\u70B9\u4E0E\u4E66\u810A/\u8170\u5C01\u69FD\u4F4D",
    "",
    `- **\u4E3B\u4E66\u540D**\uFF1A\u300A${title}\u300B`,
    `- **\u526F\u6807\u9898**\uFF1A${subtitle || "\uFF08\u5F85\u8865\u5145\u4E00\u53E5\u884C\u52A8\u5F0F\u526F\u6807\u9898\uFF09"}`,
    `- **\u4E00\u53E5\u8BDD\u5356\u70B9\uFF0850\u5B57\u7248\uFF09**\uFF1A${blurb.blurb50 || "\uFF08\u5EFA\u8BAE\u5148\u5728 Stage 6\u300C\u914D\u5957\u7B80\u4ECB\u300D\u586B\u5199 50 \u5B57\u7248\u4E00\u53E5\u8BDD\u5356\u70B9\uFF09"}`,
    `- **\u8170\u5C01 3 \u6761\u6838\u5FC3\u63A8\u8350\u70B9**\uFF1A`,
    `  1. \u89E3\u51B3\u6838\u5FC3\u75DB\u70B9\uFF1A\u2026\u2026`,
    `  2. \u5168\u4E66\u786C\u6838\u65B9\u6CD5\u6846\u67B6\uFF1A\u2026\u2026`,
    `  3. \u53EF\u76F4\u63A5\u843D\u5730\u7684\u884C\u52A8\u5DE5\u5177\u6E05\u5355\uFF1A\u2026\u2026`,
    "",
    "## 2. \u7535\u5546\u5E73\u53F0\uFF08\u4EAC\u4E1C/\u5F53\u5F53/\u8C46\u74E3\uFF09\u8BE6\u60C5\u9875\u5185\u5BB9\u7B80\u4ECB\uFF08200\u5B57\u7248\uFF09",
    "",
    blurb.blurb200 || "\uFF08\u5F85\u8865\u5145 200 \u5B57\u7248\u5185\u5BB9\u7B80\u4ECB\uFF09",
    "",
    "### \u4F5C\u8005\u7B80\u4ECB\uFF08100\u5B57\u5185\uFF09",
    "",
    blurb.authorBio100 || `${author}\uFF0C\u4E13\u6CE8\u4E8E\u76F8\u5173\u9886\u57DF\u6DF1\u5EA6\u7814\u7A76\u4E0E\u5B9E\u64CD\u65B9\u6CD5\u62C6\u89E3\u3002`,
    "",
    "## 3. \u5168\u4E66\u6838\u5FC3\u7AE0\u8282\u76EE\u5F55\u4EAE\u70B9\uFF08\u7528\u4E8E\u63A8\u6587\u4E0E\u8BE6\u60C5\u9875\u76EE\u5F55\u5C55\u793A\uFF09",
    "",
    ...chapterTitles.length > 0 ? chapterTitles.map((t, i) => `- ${i + 1}. ${t}`) : ["- \uFF08\u6682\u65E0\u8349\u7A3F\u7AE0\u8282\uFF09"],
    "",
    "## 4. \u670B\u53CB\u5708 / \u793E\u7FA4\u9996\u53D1\u5B98\u5BA3\u6587\u6848\u6A21\u677F",
    "",
    `\u5386\u65F6\u6253\u78E8\u7684\u65B0\u4E66\u300A${title}\u300B${subtitle ? `\uFF08${subtitle}\uFF09` : ""}\u7EC8\u4E8E\u53EF\u4EE5\u548C\u5927\u5BB6\u89C1\u9762\u4E86\uFF01`,
    blurb.blurb50 ? blurb.blurb50 : "\u8FD9\u672C\u4E66\u4E0D\u8BB2\u7A7A\u6D1E\u5927\u9053\u7406\uFF0C\u5168\u90E8\u56F4\u7ED5\u53EF\u843D\u5730\u7684\u771F\u5B9E\u65B9\u6CD5\u4E0E\u7ED3\u6784\u62C6\u89E3\u5199\u6210\u3002",
    "\u5982\u679C\u4F60\u6700\u8FD1\u6B63\u88AB\u76F8\u5173\u95EE\u9898\u56F0\u6270\uFF0C\u6B22\u8FCE\u7FFB\u5F00\u76EE\u5F55\u7B2C\u4E00\u7AE0\u8BD5\u8BD5\u770B\u3002\u8BC4\u8BBA\u533A\u804A\u804A\u4F60\u6700\u671F\u5F85\u54EA\u4E00\u7AE0\uFF01",
    "",
    "## 5. 60 \u79D2\u77ED\u89C6\u9891 / \u64AD\u5BA2\u65B0\u4E66\u9886\u8BFB\u5F00\u573A\u767D",
    "",
    `\u5927\u5BB6\u597D\uFF0C\u6211\u662F\u300A${title}\u300B\u7684\u4F5C\u8005${author}\u3002\u4F60\u6709\u6CA1\u6709\u8FC7\u8FD9\u79CD\u4F53\u9A8C\u2026\u2026\uFF08\u6B64\u5904\u63A5\u7B2C1\u7AE0\u5F00\u7BC7\u75DB\u70B9\u573A\u666F\uFF09\u3002\u5728\u8FD9\u672C\u4E66\u91CC\uFF0C\u6211\u7528 ${chapterTitles.length || "N"} \u4E2A\u6838\u5FC3\u6A21\u5757\uFF0C\u5E2E\u4F60\u628A\u95EE\u9898\u5F7B\u5E95\u62C6\u900F\u3002`,
    ""
  ].join("\n");
  await fs7.writeFile(outPath, content, "utf8");
  const st = await fs7.stat(outPath);
  return {
    ok: true,
    path: outPath,
    fileName: "exports/promo/promo-kit.md",
    sizeBytes: st.size
  };
}
async function renderQuoteCard(params) {
  const resolved = path7.resolve(params.projectDir);
  const text = params.quoteText.trim();
  if (!text) throw new Error("\u8BF7\u8F93\u5165\u8981\u5236\u4F5C\u5206\u4EAB\u5361\u7247\u7684\u91D1\u53E5\u6587\u672C");
  const meta = await loadBookMeta(resolved);
  const theme = params.visualTheme || meta.visualTheme || "copper";
  const title = meta.title || path7.basename(resolved);
  const author = (params.authorNote || meta.author || "").trim();
  const qrPath = params.includeFlyleafQr && meta.flyleafImage ? path7.isAbsolute(meta.flyleafImage) ? meta.flyleafImage : path7.join(resolved, meta.flyleafImage) : "";
  const promoDir = path7.join(resolved, "exports", "promo");
  await fs7.mkdir(promoDir, { recursive: true });
  const fileName = `quote-card-${theme}-${Date.now().toString().slice(-6)}.png`;
  const outPath = assertInsideProject(resolved, path7.join("exports", "promo", fileName));
  const pdfAssetsDir = path7.resolve(PLUGIN_ROOT, "..", "book-pdf-style", "skills", "local-book-pdf-style", "assets", "fonts");
  const pyCode = [
    "import base64, io, json, os, sys",
    "from PIL import Image, ImageDraw, ImageFont",
    "payload = json.loads(sys.stdin.read())",
    "THEMES = {",
    '  "copper": {"bg": (250, 246, 240), "card": (255, 253, 249), "ink": (35, 35, 35), "accent": (167, 118, 56), "line": (198, 166, 125)},',
    '  "business": {"bg": (238, 242, 246), "card": (255, 255, 255), "ink": (28, 39, 51), "accent": (47, 93, 138), "line": (111, 147, 184)},',
    '  "warm": {"bg": (246, 239, 227), "card": (255, 252, 246), "ink": (44, 34, 26), "accent": (164, 113, 58), "line": (207, 165, 116)},',
    '  "magazine": {"bg": (247, 241, 236), "card": (255, 253, 250), "ink": (37, 31, 27), "accent": (176, 58, 46), "line": (138, 90, 43)},',
    "}",
    'th = THEMES.get(payload["theme"], THEMES["copper"])',
    'font_dir = payload["font_dir"]',
    "def pick_font(names, size):",
    "    for n in names:",
    "        p = os.path.join(font_dir, n) if not os.path.isabs(n) else n",
    "        if os.path.exists(p):",
    "            try: return ImageFont.truetype(p, size)",
    "            except Exception: pass",
    '    for sysf in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simsun.ttc", "C:/Windows/Fonts/simhei.ttf"):',
    "        if os.path.exists(sysf):",
    "            try: return ImageFont.truetype(sysf, size)",
    "            except Exception: pass",
    "    return ImageFont.load_default()",
    'f_quote = pick_font(["NotoSerifSC-Bold.ttf", "NotoSerifSC-Regular.ttf"], 48)',
    'f_meta = pick_font(["NotoSansSC-Regular.ttf"], 28)',
    'f_small = pick_font(["NotoSansSC-Regular.ttf"], 24)',
    "W, H = 1080, 1440",
    'img = Image.new("RGB", (W, H), th["bg"])',
    "draw = ImageDraw.Draw(img)",
    'draw.rounded_rectangle([72, 72, W-72, H-72], radius=36, fill=th["card"], outline=th["line"], width=3)',
    'draw.line([150, 210, W-150, 210], fill=th["line"], width=2)',
    "cx, cy = W//2, 210",
    'draw.polygon([(cx, cy-11), (cx+11, cy), (cx, cy+11), (cx-11, cy)], fill=th["card"], outline=th["accent"], width=3)',
    `draw.text((150, 142), f"\u300A{payload['title']}\u300B \xB7 \u4E66\u6458\u91D1\u53E5", font=f_small, fill=th["accent"])`,
    'quote_txt = payload["quote"]',
    'NO_LINE_START = set("\u3002\uFF0C\u3001\uFF1B\uFF1A\uFF01\uFF1F\uFF09\u300B\u300D\u300F\u201D\u2019.,;:!?)")',
    "lines = []",
    "for para in quote_txt.splitlines():",
    '    cur = ""',
    "    for ch in para:",
    "        cand = cur + ch",
    "        limit = (W - 270) if ch in NO_LINE_START else (W - 310)",
    "        if cur and draw.textlength(cand, font=f_quote) > limit and ch not in NO_LINE_START:",
    "            lines.append(cur)",
    "            cur = ch",
    "        elif cur and draw.textlength(cand, font=f_quote) > (W - 260):",
    "            lines.append(cur)",
    "            cur = ch",
    "        else:",
    "            cur = cand",
    "    if cur: lines.append(cur)",
    '    if not para: lines.append("")',
    "y = 310",
    "for ln in lines[:12]:",
    '    draw.text((150, y), ln, font=f_quote, fill=th["ink"])',
    "    y += 76",
    'draw.line([150, H-300, W-150, H-300], fill=th["line"], width=2)',
    `foot = f"\u2014 {payload['author']}" if payload["author"] else f"\u2014 \u300A{payload['title']}\u300B"`,
    'draw.text((150, H-250), foot, font=f_meta, fill=th["ink"])',
    'draw.text((150, H-198), "\u975E\u865A\u6784\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A \xB7 \u51FA\u7248\u7F8E\u5B66\u5361\u7247", font=f_small, fill=th["accent"])',
    'qr_p = payload.get("qr_path", "")',
    "if qr_p and os.path.exists(qr_p):",
    "    try:",
    "        with Image.open(qr_p) as qim:",
    '            qim = qim.convert("RGB").resize((150, 150))',
    "            img.paste(qim, (W - 150 - 150, H - 270))",
    "    except Exception:",
    "        pass",
    'img.save(payload["out_path"], "PNG", optimize=True)',
    "prev = img.copy(); prev.thumbnail((420, 560))",
    'buf = io.BytesIO(); prev.save(buf, format="PNG")',
    'print(json.dumps({"outPath": payload["out_path"], "dataUrl": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")}))'
  ].join("\n");
  const res = await runInlinePythonJson(pyCode, {
    theme,
    font_dir: pdfAssetsDir,
    title,
    quote: text,
    author,
    qr_path: qrPath,
    out_path: outPath
  });
  const st = await fs7.stat(outPath);
  return {
    ok: true,
    fileName: `exports/promo/${fileName}`,
    path: res.outPath,
    sizeBytes: st.size,
    dataUrl: res.dataUrl
  };
}
async function renderSvgFigure(params) {
  const resolved = path7.resolve(params.projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const figsDir = path7.join(resolved, "drafts", "figs");
  await fs7.mkdir(figsDir, { recursive: true });
  let rawSvg = (params.svgCode || "").trim();
  let sourceSvgFile = "";
  if (!rawSvg && params.svgPath) {
    const safeSrc = assertInsideProject(resolved, params.svgPath);
    if (!await exists(safeSrc)) {
      throw new Error(`\u627E\u4E0D\u5230\u6E90 SVG \u6587\u4EF6: ${safeSrc}`);
    }
    rawSvg = (await fs7.readFile(safeSrc, "utf8")).trim();
    sourceSvgFile = safeSrc;
  }
  if (!rawSvg || !/<svg[\s>]/i.test(rawSvg)) {
    throw new Error("\u8BF7\u63D0\u4F9B\u6709\u6548\u7684 SVG \u6E90\u7801\u6216 SVG \u6587\u4EF6\u8DEF\u5F84\uFF08\u9700\u5305\u542B <svg> \u6839\u5143\u7D20\uFF09");
  }
  const rawStem = path7.basename(params.outputName.trim() || "figure", path7.extname(params.outputName.trim() || "figure")).replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "figure";
  const pngOut = assertInsideProject(resolved, path7.join("drafts", "figs", `${rawStem}.png`));
  const svgOut = sourceSvgFile || assertInsideProject(resolved, path7.join("drafts", "figs", `${rawStem}.svg`));
  await fs7.writeFile(svgOut, rawSvg, "utf8");
  const targetW = Math.max(600, Math.min(3200, Math.round(params.width ?? 1600)));
  const targetH = Math.max(400, Math.min(2400, Math.round(params.height ?? 1200)));
  const dpr = Math.max(1, Math.min(3, Math.round(params.dpr ?? 2)));
  const vpW = Math.max(300, Math.round(targetW / dpr));
  const vpH = Math.max(200, Math.round(targetH / dpr));
  const bg = params.forceWhiteBg === false ? "transparent" : "#FFFFFF";
  const browserExe = await findHeadlessBrowserExecutable();
  if (!browserExe) {
    throw new Error(
      `SVG \u5DF2\u4FDD\u5B58\u81F3 ${path7.relative(resolved, svgOut)}\uFF0C\u4F46\u672C\u673A\u672A\u627E\u5230 Chrome / Edge \u6D4F\u89C8\u5668\uFF0C\u65E0\u6CD5\u6267\u884C Retina 2x \u622A\u56FE\u5BFC\u51FA PNG\u3002`
    );
  }
  const tmpDir = await fs7.mkdtemp(path7.join(os2.tmpdir(), "bsb-svg-"));
  const htmlPath = path7.join(tmpDir, "render.html");
  const htmlDoc = [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    '<head><meta charset="UTF-8"><style>',
    `html,body{margin:0;padding:0;width:100vw;height:100vh;background:${bg};display:flex;align-items:center;justify-content:center;overflow:hidden}`,
    `svg{width:100%;height:100%;max-width:100%;max-height:100%;display:block;background:${bg}}`,
    "</style></head>",
    `<body>${rawSvg}</body>`,
    "</html>"
  ].join("");
  await fs7.writeFile(htmlPath, htmlDoc, "utf8");
  try {
    const fileUrl = pathToFileURL(htmlPath).href;
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      `--force-device-scale-factor=${dpr}`,
      `--window-size=${vpW},${vpH}`,
      `--screenshot=${pngOut}`,
      fileUrl
    ];
    const runRes = await new Promise((resolve) => {
      const child = spawn4(browserExe, args, { windowsHide: true });
      let stderr = "";
      child.stderr.on("data", (c) => {
        stderr += c.toString("utf8");
      });
      child.on("error", (err) => resolve({ code: 1, stderr: String(err) }));
      child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
    });
    if (runRes.code !== 0 || !await exists(pngOut)) {
      throw new Error(`\u65E0\u5934\u6D4F\u89C8\u5668\u5BFC\u51FA PNG \u5931\u8D25: ${runRes.stderr.slice(0, 300)}`);
    }
  } finally {
    await fs7.rm(tmpDir, { recursive: true, force: true }).catch(() => void 0);
  }
  const st = await fs7.stat(pngOut);
  const thumbs = await generateThumbnailsBatch([pngOut], 720);
  const th = thumbs[pngOut];
  return {
    ok: true,
    pngPath: pngOut,
    svgPath: svgOut,
    relToDrafts: `figs/${rawStem}.png`,
    relSvgToDrafts: `figs/${rawStem}.svg`,
    width: th?.width ?? targetW,
    height: th?.height ?? targetH,
    dpr,
    sizeBytes: st.size,
    dataUrl: th?.dataUrl || null
  };
}
async function composeFiguresOverview(params) {
  const resolved = path7.resolve(params.projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const figsDir = path7.join(resolved, "drafts", "figs");
  let targetFiles = [];
  if (params.filePaths && params.filePaths.length > 0) {
    for (const fp of params.filePaths) {
      const safe = assertInsideProject(resolved, fp);
      if (/\.(png|jpe?g|webp)$/i.test(safe) && await exists(safe)) {
        targetFiles.push(safe);
      }
    }
  } else if (await isDir(figsDir)) {
    const entries = (await fs7.readdir(figsDir)).sort(compareChapterNames);
    for (const f of entries) {
      if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
      if (/^(?:cover|flyleaf|overview|封面|扉页|总览)/i.test(f)) continue;
      targetFiles.push(path7.join(figsDir, f));
    }
  }
  if (targetFiles.length === 0) {
    throw new Error("drafts/figs/ \u4E0B\u5C1A\u672A\u627E\u5230\u53EF\u7528\u4E8E\u62FC\u56FE\u7684\u7AE0\u8282 PNG/JPG \u63D2\u56FE");
  }
  const outAbs = assertInsideProject(resolved, params.outputPath?.trim() || "overview_figs.png");
  const cols = Math.max(1, Math.min(4, Math.round(params.cols ?? (targetFiles.length <= 2 ? targetFiles.length : 3))));
  const meta = await loadBookMeta(resolved);
  const bookTitle = meta.title ? `\u300A${meta.title}\u300B` : path7.basename(resolved);
  const pyCode = [
    "import base64, io, json, math, os, sys",
    "from PIL import Image, ImageDraw, ImageFont",
    "payload = json.loads(sys.stdin.read())",
    'paths = payload["paths"]',
    'cols = max(1, int(payload["cols"]))',
    "rows = math.ceil(len(paths) / cols)",
    "cell_w, cell_h, gap, pad = 640, 520, 28, 36",
    "header_h = 84",
    "W = pad * 2 + cols * cell_w + (cols - 1) * gap",
    "H = pad * 2 + header_h + rows * cell_h + (rows - 1) * gap",
    'canvas = Image.new("RGB", (W, H), "#FAF7F2")',
    "draw = ImageDraw.Draw(canvas)",
    "def pick_font(size):",
    '    for p in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"):',
    "        if os.path.exists(p):",
    "            try: return ImageFont.truetype(p, size)",
    "            except Exception: pass",
    "    return ImageFont.load_default()",
    "f_title = pick_font(28)",
    "f_cap = pick_font(18)",
    "f_sub = pick_font(15)",
    `draw.text((pad, pad + 6), f"{payload['title']} \u5168\u4E66\u7AE0\u8282\u63D2\u56FE\u603B\u89C8\uFF08\u5171 {len(paths)} \u5F20\uFF09", font=f_title, fill="#1F2326")`,
    'draw.text((pad, pad + 44), "\u51FA\u7248\u89C6\u89C9\u4E00\u81F4\u6027\u68C0\u89C6\uFF1A\u6784\u56FE\u8282\u594F \xB7 \u767D\u5E95\u878D\u7EB8 \xB7 \u5B57\u4F53\u5C42\u7EA7 \xB7 \u914D\u8272\u514B\u5236", font=f_sub, fill="#766F69")',
    'draw.line([pad, pad + header_h - 10, W - pad, pad + header_h - 10], fill="#D9D0C5", width=2)',
    "for idx, p in enumerate(paths):",
    "    r, c = divmod(idx, cols)",
    "    x0 = pad + c * (cell_w + gap)",
    "    y0 = pad + header_h + r * (cell_h + gap)",
    '    draw.rounded_rectangle([x0, y0, x0 + cell_w, y0 + cell_h], radius=14, fill="#FFFFFF", outline="#E2D9CE", width=2)',
    "    try:",
    "        with Image.open(p) as im0:",
    '            im = im0.convert("RGB")',
    "            iw, ih = im.size",
    "            box_w, box_h = cell_w - 28, cell_h - 68",
    "            scale = min(box_w / float(iw), box_h / float(ih))",
    "            nw, nh = max(1, int(iw * scale)), max(1, int(ih * scale))",
    "            im = im.resize((nw, nh), Image.Resampling.LANCZOS)",
    "            px = x0 + (cell_w - nw) // 2",
    "            py = y0 + 14 + (box_h - nh) // 2",
    "            canvas.paste(im, (px, py))",
    '            meta_txt = f"{idx + 1:02d}. {os.path.basename(p)}  ({iw}\xD7{ih})"',
    "    except Exception:",
    '        meta_txt = f"{idx + 1:02d}. {os.path.basename(p)}  (\u8BFB\u53D6\u5931\u8D25)"',
    '    draw.text((x0 + 16, y0 + cell_h - 38), meta_txt[:48], font=f_cap, fill="#2F241D")',
    'canvas.save(payload["out_path"], "PNG", optimize=True)',
    "prev = canvas.copy(); prev.thumbnail((960, 960))",
    'buf = io.BytesIO(); prev.save(buf, format="PNG")',
    'print(json.dumps({"width": W, "height": H, "dataUrl": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")}))'
  ].join("\n");
  const res = await runInlinePythonJson(pyCode, {
    paths: targetFiles,
    cols,
    title: bookTitle,
    out_path: outAbs
  });
  const st = await fs7.stat(outAbs);
  return {
    ok: true,
    outPath: outAbs,
    relPath: path7.relative(resolved, outAbs).replace(/\\/g, "/"),
    count: targetFiles.length,
    width: res.width,
    height: res.height,
    sizeBytes: st.size,
    dataUrl: res.dataUrl
  };
}

// src/server/p8tools.ts
init_utils();
async function analyzeStyleDiagnostics(projectDir) {
  const resolved = path8.resolve(projectDir);
  if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  const draftsDir = path8.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    return {
      totalParagraphs: 0,
      duplicatePairs: [],
      topPhrases: [],
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  const chFiles = (await fs8.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
  const chapters = [];
  for (const cf of chFiles) {
    const fp = path8.join(draftsDir, cf);
    const text = await fs8.readFile(fp, "utf8").catch(() => "");
    chapters.push({ file: cf, path: fp, text });
  }
  const readRules = async (fname) => {
    const p = path8.join(resolved, fname);
    if (!await exists(p)) return [];
    return (await fs8.readFile(p, "utf8")).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#")).map((l) => l.startsWith("re:") ? l.slice(3).trim() : l.split(/[=|]/)[0].trim());
  };
  const knownWords = Array.from(
    /* @__PURE__ */ new Set([
      ...await readRules("ai_flavor.txt"),
      ...await readRules("banned.txt"),
      ...await readRules("terms.txt")
    ])
  ).filter(Boolean);
  const pyCode = `
import json, re, sys
p = json.loads(sys.stdin.read())
known = set(p.get("known", []))
paras = []
strip_re = re.compile(r'\u3010S(?:-new-\\d+|\\d+)\u3011|\\[\u5F85\u6838\u5B9E\\]|\\*\\*|\\x60|!\\[[^\\]]*\\]\\([^)]*\\)')

for ch in p["chapters"]:
    lines = ch["text"].splitlines()
    for idx, raw in enumerate(lines, start=1):
        t = raw.strip()
        if not t or t.startswith("#") or t.startswith("|") or t.startswith("!["):
            continue
        if t.startswith("!>"):
            t = t[2:].strip()
        elif t.startswith(">"):
            t = t[1:].strip()
        clean = strip_re.sub("", t)
        compact = re.sub(r'[\\s\uFF0C\u3002\uFF01\uFF1F\uFF1B\uFF1A\u3001\u201C\u201D\u2018\u2019\uFF08\uFF09()\u300A\u300B\u2014,.!?;:\\-]+', "", clean)
        if len(compact) < 26:
            continue
        grams = {compact[i:i+3] for i in range(len(compact) - 2)}
        if not grams:
            continue
        paras.append({
            "file": ch["file"],
            "path": ch["path"],
            "lineNo": idx,
            "snippet": clean[:90],
            "compact": compact,
            "grams": grams,
        })

dup_pairs = []
n = len(paras)
for i in range(n):
    gi = paras[i]["grams"]
    li = len(paras[i]["compact"])
    for j in range(i + 1, n):
        lj = len(paras[j]["compact"])
        if max(li, lj) > min(li, lj) * 2.2:
            continue
        gj = paras[j]["grams"]
        inter = len(gi & gj)
        if inter < 8:
            continue
        union = len(gi | gj)
        sim = inter / union if union else 0.0
        if sim >= 0.52:
            dup_pairs.append({
                "fileA": paras[i]["file"],
                "pathA": paras[i]["path"],
                "lineA": paras[i]["lineNo"],
                "snippetA": paras[i]["snippet"],
                "fileB": paras[j]["file"],
                "pathB": paras[j]["path"],
                "lineB": paras[j]["lineNo"],
                "snippetB": paras[j]["snippet"],
                "similarity": round(sim, 3),
                "sameFile": paras[i]["file"] == paras[j]["file"],
            })

dup_pairs.sort(key=lambda x: (-x["similarity"], x["fileA"], x["lineA"]))
dup_pairs = dup_pairs[:25]

# \u9AD8\u9891\u53E3\u5934\u7985\u4E0E\u5E38\u89C1\u8FC7\u6E21\u5957\u8BDD\u7EDF\u8BA1
cand_phrases = [
    "\u6362\u53E5\u8BDD\u8BF4", "\u672C\u8D28\u4E0A", "\u503C\u5F97\u6CE8\u610F\u7684\u662F", "\u4E8B\u5B9E\u4E0A", "\u6BEB\u65E0\u7591\u95EE", "\u663E\u800C\u6613\u89C1",
    "\u6362\u4E2A\u89D2\u5EA6", "\u5F52\u6839\u7ED3\u5E95", "\u67D0\u79CD\u7A0B\u5EA6\u4E0A", "\u4E0D\u5F97\u4E0D\u627F\u8BA4", "\u8BF4\u767D\u4E86", "\u7B80\u800C\u8A00\u4E4B",
    "\u66F4\u8FDB\u4E00\u6B65\u8BF4", "\u4E0D\u53EF\u5426\u8BA4", "\u4ECE\u67D0\u79CD\u610F\u4E49\u4E0A", "\u5728\u67D0\u79CD\u610F\u4E49\u4E0A", "\u7531\u6B64\u53EF\u89C1",
    "\u5B9E\u9645\u4E0A", "\u66F4\u91CD\u8981\u7684\u662F", "\u5173\u952E\u5728\u4E8E", "\u5F80\u5F80\u610F\u5473\u7740", "\u4F60\u4F1A\u53D1\u73B0", "\u5F88\u591A\u4EBA\u4EE5\u4E3A",
    "\u4F46\u73B0\u5B9E\u662F", "\u771F\u76F8\u662F", "\u4E4B\u6240\u4EE5", "\u6362\u8A00\u4E4B", "\u4E0E\u6B64\u540C\u65F6", "\u53CD\u8FC7\u6765", "\u6B63\u56E0\u5982\u6B64"
]
phrase_stats = []
for ph in cand_phrases:
    total = 0
    ch_count = 0
    samples = []
    for ch in p["chapters"]:
        c = ch["text"].count(ph)
        if c > 0:
            total += c
            ch_count += 1
            if len(samples) < 3:
                for ln in ch["text"].splitlines():
                    if ph in ln:
                        samples.append(f"{ch['file']}: {ln.strip()[:55]}")
                        break
    if total >= 2:
        phrase_stats.append({
            "phrase": ph,
            "count": total,
            "chaptersCount": ch_count,
            "samples": samples,
            "inWordlist": ph in known,
        })

phrase_stats.sort(key=lambda x: (-x["count"], -x["chaptersCount"], x["phrase"]))
print(json.dumps({
    "totalParagraphs": n,
    "duplicatePairs": dup_pairs,
    "topPhrases": phrase_stats[:20],
}, ensure_ascii=False))
`;
  const parsed = await runInlinePythonJson(pyCode, { chapters, known: knownWords });
  return {
    ...parsed,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function modifyRegistryRecord(params) {
  const resolved = path8.resolve(params.projectDir);
  const fileName = params.kind === "sources" ? "sources.txt" : "roster.txt";
  const target = path8.join(resolved, fileName);
  if (!await exists(target)) {
    throw new Error(`\u6587\u4EF6\u4E0D\u5B58\u5728: ${fileName}`);
  }
  const raw = await fs8.readFile(target, "utf8");
  const lines = raw.split(/\r?\n/);
  if (params.action === "delete") {
    if (!params.lineNo || params.lineNo < 1 || params.lineNo > lines.length) {
      throw new Error(`\u65E0\u6548\u884C\u53F7: ${params.lineNo}`);
    }
    lines.splice(params.lineNo - 1, 1);
    await fs8.writeFile(target, lines.join("\n"), "utf8");
    return { removedCount: 1, removedIds: [] };
  }
  if (params.kind !== "sources") {
    throw new Error("\u4EC5 sources.txt \u652F\u6301\u6E05\u7406\u672A\u5F15\u7528\u6765\u6E90");
  }
  const citedSet = /* @__PURE__ */ new Set();
  const draftsDir = path8.join(resolved, "drafts");
  if (await isDir(draftsDir)) {
    const chFiles = (await fs8.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f));
    for (const cf of chFiles) {
      const txt = await fs8.readFile(path8.join(draftsDir, cf), "utf8").catch(() => "");
      const re = /【[Ss](\d+)】/g;
      let m;
      while ((m = re.exec(txt)) !== null) {
        citedSet.add(`S${String(Number(m[1])).padStart(3, "0")}`);
      }
    }
  }
  const nextLines = [];
  const removedIds = [];
  for (const ln of lines) {
    const t = ln.trim();
    if (!t || t.startsWith("#")) {
      nextLines.push(ln);
      continue;
    }
    const firstCol = t.split("|")[0]?.trim() || "";
    const numMatch = firstCol.match(/(\d+)/);
    const normId = numMatch ? `S${String(Number(numMatch[1])).padStart(3, "0")}` : firstCol;
    if (!citedSet.has(normId)) {
      removedIds.push(firstCol || normId);
    } else {
      nextLines.push(ln);
    }
  }
  if (removedIds.length > 0) {
    await fs8.writeFile(target, nextLines.join("\n"), "utf8");
  }
  return { removedCount: removedIds.length, removedIds };
}
async function scanDerivativeAssets(projectDir) {
  const resolved = path8.resolve(projectDir);
  if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  const draftsDir = path8.join(resolved, "drafts");
  const draftFiles = await isDir(draftsDir) ? (await fs8.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames) : [];
  const stemToChap = /* @__PURE__ */ new Map();
  for (const df of draftFiles) {
    stemToChap.set(df.replace(/\.(md|txt)$/i, ""), df);
  }
  const oralDir = path8.join(resolved, "exports", "oral-scripts");
  const oralScripts = [];
  const coveredChaps = /* @__PURE__ */ new Set();
  if (await isDir(oralDir)) {
    const files = (await fs8.readdir(oralDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort();
    for (const f of files) {
      const fp = path8.join(oralDir, f);
      const st = await fs8.stat(fp).catch(() => null);
      if (!st || !st.isFile()) continue;
      const content = await fs8.readFile(fp, "utf8").catch(() => "");
      const chars = content.replace(/\s+/g, "").length;
      const stem = f.replace(/-oral\.(md|txt)$/i, "").replace(/\.(md|txt)$/i, "");
      const matched = stemToChap.get(stem);
      if (matched) coveredChaps.add(matched);
      oralScripts.push({
        file: f,
        path: fp,
        stem,
        title: extractFirstHeading(content, stem),
        chars,
        estimatedMinutes: Math.max(0.5, Math.round(chars / 240 * 10) / 10),
        matchedChapter: matched,
        mtime: st.mtime.toISOString()
      });
    }
  }
  const promoDir = path8.join(resolved, "exports", "promo");
  const promoCardsRaw = [];
  if (await isDir(promoDir)) {
    const files = (await fs8.readdir(promoDir)).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
    for (const f of files) {
      const fp = path8.join(promoDir, f);
      const st = await fs8.stat(fp).catch(() => null);
      if (st?.isFile()) promoCardsRaw.push({ file: f, path: fp, sizeBytes: st.size });
    }
  }
  const thumbs = promoCardsRaw.length > 0 ? await generateThumbnailsBatch(promoCardsRaw.map((c) => c.path), 360) : {};
  const promoCards = promoCardsRaw.map((c) => ({
    ...c,
    thumbUrl: thumbs[c.path]?.dataUrl || null
  }));
  const promoKitInExports = path8.join(promoDir, "promo-kit.md");
  const promoKitRoot = path8.join(resolved, "promo-kit.md");
  const hasExportsPromo = await exists(promoKitInExports);
  const hasRootPromo = await exists(promoKitRoot);
  const promoKitPath = hasExportsPromo ? promoKitInExports : promoKitRoot;
  return {
    oralScripts,
    promoCards,
    hasPromoKit: hasExportsPromo || hasRootPromo,
    promoKitPath,
    totalChapters: draftFiles.length,
    coveredOralCount: coveredChaps.size
  };
}
async function verifyEbookDeliverable(projectDir, filePath, expectStripped = true) {
  const { spawn: spawn9 } = await import("node:child_process");
  const { PLUGIN_ROOT: PLUGIN_ROOT2 } = await Promise.resolve().then(() => (init_context(), context_exports));
  const { assertInsideProject: assertInsideProject2, resolvePythonCommand: resolvePythonCommand2 } = await Promise.resolve().then(() => (init_utils(), utils_exports));
  const resolved = path8.resolve(projectDir);
  const target = assertInsideProject2(resolved, filePath);
  if (!await exists(target)) throw new Error(`\u7535\u5B50\u4E66\u6587\u4EF6\u4E0D\u5B58\u5728: ${target}`);
  const scriptPath = path8.join(PLUGIN_ROOT2, "shared", "bin", "verify_ebooks.py");
  if (!await exists(scriptPath)) throw new Error(`\u627E\u4E0D\u5230\u6821\u9A8C\u811A\u672C: ${scriptPath}`);
  const pyCmd = await resolvePythonCommand2();
  const args = [scriptPath, target, "--json"];
  const draftsDir = path8.join(resolved, "drafts");
  if (await isDir(draftsDir)) args.push("--drafts", draftsDir);
  if (expectStripped) args.push("--expect-stripped");
  const runRes = await new Promise((resolve) => {
    const child = spawn9(pyCmd, args, {
      cwd: resolved,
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
  });
  if (!runRes.stdout.trim()) throw new Error(runRes.stderr || "\u7535\u5B50\u4E66\u6821\u9A8C\u811A\u672C\u672A\u8FD4\u56DE\u7ED3\u679C");
  return JSON.parse(runRes.stdout.trim());
}

// src/server/runner.ts
init_context();
import { spawn as spawn5 } from "node:child_process";
import fs9 from "node:fs/promises";
import path9 from "node:path";
init_utils();
async function buildDeliverable(params) {
  const resolved = path9.resolve(params.projectDir);
  const draftsDir = path9.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const skillFolder = params.version === "v1" ? "local-bestseller-book" : "local-bestseller-book-v2";
  const skillBinDir = path9.join(PLUGIN_ROOT, "skills", skillFolder, "bin");
  const pdfSkillDir = path9.resolve(PLUGIN_ROOT, "..", "book-pdf-style", "skills", "local-book-pdf-style");
  const safePrefix = (params.filePrefix || params.title || path9.basename(resolved)).replace(/[\\/:*?"<>|]/g, "").trim() || "book";
  const stripFlag = params.stripCites !== false;
  const coverPath = params.cover?.trim() || "";
  const flyleafPath = await resolveOrSaveFlyleafImage(resolved, {
    imagePath: params.flyleafImage,
    imageBase64: params.flyleafImageBase64,
    imageName: params.flyleafImageName
  });
  const flyleafCaption = (params.flyleafCaption || "").trim();
  const prevMeta = await loadBookMeta(resolved);
  const presetToVisual = (p) => p === "business" || p === "warm" || p === "magazine" ? p : "copper";
  const effectiveVisualTheme = params.visualTheme ?? (params.htmlPreset ? presetToVisual(params.htmlPreset) : void 0) ?? prevMeta.visualTheme ?? "copper";
  const effectiveHtmlPreset = params.htmlPreset || (effectiveVisualTheme === "copper" ? "song" : effectiveVisualTheme);
  await saveBookMeta(resolved, {
    author: params.author ?? prevMeta.author,
    flyleafImage: flyleafPath,
    flyleafCaption,
    visualTheme: effectiveVisualTheme
  });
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
      sizeBytes = (await fs9.stat(outputPath)).size;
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
  const metaJsonPath = path9.join(resolved, "book-meta.json");
  const hasMetaJson = await exists(metaJsonPath);
  const want = (t) => params.target === "all" || params.target === t;
  if (want("docx")) {
    const outDocx = path9.join(resolved, `${safePrefix}.docx`);
    const args = ["--dir", "drafts/", "--title", params.title, "--theme", effectiveVisualTheme, "--output", outDocx];
    if (params.subtitle) args.push("--subtitle", params.subtitle);
    if (params.author) args.push("--author", params.author);
    if (coverPath) args.push("--cover", coverPath);
    if (flyleafPath) {
      args.push("--flyleaf-image", flyleafPath);
      if (flyleafCaption) args.push("--flyleaf-caption", flyleafCaption);
    }
    if (hasMetaJson) args.push("--parts-json", metaJsonPath);
    if (stripFlag) args.push("--strip-cites");
    const docxBuilt = await runStep("\u751F\u6210\u7EC8\u7A3F DOCX", path9.join(skillBinDir, "make_docx.py"), args, outDocx);
    if (docxBuilt) {
      const verifyArgs = [outDocx, "--drafts", "drafts/"];
      if (stripFlag) verifyArgs.push("--expect-stripped");
      await runStep("\u9A8C\u6536\u7EC8\u7A3F DOCX", path9.join(skillBinDir, "verify_docx.py"), verifyArgs, outDocx);
    }
  }
  if (want("epub")) {
    const outEpub = path9.join(resolved, `${safePrefix}.epub`);
    const args = ["--dir", "drafts/", "--title", params.title, "--theme", effectiveVisualTheme, "--output", outEpub];
    if (params.subtitle) args.push("--subtitle", params.subtitle);
    if (params.author) args.push("--author", params.author);
    if (coverPath) args.push("--cover", coverPath);
    if (flyleafPath) {
      args.push("--flyleaf-image", flyleafPath);
      if (flyleafCaption) args.push("--flyleaf-caption", flyleafCaption);
    }
    if (hasMetaJson) args.push("--parts-json", metaJsonPath);
    if (stripFlag) args.push("--strip-cites");
    const epubBuilt = await runStep("\u751F\u6210 EPUB \u7535\u5B50\u4E66", path9.join(skillBinDir, "make_epub.py"), args, outEpub);
    if (epubBuilt) {
      const verifyArgs = [outEpub, "--drafts", "drafts/"];
      if (stripFlag) verifyArgs.push("--expect-stripped");
      await runStep("\u9A8C\u6536 EPUB \u7535\u5B50\u4E66", path9.join(skillBinDir, "verify_ebooks.py"), verifyArgs, outEpub);
    }
  }
  if (want("html")) {
    const outHtml = path9.join(resolved, `${safePrefix}-\u624B\u673A\u7CBE\u88C5\u7248.html`);
    const args = [
      "--dir",
      "drafts/",
      "--title",
      params.title,
      "--output",
      outHtml,
      "--preset",
      effectiveHtmlPreset
    ];
    if (params.subtitle) args.push("--subtitle", params.subtitle);
    if (params.author) args.push("--author", params.author);
    if (params.slug) args.push("--slug", params.slug);
    if (flyleafPath) {
      args.push("--brand-image", flyleafPath);
      args.push("--brand-guide", flyleafCaption);
    }
    if (hasMetaJson) args.push("--parts-json", metaJsonPath);
    if (stripFlag) args.push("--strip-cites");
    const htmlBuilt = await runStep("\u751F\u6210\u7CBE\u88C5 HTML \u7535\u5B50\u4E66", path9.join(skillBinDir, "make_html.py"), args, outHtml);
    if (htmlBuilt) {
      const verifyArgs = [outHtml, "--drafts", "drafts/"];
      if (stripFlag) verifyArgs.push("--expect-stripped");
      await runStep("\u9A8C\u6536\u7CBE\u88C5 HTML \u7535\u5B50\u4E66", path9.join(skillBinDir, "verify_ebooks.py"), verifyArgs, outHtml);
    }
  }
  const needPdfSample = params.target === "pdf_sample";
  const needFullPdf = want("pdf");
  if (needPdfSample || needFullPdf) {
    const pdfMdPath = path9.join(resolved, "book_source.md");
    let mdReady = await exists(pdfMdPath);
    if (!mdReady || params.regenPdfMd) {
      const mdArgs = ["--dir", "drafts/", "--title", params.title, "--theme", effectiveVisualTheme, "--output", pdfMdPath];
      if (params.subtitle) mdArgs.push("--subtitle", params.subtitle);
      if (params.author) mdArgs.push("--author", params.author);
      if (params.slug) mdArgs.push("--slug", params.slug);
      if (coverPath) mdArgs.push("--cover", coverPath);
      if (flyleafPath) {
        mdArgs.push("--flyleaf-image", flyleafPath);
        if (flyleafCaption) mdArgs.push("--flyleaf-caption", flyleafCaption);
      }
      const metaJsonPathLocal = hasMetaJson ? metaJsonPath : path9.join(resolved, "book-meta.json");
      if (await exists(metaJsonPathLocal)) {
        mdArgs.push("--parts-json", metaJsonPathLocal);
      }
      if (stripFlag) mdArgs.push("--strip-cites");
      mdReady = await runStep("\u751F\u6210 PDF \u6392\u7248\u6E90 Markdown", path9.join(skillBinDir, "make_pdf_md.py"), mdArgs, pdfMdPath);
    } else if (mdReady) {
      await syncBookSourceFrontMatter(resolved, pdfMdPath, {
        title: params.title,
        subtitle: params.subtitle ?? "",
        author: params.author,
        cover: coverPath,
        flyleafImage: flyleafPath,
        flyleafCaption,
        visualTheme: effectiveVisualTheme
      });
    }
    if (mdReady) {
      const buildPy = path9.join(pdfSkillDir, "build.py");
      const checkPdfPy = path9.join(pdfSkillDir, "bin", "check.py");
      const pageSize = params.pageSize || "a4";
      if (needPdfSample) {
        const outSample = path9.join(resolved, `${safePrefix}-\u6392\u7248\u6837\u5F20.pdf`);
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
        const outPdf = path9.join(resolved, `${safePrefix}.pdf`);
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
  const resolved = path9.resolve(params.projectDir);
  const draftsDir = path9.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const skillFolder = params.version === "v1" ? "local-bestseller-book" : "local-bestseller-book-v2";
  const scriptPath = path9.join(PLUGIN_ROOT, "skills", skillFolder, "bin", "check.py");
  if (!await exists(scriptPath)) {
    throw new Error(`\u627E\u4E0D\u5230\u68C0\u67E5\u811A\u672C: ${scriptPath}`);
  }
  const bookMeta = await loadBookMeta(resolved);
  const args = [scriptPath, "--dir", "drafts/"];
  if (typeof params.maxSentence === "number" && params.maxSentence > 0) {
    args.push("--max-sentence", String(params.maxSentence));
  }
  if (bookMeta.minChapterChars && bookMeta.minChapterChars > 0) {
    args.push("--min-chapter", String(bookMeta.minChapterChars));
  }
  if (bookMeta.maxChapterChars && bookMeta.maxChapterChars > 0) {
    args.push("--max-chapter", String(bookMeta.maxChapterChars));
  }
  if (params.noHookCheck) {
    args.push("--no-hook-check");
  }
  let toneJsonPath = null;
  if (params.version === "v2") {
    await fs9.mkdir(DATA_DIR, { recursive: true });
    toneJsonPath = path9.join(DATA_DIR, `tone-report-${Date.now()}.json`);
    args.push("--tone-json", toneJsonPath);
  }
  const pyCmd = await resolvePythonCommand();
  const runResult = await new Promise((resolve, reject) => {
    const child = spawn5(pyCmd, args, {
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
      const rawTone = await fs9.readFile(toneJsonPath, "utf8");
      toneReport = sortToneReportFiles(JSON.parse(rawTone));
    } catch {
      toneReport = null;
    } finally {
      await fs9.unlink(toneJsonPath).catch(() => void 0);
    }
  }
  const classifyCheckIssue = (level, text) => {
    if (level === "ERROR") return "error";
    if (/AI味表达|翻案腔|结论提示冒号|段间衔接连环|同义重命名候选|领域黑话/.test(text)) return "ai_flavor";
    if (/开篇\d+字内未检测到钩子信号/.test(text)) return "hook";
    if (/术语别名|疑似未转中文的英文|引用"|sources\.txt|相邻引号段/.test(text)) return "term";
    if (/长句\d+字|顿号过密句|前置定语偏长句|破折号密度/.test(text)) return "long_sentence";
    return "other";
  };
  const issues = [];
  const categoryCounts = {
    error: 0,
    ai_flavor: 0,
    hook: 0,
    term: 0,
    long_sentence: 0,
    other: 0
  };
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
      const locMatch = trimmed.match(/^(.+?\.(?:md|txt))(?::(\d+))?(?=[:：\s])/i);
      const category = classifyCheckIssue(section, trimmed);
      categoryCounts[category] += 1;
      const issue = { level: section, category, text: trimmed };
      if (locMatch) {
        issue.fileName = locMatch[1].trim();
        if (locMatch[2]) issue.lineNo = Number(locMatch[2]);
      }
      issues.push(issue);
    }
  }
  const highPriority = issues.filter((it) => it.category !== "long_sentence");
  const longSents = issues.filter((it) => it.category === "long_sentence");
  const perFileLongCount = /* @__PURE__ */ new Map();
  const sampledLongSents = [];
  for (const it of longSents) {
    const key = it.fileName || "_global";
    const cnt = perFileLongCount.get(key) ?? 0;
    if (cnt < 6) {
      sampledLongSents.push(it);
      perFileLongCount.set(key, cnt + 1);
    }
    if (sampledLongSents.length >= 120) break;
  }
  const prioritizedIssues = [...highPriority.slice(0, 260), ...sampledLongSents];
  return {
    version: params.version,
    exitCode: runResult.code,
    passed: runResult.code === 0,
    errorCount: parsedErrorCount ?? categoryCounts.error,
    warningCount: parsedWarningCount ?? issues.filter((i) => i.level === "WARNING").length,
    categoryCounts,
    issues: prioritizedIssues,
    stdout: runResult.stdout,
    stderr: runResult.stderr,
    toneReport
  };
}

// src/server/tools/check.ts
init_utils();
function registerCheckTools(server2) {
  server2.registerTool(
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
      _meta: { ui: { visibility: ["app"] } }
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
        structuredContent: { checkResult: result }
      };
    }
  );
  server2.registerTool(
    "save_tone_snapshot",
    {
      title: "\u4FDD\u5B58 V2 \u53BB AI \u5473\u7ED3\u6784\u5FEB\u7167",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u5F53\u524D check.py \u7ED3\u6784\u62A5\u544A\u4FDD\u5B58\u4E3A tone-before.json \u6216 tone-after.json \u7528\u4E8E\u524D\u540E\u5BF9\u6BD4\u56FE",
      inputSchema: {
        project_dir: z.string(),
        kind: z.enum(["before", "after"]),
        report: z.record(z.unknown())
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, kind, report }) => {
      const resolved = path10.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const fileName = kind === "before" ? "tone-before.json" : "tone-after.json";
      await fs10.writeFile(path10.join(resolved, fileName), JSON.stringify(report, null, 2), "utf8");
      const overview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u4FDD\u5B58 ${fileName}` }],
        structuredContent: { savedFile: fileName, toneSnapshots: overview.toneSnapshots }
      };
    }
  );
  server2.registerTool(
    "save_review_checklist",
    {
      title: "\u4FDD\u5B58 Stage 5 \u5341\u4E8C\u9879\u4EBA\u5DE5\u5BA1\u7A3F\u6E05\u5355",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u5341\u4E8C\u9879\u4EBA\u5DE5\u5BA1\u7A3F\u590D\u6838\u72B6\u6001\u5199\u5165 book-meta.json",
      inputSchema: {
        project_dir: z.string(),
        checklist: z.record(z.string(), z.boolean())
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, checklist }) => {
      await saveReviewChecklist(project_dir, checklist);
      const overview = await buildProjectOverview(path10.resolve(project_dir));
      return {
        content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u5341\u4E8C\u9879\u4EBA\u5DE5\u5BA1\u7A3F\u590D\u6838\u8FDB\u5EA6" }],
        structuredContent: { activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "read_claims_and_reports",
    {
      title: "\u8BFB\u53D6\u6838\u5FC3\u8BBA\u70B9\u6E05\u5355\u4E0E\u5BA1\u7A3F/\u8BD5\u8BFB\u62A5\u544A",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6 claims.txt \u4EE5\u53CA review-report.md / reader-report.md \u72B6\u6001",
      inputSchema: { project_dir: z.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const data = await readClaimsAndReports(project_dir);
      return {
        content: [{ type: "text", text: `\u5DF2\u8BFB\u53D6 ${data.claims.length} \u6761\u6838\u5FC3\u8BBA\u70B9` }],
        structuredContent: data
      };
    }
  );
  server2.registerTool(
    "save_claims",
    {
      title: "\u4FDD\u5B58\u6838\u5FC3\u8BBA\u70B9\u6E05\u5355 (claims.txt)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u5404\u7AE0\u4E00\u53E5\u8BDD\u6838\u5FC3\u8BBA\u70B9\u5199\u5165 claims.txt",
      inputSchema: {
        project_dir: z.string(),
        entries: z.array(z.object({ chapter: z.string(), claim: z.string() }))
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, entries }) => {
      const data = await saveClaimsFile(project_dir, entries);
      const overview = await buildProjectOverview(path10.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u4FDD\u5B58 ${data.claims.length} \u6761\u6838\u5FC3\u8BBA\u70B9\u81F3 claims.txt` }],
        structuredContent: { ...data, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "audit_project_health",
    {
      title: "\u5F15\u7528\u6765\u6E90\u53CC\u5411\u4EA4\u53C9\u4F53\u68C0\u4E0E\u6B63\u6587\u7ED3\u6784\u5BA1\u8BA1",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u626B\u63CF drafts/ \u4E0E sources.txt \u627E\u51FA\u60AC\u7A7A\u5F15\u7528\u3001\u672A\u5F15\u7528\u6765\u6E90\u3001\u5F85\u6838\u5B9E\u5206\u5E03\u53CA\u6BCF\u7AE0\u7ED3\u6784\u5757\u5BC6\u5EA6",
      inputSchema: { project_dir: z.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const audit = await auditProjectHealth(project_dir);
      return {
        content: [
          {
            type: "text",
            text: `\u4F53\u68C0\u5B8C\u6210\uFF1A\u60AC\u7A7A\u5F15\u7528 ${audit.orphanCitations.length} \u5904\uFF0C\u5197\u4F59\u6765\u6E90 ${audit.unusedSources.length} \u6761\uFF0C\u7EAF\u6587\u5B57\u9884\u8B66\u7AE0\u8282 ${audit.chapterStructures.filter((c) => c.plainStretchAlert).length} \u7BC7`
          }
        ],
        structuredContent: { audit }
      };
    }
  );
  server2.registerTool(
    "analyze_style_diagnostics",
    {
      title: "\u5168\u4E66\u8DE8\u7AE0\u91CD\u590D\u6BB5\u843D\u67E5\u91CD\u4E0E\u53E3\u5934\u7985\u900F\u89C6",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u68C0\u6D4B drafts/ \u8DE8\u7AE0\u4E0E\u540C\u7AE0\u9AD8\u76F8\u4F3C\u6BB5\u843D\u5BF9\uFF0C\u5E76\u6316\u6398\u9AD8\u9891\u53E3\u5934\u7985\u5957\u8BDD",
      inputSchema: { project_dir: z.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const diagnostics = await analyzeStyleDiagnostics(project_dir);
      return {
        content: [
          {
            type: "text",
            text: `\u6587\u98CE\u8BCA\u65AD\u5B8C\u6210\uFF1A\u626B\u63CF ${diagnostics.totalParagraphs} \u4E2A\u6BB5\u843D\uFF0C\u68C0\u51FA\u9AD8\u76F8\u4F3C\u91CD\u590D\u5BF9 ${diagnostics.duplicatePairs.length} \u7EC4\uFF0C\u9AD8\u9891\u5957\u8BDD ${diagnostics.topPhrases.length} \u4E2A`
          }
        ],
        structuredContent: { diagnostics }
      };
    }
  );
}

// src/server/tools/deliver.ts
import crypto3 from "node:crypto";
import fs13 from "node:fs/promises";
import path13 from "node:path";
import { z as z2 } from "zod";

// src/server/p5tools.ts
init_context();
import { spawn as spawn6 } from "node:child_process";
import crypto2 from "node:crypto";
import fs11 from "node:fs/promises";
import path11 from "node:path";
init_utils();
function stripNumericPrefix(fileName) {
  return fileName.replace(/^\d{1,3}[-_.\s]+/, "").trim() || fileName;
}
async function reorderChapters(params) {
  const resolved = path11.resolve(params.projectDir);
  const draftsDir = path11.join(resolved, "drafts");
  const briefsDir = path11.join(resolved, "briefs");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  const diskFiles = (await fs11.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
  const diskSet = new Set(diskFiles);
  const seen = /* @__PURE__ */ new Set();
  const ordered = [];
  for (const fn of params.orderedFiles) {
    const base = path11.basename(fn.trim());
    if (diskSet.has(base) && !seen.has(base)) {
      seen.add(base);
      ordered.push(base);
    }
  }
  for (const fn of diskFiles) {
    if (!seen.has(fn)) {
      seen.add(fn);
      ordered.push(fn);
    }
  }
  const prefaceRe = /^(?:\d+[-_.\s]*)?(?:序言?|自序|前言|引言|导言|preface|intro)/i;
  const epilogueRe = /^(?:\d+[-_.\s]*)?(?:结语|后记|尾声|附录|致谢|epilogue|appendix)/i;
  let midSeq = 0;
  let preSeq = 0;
  let epiSeq = 90;
  const mappings = [];
  const usedTargets = /* @__PURE__ */ new Set();
  for (const oldFile of ordered) {
    const body = stripNumericPrefix(oldFile);
    let prefixNum;
    if (prefaceRe.test(oldFile)) {
      prefixNum = String(preSeq).padStart(2, "0");
      preSeq++;
    } else if (epilogueRe.test(oldFile)) {
      prefixNum = String(Math.min(99, epiSeq)).padStart(2, "0");
      epiSeq++;
    } else {
      midSeq++;
      prefixNum = String(midSeq).padStart(2, "0");
    }
    let nextFile = `${prefixNum}-${body}`;
    while (usedTargets.has(nextFile)) {
      midSeq++;
      nextFile = `${String(midSeq).padStart(2, "0")}-${body}`;
    }
    usedTargets.add(nextFile);
    mappings.push({ oldFile, newFile: nextFile });
  }
  const changed = mappings.filter((m) => m.oldFile !== m.newFile);
  if (changed.length === 0) {
    return { renamedCount: 0, mappings };
  }
  const stamp = Date.now();
  const tempDrafts = [];
  const tempBriefs = [];
  for (let i = 0; i < changed.length; i++) {
    const { oldFile, newFile } = changed[i];
    const oldDraft = assertInsideProject(resolved, path11.join("drafts", oldFile));
    const tmpDraft = path11.join(draftsDir, `.__reorder_tmp_${stamp}_${i}_${oldFile}`);
    const destDraft = assertInsideProject(resolved, path11.join("drafts", newFile));
    await fs11.rename(oldDraft, tmpDraft);
    tempDrafts.push({ tmp: tmpDraft, dest: destDraft });
    const oldBrief = path11.join(briefsDir, oldFile);
    if (await exists(oldBrief)) {
      const tmpBrief = path11.join(briefsDir, `.__reorder_tmp_${stamp}_${i}_${oldFile}`);
      const destBrief = path11.join(briefsDir, newFile);
      await fs11.rename(oldBrief, tmpBrief);
      tempBriefs.push({ tmp: tmpBrief, dest: destBrief });
    }
  }
  for (const item of tempDrafts) {
    await fs11.rename(item.tmp, item.dest);
  }
  for (const item of tempBriefs) {
    await fs11.rename(item.tmp, item.dest);
  }
  const renameMap = new Map(changed.map((m) => [m.oldFile, m.newFile]));
  const meta = await loadBookMeta(resolved);
  if (meta.parts && meta.parts.length > 0) {
    const nextParts = meta.parts.map((pt) => ({
      ...pt,
      chapters: pt.chapters.map((ch) => renameMap.get(ch) ?? ch)
    }));
    await saveBookMeta(resolved, { parts: nextParts });
  }
  return { renamedCount: changed.length, mappings };
}
async function runInlinePythonJson2(pyCode, payload) {
  const pyCmd = await resolvePythonCommand();
  const res = await new Promise((resolve) => {
    const child = spawn6(pyCmd, ["-c", pyCode], {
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
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
  if (res.code !== 0 || !res.stdout.trim()) {
    throw new Error(res.stderr || res.stdout || "Python \u4F53\u68C0\u811A\u672C\u6267\u884C\u5931\u8D25");
  }
  return JSON.parse(res.stdout.trim());
}
async function inspectPdfDeliverable(projectDir, filePath) {
  const safePath = assertInsideProject(projectDir, filePath);
  if (!/\.pdf$/i.test(safePath)) {
    throw new Error("\u4EC5\u652F\u6301\u68C0\u89C6 .pdf \u6587\u4EF6");
  }
  const st = await fs11.stat(safePath);
  const pyCode = [
    "import json, sys",
    "from pypdf import PdfReader",
    "payload = json.loads(sys.stdin.read())",
    'reader = PdfReader(payload["path"])',
    "pages = len(reader.pages)",
    'size_txt = "\u672A\u77E5"',
    "if pages > 0:",
    "    mb = reader.pages[0].mediabox",
    "    w_mm = round(float(mb.width) * 25.4 / 72.0, 1)",
    "    h_mm = round(float(mb.height) * 25.4 / 72.0, 1)",
    '    size_txt = f"{w_mm} \xD7 {h_mm} mm"',
    "outlines = []",
    "def walk_outlines(items, lvl=0):",
    "    for it in items:",
    "        if isinstance(it, list):",
    "            walk_outlines(it, lvl + 1)",
    "        else:",
    '            t = getattr(it, "title", None) or (it.get("/Title") if hasattr(it, "get") else "")',
    "            if t and len(outlines) < 80:",
    '                outlines.append({"title": str(t), "level": lvl})',
    "try:",
    "    if reader.outline:",
    "        walk_outlines(reader.outline)",
    "except Exception:",
    "    pass",
    "links = 0",
    "fonts = set()",
    "for p in reader.pages:",
    '    for ann in (p.get("/Annots") or []):',
    "        try:",
    '            if ann.get_object().get("/Subtype") == "/Link":',
    "                links += 1",
    "        except Exception:",
    "            pass",
    "    try:",
    '        for f in (p.get("/Resources", {}).get("/Font", {}) or {}).values():',
    '            bf = str(f.get_object().get("/BaseFont", "")).lstrip("/")',
    '            if "+" in bf: bf = bf.split("+", 1)[1]',
    "            if bf: fonts.add(bf)",
    "    except Exception:",
    "        pass",
    'print(json.dumps({"pageCount": pages, "pageSizeText": size_txt, "outlines": outlines, "linkCount": links, "fonts": sorted(fonts)[:16]}, ensure_ascii=False))'
  ].join("\n");
  const meta = await runInlinePythonJson2(pyCode, { path: safePath });
  let dataUrl;
  if (st.size <= 25 * 1024 * 1024) {
    const buf = await fs11.readFile(safePath);
    dataUrl = `data:application/pdf;base64,${buf.toString("base64")}`;
  }
  return {
    fileName: path11.basename(safePath),
    path: safePath,
    sizeBytes: st.size,
    pageCount: Number(meta.pageCount || 0),
    pageSizeText: String(meta.pageSizeText || "\u672A\u77E5"),
    outlines: Array.isArray(meta.outlines) ? meta.outlines : [],
    linkCount: Number(meta.linkCount || 0),
    fonts: Array.isArray(meta.fonts) ? meta.fonts : [],
    dataUrl
  };
}
async function inspectEpubDeliverable(projectDir, filePath) {
  const safePath = assertInsideProject(projectDir, filePath);
  if (!/\.epub$/i.test(safePath)) {
    throw new Error("\u4EC5\u652F\u6301\u68C0\u89C6 .epub \u6587\u4EF6");
  }
  const st = await fs11.stat(safePath);
  const pyCode = [
    "import json, sys, zipfile, xml.etree.ElementTree as ET",
    "payload = json.loads(sys.stdin.read())",
    'with zipfile.ZipFile(payload["path"], "r") as zf:',
    "    names = zf.namelist()",
    '    cont_xml = ET.fromstring(zf.read("META-INF/container.xml"))',
    '    rf = cont_xml.find(".//{*}rootfile")',
    '    opf_path = rf.attrib.get("full-path", "EPUB/content.opf") if rf is not None else "EPUB/content.opf"',
    '    opf_dir = opf_path.rsplit("/", 1)[0] if "/" in opf_path else ""',
    "    opf = ET.fromstring(zf.read(opf_path))",
    "    def txt(tag):",
    '        el = opf.find(f".//{{*}}{tag}")',
    '        return (el.text or "").strip() if el is not None and el.text else ""',
    "    manifest = {}",
    "    img_cnt = 0",
    "    has_cov = False",
    '    nav_href = ""',
    '    for it in opf.findall(".//{*}manifest/{*}item"):',
    '        iid = it.attrib.get("id", "")',
    '        href = it.attrib.get("href", "")',
    '        mt = it.attrib.get("media-type", "")',
    '        props = it.attrib.get("properties", "")',
    "        manifest[iid] = href",
    '        if mt.startswith("image/"): img_cnt += 1',
    '        if "cover-image" in props or "cover" in iid.lower(): has_cov = True',
    '        if "nav" in props: nav_href = href',
    "    chapters = []",
    '    for sr in opf.findall(".//{*}spine/{*}itemref"):',
    '        idref = sr.attrib.get("idref", "")',
    '        chapters.append({"idref": idref, "href": manifest.get(idref, "")})',
    "    nav_cnt = 0",
    "    if nav_href:",
    '        nav_full = f"{opf_dir}/{nav_href}" if opf_dir else nav_href',
    "        if nav_full in names:",
    "            nav_root = ET.fromstring(zf.read(nav_full))",
    '            nav_cnt = len(nav_root.findall(".//{*}li"))',
    '    print(json.dumps({"title": txt("title"), "author": txt("creator"), "language": txt("language"), "identifier": txt("identifier"), "hasCoverImage": has_cov, "spineCount": len(chapters), "navCount": nav_cnt, "imageCount": img_cnt, "chapters": chapters[:60]}, ensure_ascii=False))'
  ].join("\n");
  const meta = await runInlinePythonJson2(pyCode, { path: safePath });
  return {
    fileName: path11.basename(safePath),
    path: safePath,
    sizeBytes: st.size,
    title: String(meta.title || ""),
    author: String(meta.author || ""),
    language: String(meta.language || ""),
    identifier: String(meta.identifier || ""),
    hasCoverImage: Boolean(meta.hasCoverImage),
    spineCount: Number(meta.spineCount || 0),
    navCount: Number(meta.navCount || 0),
    imageCount: Number(meta.imageCount || 0),
    chapters: Array.isArray(meta.chapters) ? meta.chapters : []
  };
}
function getSnapshotsDir(projectDir) {
  const hash = crypto2.createHash("sha1").update(path11.resolve(projectDir)).digest("hex").slice(0, 12);
  return path11.join(DATA_DIR, "snapshots", hash);
}
async function saveDraftSnapshot(params) {
  const resolved = path11.resolve(params.projectDir);
  const draftsDir = path11.join(resolved, "drafts");
  if (!await isDir(draftsDir)) {
    throw new Error(`\u672A\u627E\u5230 drafts/ \u76EE\u5F55: ${draftsDir}`);
  }
  let files;
  let scope = "all";
  if (params.targetFile && params.targetFile.trim()) {
    const base = path11.basename(params.targetFile.trim());
    assertInsideProject(resolved, path11.join("drafts", base));
    if (!await exists(path11.join(draftsDir, base))) {
      throw new Error(`\u627E\u4E0D\u5230\u7AE0\u8282\u6587\u4EF6: drafts/${base}`);
    }
    files = [base];
    scope = "single";
  } else {
    files = (await fs11.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
  }
  if (files.length === 0) {
    throw new Error("\u5F53\u524D\u6CA1\u6709\u53EF\u5FEB\u7167\u5907\u4EFD\u7684\u7AE0\u8282\u7A3F\u4EF6");
  }
  const contents = [];
  let totalChars = 0;
  for (const f of files) {
    const content = await fs11.readFile(path11.join(draftsDir, f), "utf8");
    totalChars += countEffectiveChars(content);
    contents.push({ file: f, content });
  }
  const id = `snap-${Date.now()}-${crypto2.randomBytes(2).toString("hex")}`;
  const createdAt = (/* @__PURE__ */ new Date()).toISOString();
  const record = {
    id,
    projectDir: resolved,
    createdAt,
    note: (params.note || "").trim() || (scope === "single" ? `\u5355\u7AE0\u5907\u4EFD (${files[0]})` : "\u5168\u4E66 drafts/ \u624B\u52A8\u5907\u4EFD"),
    scope,
    fileCount: contents.length,
    totalChars,
    files,
    contents
  };
  const snapDir = getSnapshotsDir(resolved);
  await fs11.mkdir(snapDir, { recursive: true });
  await fs11.writeFile(path11.join(snapDir, `${id}.json`), JSON.stringify(record, null, 2), "utf8");
  const allNames = (await fs11.readdir(snapDir)).filter((n) => n.endsWith(".json")).sort();
  if (allNames.length > 30) {
    for (const oldName of allNames.slice(0, allNames.length - 30)) {
      await fs11.unlink(path11.join(snapDir, oldName)).catch(() => void 0);
    }
  }
  return {
    id: record.id,
    createdAt: record.createdAt,
    note: record.note,
    scope: record.scope,
    fileCount: record.fileCount,
    totalChars: record.totalChars,
    files: record.files
  };
}
async function listDraftSnapshots(projectDir) {
  const resolved = path11.resolve(projectDir);
  const snapDir = getSnapshotsDir(resolved);
  if (!await isDir(snapDir)) return [];
  const names = (await fs11.readdir(snapDir)).filter((n) => n.endsWith(".json")).sort().reverse();
  const list = [];
  for (const name of names.slice(0, 30)) {
    try {
      const raw = await fs11.readFile(path11.join(snapDir, name), "utf8");
      const rec = JSON.parse(raw);
      list.push({
        id: rec.id,
        createdAt: rec.createdAt,
        note: rec.note,
        scope: rec.scope,
        fileCount: rec.fileCount,
        totalChars: rec.totalChars,
        files: rec.files
      });
    } catch {
    }
  }
  return list;
}
async function restoreDraftSnapshot(params) {
  const resolved = path11.resolve(params.projectDir);
  const snapDir = getSnapshotsDir(resolved);
  const safeId = path11.basename(params.snapshotId.trim()).replace(/\.json$/i, "");
  const snapPath = path11.join(snapDir, `${safeId}.json`);
  if (!await exists(snapPath)) {
    throw new Error(`\u627E\u4E0D\u5230\u6307\u5B9A\u5FEB\u7167: ${safeId}`);
  }
  const rec = JSON.parse(await fs11.readFile(snapPath, "utf8"));
  const guardSnap = await saveDraftSnapshot({
    projectDir: resolved,
    note: `\u56DE\u6EDA\u4FDD\u62A4\u81EA\u52A8\u5B58\u6863\uFF08\u6062\u590D\u81EA ${rec.note}\uFF09`,
    targetFile: rec.scope === "single" ? rec.files[0] : void 0
  }).catch(() => null);
  const restoredFiles = [];
  for (const item of rec.contents) {
    const safeTarget = assertInsideProject(resolved, path11.join("drafts", path11.basename(item.file)));
    await fs11.writeFile(safeTarget, item.content, "utf8");
    restoredFiles.push(path11.basename(item.file));
  }
  return {
    restoredCount: restoredFiles.length,
    restoredFiles,
    snapshotNote: rec.note,
    guardSnapshotId: guardSnap?.id
  };
}

// src/server/p7tools.ts
init_context();
import { spawn as spawn7 } from "node:child_process";
import fs12 from "node:fs/promises";
import path12 from "node:path";
init_utils();
async function runDeliveryPreflight(projectDir) {
  const resolved = path12.resolve(projectDir);
  if (!await isDir(resolved)) {
    throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  }
  const draftsDir = path12.join(resolved, "drafts");
  const items = [];
  const draftFiles = await isDir(draftsDir) ? (await fs12.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames) : [];
  const markerHits = [];
  const missingFigs = [];
  for (const cf of draftFiles) {
    const content = await fs12.readFile(path12.join(draftsDir, cf), "utf8").catch(() => "");
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (/\[待核实\]/.test(ln) || /【S-new-\d+】/.test(ln)) {
        if (markerHits.length < 12) markerHits.push(`${cf}:${i + 1}`);
      } else if (/\b(?:TODO|FIXME)\b/.test(ln) && markerHits.length < 12) {
        markerHits.push(`${cf}:${i + 1}(TODO)`);
      }
    }
    const imgRe = /!\[[^\]]*\]\(([^)]+)\)/g;
    let m;
    while ((m = imgRe.exec(content)) !== null) {
      const src = m[1].trim();
      const absImg = path12.isAbsolute(src) ? path12.resolve(src) : path12.resolve(draftsDir, src);
      if (!await exists(absImg) && missingFigs.length < 12) {
        missingFigs.push(`${cf} -> ${src}`);
      }
    }
  }
  items.push({
    id: "draft_exists",
    label: "\u6587\u7A3F\u6570\u91CF\u57FA\u7EBF",
    status: draftFiles.length > 0 ? "pass" : "fail",
    detail: draftFiles.length > 0 ? `\u5DF2\u5C31\u7EEA ${draftFiles.length} \u7BC7\u7AE0\u8282\u6587\u7A3F` : "drafts/ \u76EE\u5F55\u4E0B\u5C1A\u65E0\u7AE0\u8282\u6587\u7A3F"
  });
  items.push({
    id: "draft_markers",
    label: "\u4E34\u65F6\u6807\u8BB0\u96F6\u6B8B\u7559 ([\u5F85\u6838\u5B9E] / S-new)",
    status: markerHits.length === 0 ? "pass" : "fail",
    detail: markerHits.length === 0 ? "\u5168\u6587\u672A\u68C0\u6D4B\u5230 [\u5F85\u6838\u5B9E]\u3001\u3010S-new-N\u3011\u6216 TODO \u6B8B\u7559" : `\u53D1\u73B0 ${markerHits.length} \u5904\u672A\u6E05\u7406\u6807\u8BB0\uFF1A${markerHits.slice(0, 5).join("\u3001")}`
  });
  const audit = await auditProjectHealth(resolved);
  const badSources = audit.pendingOccurrences.length + audit.orphanCitations.length;
  items.push({
    id: "sources_integrity",
    label: "\u4E8B\u5B9E\u4FE1\u6E90\u95ED\u73AF (sources.txt)",
    status: audit.orphanCitations.length > 0 ? "fail" : audit.pendingOccurrences.length > 0 ? "warn" : "pass",
    detail: badSources === 0 ? "\u5168\u90E8\u6B63\u6587\u5F15\u7528\u6807\u7B7E\u5747\u53EF\u6EAF\u6E90\u4E14\u5DF2\u6838\u5B9E" : `\u60AC\u7A7A\u5F15\u7528 ${audit.orphanCitations.length} \u5904\uFF0C\u6B63\u6587\u4E2D\u547D\u4E2D\u300C\u5F85\u6838\u5B9E\u300D\u6765\u6E90 ${audit.pendingOccurrences.length} \u5904`
  });
  items.push({
    id: "fig_integrity",
    label: "\u6B63\u6587\u63D2\u56FE\u7269\u7406\u5B58\u5728",
    status: missingFigs.length === 0 ? "pass" : "fail",
    detail: missingFigs.length === 0 ? "\u6240\u6709\u7AE0\u8282\u5F15\u7528\u7684\u63D2\u56FE\u6587\u4EF6\u5747\u5B58\u5728\u4E8E\u78C1\u76D8" : `\u7F3A\u5931 ${missingFigs.length} \u5F20\u914D\u56FE\uFF1A${missingFigs.slice(0, 4).join("\uFF1B")}`
  });
  const bookMeta = await loadBookMeta(resolved);
  let partsMsg = "\u672A\u914D\u7F6E @part \u5206\u7F16\uFF08\u5C06\u6309\u5168\u4E66\u5355\u7F16\u5BFC\u51FA\uFF09";
  let partsStatus = "pass";
  if (bookMeta.parts && bookMeta.parts.length > 0) {
    const draftSet = new Set(draftFiles);
    const grouped = /* @__PURE__ */ new Set();
    const stale = [];
    for (const pt of bookMeta.parts) {
      for (const ch of pt.chapters) {
        grouped.add(ch);
        if (!draftSet.has(ch)) stale.push(ch);
      }
    }
    const ungrouped = draftFiles.filter((f) => !grouped.has(f));
    if (stale.length > 0 || ungrouped.length > 0) {
      partsStatus = "warn";
      partsMsg = `\u5206\u7F16\u914D\u7F6E\u5B58\u5728\u5DEE\u5F02\uFF1A\u5931\u6548\u5F15\u7528 ${stale.length} \u4E2A\uFF0C\u672A\u5F52\u7F16\u7AE0\u8282 ${ungrouped.length} \u7BC7`;
    } else {
      partsMsg = `\u5DF2\u914D\u7F6E ${bookMeta.parts.length} \u7F16\uFF0C\u5168\u90E8 ${draftFiles.length} \u7BC7\u7AE0\u8282\u5747\u5DF2\u5F52\u5C5E`;
    }
  }
  items.push({
    id: "parts_sync",
    label: "\u5206\u7F16\u6620\u5C04 (@part) \u5BF9\u9F50",
    status: partsStatus,
    detail: partsMsg
  });
  const reg = await getProjectRegistries(resolved);
  const blurb = await readBlurbPackage(resolved).catch(() => null);
  const hasCover = Boolean(reg.defaults.cover && await exists(reg.defaults.cover));
  const hasBlurb = Boolean(blurb?.exists && (blurb.blurb200 || blurb.blurb50));
  items.push({
    id: "cover_blurb",
    label: "\u5C01\u9762\u56FE\u4E0E\u5BA3\u53D1\u7B80\u4ECB (blurb.md)",
    status: hasCover && hasBlurb ? "pass" : "warn",
    detail: hasCover && hasBlurb ? `\u5DF2\u5C31\u7EEA\u6210\u54C1\u5C01\u9762\uFF08${path12.basename(reg.defaults.cover)}\uFF09\u4E0E blurb.md` : `${hasCover ? "\u5C01\u9762\u5DF2\u5C31\u7EEA" : "\u5C1A\u672A\u8BBE\u7F6E\u6210\u54C1\u5C01\u9762"}\uFF1B${hasBlurb ? "blurb.md \u5DF2\u586B\u5199" : "blurb.md \u5C1A\u672A\u751F\u6210/\u586B\u5199"}`
  });
  const checklist = bookMeta.reviewChecklist || {};
  const checkedCount = Object.values(checklist).filter(Boolean).length;
  items.push({
    id: "review_checklist",
    label: "Stage 5 \u5341\u4E8C\u9879\u4EBA\u5DE5\u590D\u6838",
    status: checkedCount >= 12 ? "pass" : "warn",
    detail: checkedCount >= 12 ? "\u5341\u4E8C\u9879\u4EBA\u5DE5\u590D\u6838\u5DF2\u5168\u90E8\u52FE\u9009\u5B8C\u6210 (12/12)" : `\u5DF2\u5B8C\u6210 ${checkedCount}/12 \u9879\u4EBA\u5DE5\u590D\u6838`
  });
  const failCount = items.filter((i) => i.status === "fail").length;
  const warnCount = items.filter((i) => i.status === "warn").length;
  return {
    passed: failCount === 0,
    failCount,
    warnCount,
    items,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function verifyDocxDeliverable(projectDir, filePath, expectStripped = true) {
  const resolved = path12.resolve(projectDir);
  const target = assertInsideProject(resolved, filePath);
  if (!await exists(target)) {
    throw new Error(`DOCX \u6587\u4EF6\u4E0D\u5B58\u5728: ${target}`);
  }
  const scriptPath = path12.join(PLUGIN_ROOT, "shared", "bin", "verify_docx.py");
  if (!await exists(scriptPath)) {
    throw new Error(`\u627E\u4E0D\u5230\u6821\u9A8C\u811A\u672C: ${scriptPath}`);
  }
  const pyCmd = await resolvePythonCommand();
  const args = [scriptPath, target, "--json"];
  const draftsDir = path12.join(resolved, "drafts");
  if (await isDir(draftsDir)) {
    args.push("--drafts", draftsDir);
  }
  if (expectStripped) {
    args.push("--expect-stripped");
  }
  const runRes = await new Promise((resolve) => {
    const child = spawn7(pyCmd, args, {
      cwd: resolved,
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
  });
  if (!runRes.stdout.trim()) {
    throw new Error(runRes.stderr || "DOCX \u9A8C\u6536\u811A\u672C\u672A\u8F93\u51FA\u6709\u6548\u7ED3\u679C");
  }
  return JSON.parse(runRes.stdout.trim());
}
async function testWordlistRules(params) {
  const resolved = path12.resolve(params.projectDir);
  if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
  const activeKinds = params.kinds?.length ? params.kinds : ["terms", "banned", "required", "ai_flavor", "jargon"];
  const readLines = async (fname) => {
    const p = path12.join(resolved, fname);
    if (!await exists(p)) return [];
    return (await fs12.readFile(p, "utf8")).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
  };
  const payload = {
    text: params.sampleText,
    terms: activeKinds.includes("terms") ? await readLines("terms.txt") : [],
    banned: activeKinds.includes("banned") ? await readLines("banned.txt") : [],
    required: activeKinds.includes("required") ? await readLines("required.txt") : [],
    ai_flavor: activeKinds.includes("ai_flavor") ? await readLines("ai_flavor.txt") : [],
    jargon: activeKinds.includes("jargon") ? await readLines("jargon.txt") : []
  };
  const pyCode = `
import json, re, sys
p = json.loads(sys.stdin.read())
txt = p["text"]
matches = []
req_warns = []

def scan_simple(kind, lines):
    for raw in lines:
        if raw.startswith("re:"):
            pat_s = raw[3:].strip()
            try:
                pat = re.compile(pat_s)
            except re.error:
                continue
            for m in pat.finditer(txt):
                if m.start() == m.end():
                    continue
                matches.append({
                    "kind": kind,
                    "rule": raw,
                    "matchedText": m.group(0),
                    "start": m.start(),
                    "end": m.end(),
                })
        else:
            start = 0
            while True:
                idx = txt.find(raw, start)
                if idx < 0:
                    break
                matches.append({
                    "kind": kind,
                    "rule": raw,
                    "matchedText": raw,
                    "start": idx,
                    "end": idx + len(raw),
                })
                start = idx + max(1, len(raw))

scan_simple("banned", p["banned"])
scan_simple("ai_flavor", p["ai_flavor"])
scan_simple("jargon", p["jargon"])

for raw in p["terms"]:
    if "=" not in raw:
        continue
    std, _, rest = raw.partition("=")
    std = std.strip()
    for alias in [a.strip() for a in rest.split(",") if a.strip()]:
        start = 0
        while True:
            idx = txt.find(alias, start)
            if idx < 0:
                break
            matches.append({
                "kind": "terms",
                "rule": raw,
                "matchedText": alias,
                "start": idx,
                "end": idx + len(alias),
                "suggestion": f"\u5EFA\u8BAE\u7EDF\u4E00\u4E3A\u300C{std}\u300D",
            })
            start = idx + max(1, len(alias))

for raw in p["required"]:
    if "|" not in raw:
        continue
    trig, _, reqs_s = raw.partition("|")
    trig = trig.strip()
    reqs = [r.strip() for r in reqs_s.split(",") if r.strip()]
    if not trig or not reqs:
        continue
    hit = False
    if trig.startswith("re:"):
        try:
            hit = bool(re.search(trig[3:].strip(), txt))
        except re.error:
            hit = False
    else:
        hit = trig in txt
    if hit and not any(r in txt for r in reqs):
        req_warns.append({"trigger": trig, "missingItems": reqs})

matches.sort(key=lambda x: (x["start"], x["end"]))
summary = {"terms": 0, "banned": 0, "ai_flavor": 0, "jargon": 0, "required": len(req_warns)}
for m in matches:
    summary[m["kind"]] = summary.get(m["kind"], 0) + 1
print(json.dumps({"matches": matches, "requiredWarnings": req_warns, "summary": summary}, ensure_ascii=False))
`;
  return runInlinePythonJson(pyCode, payload);
}
async function getChapterSections(projectDir, chapterPath) {
  const target = assertInsideProject(path12.resolve(projectDir), chapterPath);
  if (!await exists(target)) {
    throw new Error(`\u7AE0\u8282\u6587\u4EF6\u4E0D\u5B58\u5728: ${target}`);
  }
  const content = await fs12.readFile(target, "utf8");
  const lines = content.split(/\r?\n/);
  const sections = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{2,3})\s+(.+)$/);
    if (!m) continue;
    let preview = "";
    for (let j = i + 1; j < lines.length; j++) {
      const nxt = lines[j].trim();
      if (nxt && !nxt.startsWith("#")) {
        preview = nxt.slice(0, 48);
        break;
      }
      if (nxt.startsWith("#")) break;
    }
    sections.push({
      lineNo: i + 1,
      heading: `${m[1]} ${m[2].trim()}`,
      preview
    });
  }
  return {
    chapterPath: target,
    fileName: path12.basename(target),
    sections
  };
}
async function insertFigureToChapter(params) {
  const targetChapter = assertInsideProject(path12.resolve(params.projectDir), params.chapterPath);
  if (!await exists(targetChapter)) {
    throw new Error(`\u7AE0\u8282\u6587\u4EF6\u4E0D\u5B58\u5728: ${targetChapter}`);
  }
  const content = await fs12.readFile(targetChapter, "utf8");
  const cleanCaption = params.caption.replace(/[\[\]\r\n]/g, " ").trim();
  const cleanSrc = params.imageRelPath.replace(/\\/g, "/").trim();
  if (content.includes(`(${cleanSrc})`)) {
    throw new Error(`\u8BE5\u7AE0\u8282\u5DF2\u5F15\u7528\u56FE\u7247 ${cleanSrc}\uFF0C\u672A\u91CD\u590D\u63D2\u5165\u3002`);
  }
  const mdLine = `![${cleanCaption}](${cleanSrc})`;
  const mode = params.insertMode || "end";
  if (mode === "end" || !params.sectionLineNo || params.sectionLineNo < 1) {
    const snippet = `

${mdLine}
`;
    await fs12.writeFile(targetChapter, content.replace(/\s*$/, "") + snippet, "utf8");
    return { inserted: true, positionLabel: "\u7AE0\u8282\u672B\u5C3E", fileName: path12.basename(targetChapter) };
  }
  const lines = content.split(/\r?\n/);
  const headingIdx = Math.min(lines.length - 1, params.sectionLineNo - 1);
  let insertAt = headingIdx + 1;
  if (mode === "after_first_para") {
    let seenPara = false;
    let cursor = headingIdx + 1;
    while (cursor < lines.length) {
      const t = lines[cursor].trim();
      if (/^#{1,6}\s+/.test(t)) break;
      if (t) {
        seenPara = true;
      } else if (seenPara) {
        break;
      }
      cursor++;
    }
    insertAt = cursor;
  }
  const block = [];
  if (insertAt > 0 && lines[insertAt - 1].trim() !== "") block.push("");
  block.push(mdLine);
  if (insertAt < lines.length && lines[insertAt].trim() !== "") block.push("");
  lines.splice(insertAt, 0, ...block);
  await fs12.writeFile(targetChapter, lines.join("\n"), "utf8");
  return {
    inserted: true,
    positionLabel: mode === "after_heading" ? "\u5C0F\u8282\u6807\u9898\u4E0B\u65B9" : "\u5C0F\u8282\u9996\u6BB5\u4E4B\u540E",
    fileName: path12.basename(targetChapter)
  };
}

// src/server/tools/deliver.ts
init_utils();
function registerDeliverTools(server2) {
  server2.registerTool(
    "check_environment",
    {
      title: "\u68C0\u6D4B Stage 6 \u8FD0\u884C\u73AF\u5883\u4F9D\u8D56",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u68C0\u67E5 Python\u3001python-docx\u3001Pillow\u3001reportlab\u3001pypdf \u4E0E book-pdf-style \u662F\u5426\u5C31\u7EEA",
      inputSchema: { force: z2.boolean().optional() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ force }) => {
      const envStatus = await checkRuntimeEnvironment(Boolean(force));
      return {
        content: [
          {
            type: "text",
            text: envStatus.allReady ? `\u8FD0\u884C\u73AF\u5883\u5C31\u7EEA (${envStatus.pythonCmd} ${envStatus.pythonVersion})` : `\u7F3A\u5931\u4F9D\u8D56\uFF1A${envStatus.missingPackages.join(", ") || "book-pdf-style"}`
          }
        ],
        structuredContent: { envStatus }
      };
    }
  );
  server2.registerTool(
    "build_deliverable",
    {
      title: "\u6784\u5EFA Stage 6 \u4EA4\u4ED8\u7269",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4E00\u952E\u5BFC\u51FA DOCX / EPUB / \u7CBE\u88C5 HTML / \u94DC\u91D1\u6392\u7248 PDF \u5E76\u6267\u884C\u9A8C\u6536",
      inputSchema: {
        project_dir: z2.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84"),
        version: z2.enum(["v1", "v2"]).default("v2"),
        target: z2.enum(["docx", "epub", "html", "pdf_sample", "pdf", "all"]),
        title: z2.string().min(1),
        subtitle: z2.string().optional(),
        author: z2.string().optional(),
        slug: z2.string().optional(),
        file_prefix: z2.string().optional(),
        html_preset: z2.enum(["song", "magazine", "business", "warm"]).optional(),
        visual_theme: z2.enum(["copper", "business", "warm", "magazine"]).optional(),
        page_size: z2.enum(["a4", "b5", "16k"]).optional(),
        cover: z2.string().optional(),
        flyleaf_image: z2.string().optional(),
        flyleaf_image_base64: z2.string().optional(),
        flyleaf_image_name: z2.string().optional(),
        flyleaf_caption: z2.string().optional(),
        strip_cites: z2.boolean().optional(),
        regen_pdf_md: z2.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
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
        visualTheme: args.visual_theme,
        pageSize: args.page_size,
        cover: args.cover,
        flyleafImage: args.flyleaf_image,
        flyleafImageBase64: args.flyleaf_image_base64,
        flyleafImageName: args.flyleaf_image_name,
        flyleafCaption: args.flyleaf_caption,
        stripCites: args.strip_cites,
        regenPdfMd: args.regen_pdf_md
      });
      const okCount = result.steps.filter((s) => s.ok).length;
      return {
        content: [{ type: "text", text: `\u6784\u5EFA\u5B8C\u6210 (${args.target})\uFF1A${okCount}/${result.steps.length} \u6B65\u6210\u529F` }],
        structuredContent: { buildResult: result }
      };
    }
  );
  server2.registerTool(
    "run_delivery_preflight",
    {
      title: "\u6267\u884C Stage 6 \u53D1\u5E03\u524D\u8D77\u98DE\u4F53\u68C0",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u68C0\u67E5\u4E34\u65F6\u6807\u8BB0\u96F6\u6B8B\u7559\u3001\u4FE1\u6E90\u95ED\u73AF\u3001\u914D\u56FE\u7269\u7406\u5B58\u5728\u3001\u5206\u7F16\u5BF9\u9F50\u4E0E\u4EBA\u5DE5\u590D\u6838\u8FDB\u5EA6",
      inputSchema: { project_dir: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const preflight = await runDeliveryPreflight(project_dir);
      return {
        content: [
          {
            type: "text",
            text: preflight.passed ? `\u53D1\u5E03\u524D\u4F53\u68C0\u901A\u8FC7\uFF08\u8B66\u544A ${preflight.warnCount} \u9879\uFF09` : `\u53D1\u5E03\u524D\u4F53\u68C0\u53D1\u73B0 ${preflight.failCount} \u9879\u7EA2\u7EBF\u963B\u65AD\uFF0C${preflight.warnCount} \u9879\u8B66\u544A`
          }
        ],
        structuredContent: { preflight }
      };
    }
  );
  server2.registerTool(
    "verify_docx_deliverable",
    {
      title: "\u68C0\u89C6\u4E0E\u9A8C\u6536\u7EC8\u7A3F DOCX \u6587\u6863",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6821\u9A8C DOCX \u7AE0\u8282\u6807\u9898\u5BF9\u9F50\u3001\u5F15\u7528\u6807\u7B7E\u6E05\u9664\u3001\u8868\u683C\u4E0E\u5D4C\u5165\u5F0F\u63D2\u56FE\u6570\u91CF",
      inputSchema: {
        project_dir: z2.string(),
        file_path: z2.string(),
        expect_stripped: z2.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path, expect_stripped }) => {
      const docxInfo = await verifyDocxDeliverable(project_dir, file_path, expect_stripped ?? true);
      return {
        content: [{ type: "text", text: `DOCX \u9A8C\u6536${docxInfo.ok ? "\u901A\u8FC7" : "\u672A\u901A\u8FC7"}\uFF1A${docxInfo.fileName}` }],
        structuredContent: { docxInfo }
      };
    }
  );
  server2.registerTool(
    "generate_delivery_note",
    {
      title: "\u751F\u6210\u6216\u66F4\u65B0\u300A\u4EA4\u4ED8\u8BF4\u660E.md\u300B",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u91C7\u96C6\u771F\u5B9E\u5B57\u6570\u3001\u7AE0\u8282\u7EDF\u8BA1\u3001\u4EA4\u4ED8\u7269\u8DEF\u5F84\u3001HTML \u89C6\u89C9\u589E\u5F3A\u914D\u7F6E\u4E0E\u6B8B\u7559\u5F85\u6838\u5B9E\u9879\u751F\u6210\u4EA4\u4ED8\u8BF4\u660E",
      inputSchema: {
        project_dir: z2.string(),
        title: z2.string().optional(),
        author: z2.string().optional(),
        slug: z2.string().optional(),
        version_label: z2.string().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, title, author, slug, version_label }) => {
      const resolved = path13.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const overview = await buildProjectOverview(resolved);
      const reg = await getProjectRegistries(resolved);
      const bookMeta = await loadBookMeta(resolved);
      const finalTitle = (title || reg.defaults.title || overview.projectName).replace(/^[《「]|[》」]$/g, "").trim();
      const finalAuthor = (author || reg.defaults.author || "\u533F\u540D\u4F5C\u8005").trim();
      const finalSlug = (slug || reg.defaults.slug || path13.basename(resolved)).trim();
      const verLabel = (version_label || "v1.0").trim();
      const charList = overview.chapters.map((c) => c.chars);
      const minChars = charList.length > 0 ? Math.min(...charList) : 0;
      const maxChars = charList.length > 0 ? Math.max(...charList) : 0;
      const todoDetails = [];
      let partCount = 0;
      const draftsDir = path13.join(resolved, "drafts");
      if (await isDir(draftsDir)) {
        const files = (await fs13.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
        for (const f of files) {
          const txt = await fs13.readFile(path13.join(draftsDir, f), "utf8").catch(() => "");
          const firstLine = txt.split(/\r?\n/).find((l) => l.trim()) || "";
          if (/^#*\s*第[一二三四五六七八九十0-9]+编/.test(firstLine.trim())) partCount++;
          txt.split(/\r?\n/).forEach((ln, idx) => {
            if (ln.includes("[\u5F85\u6838\u5B9E]") && todoDetails.length < 20) {
              todoDetails.push(`${f}:${idx + 1} ${ln.trim().slice(0, 60)}`);
            }
          });
        }
      }
      const fmtSize = (b) => {
        if (b === void 0) return "";
        if (b < 1024) return `${b} B`;
        if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
        return `${(b / (1024 * 1024)).toFixed(2)} MB`;
      };
      const delivParts = overview.deliverables.filter((d) => d.exists && d.kind !== "pdf_md").map((d) => `${d.label}\uFF08\`${d.fileName}\`\uFF0C${fmtSize(d.sizeBytes)}\uFF09`);
      const htmlInfo = overview.deliverables.find((d) => d.kind === "html");
      const htmlTitleSlug = slug || "book-" + crypto3.createHash("md5").update(finalTitle, "utf8").digest("hex").slice(0, 8);
      const storageKey = `ebook-${htmlTitleSlug}-v1`;
      const hasFlyleaf = Boolean(reg.defaults.flyleafImage || bookMeta.flyleafImage);
      const cnNotePath = path13.join(resolved, "\u4EA4\u4ED8\u8BF4\u660E.md");
      const enNotePath = path13.join(resolved, "delivery-note.md");
      const notePath = await exists(enNotePath) && !await exists(cnNotePath) ? enNotePath : cnNotePath;
      const noteDisplayName = path13.basename(notePath);
      const prevFields = {};
      if (await exists(notePath)) {
        const oldRaw = await fs13.readFile(notePath, "utf8");
        for (const line of oldRaw.split(/\r?\n/)) {
          const m = line.match(/^[-*]\s*(?:\*\*|)?(出版配套包|审稿结论|变更日志|建议)(?:\*\*|)?[：:]\s*(.+)$/);
          if (m && m[2].trim()) prevFields[m[1]] = m[2].trim();
        }
      }
      const blurbMatch = (await fs13.readdir(resolved).catch(() => [])).find((f) => /^(?:blurb|简介).*\.md$/i.test(f));
      const reviewMatch = (await fs13.readdir(resolved).catch(() => [])).find((f) => /审稿报告|review/i.test(f));
      const blurbPkg = await readBlurbPackage(resolved).catch(() => null);
      const hasRichBlurb = Boolean(blurbPkg?.exists && (blurbPkg.blurb200 || blurbPkg.blurb50));
      const prevBlurbVal = prevFields["\u51FA\u7248\u914D\u5957\u5305"] && !/待补充/.test(prevFields["\u51FA\u7248\u914D\u5957\u5305"]) ? prevFields["\u51FA\u7248\u914D\u5957\u5305"] : "";
      const noteContent = [
        `# \u4EA4\u4ED8\u8BF4\u660E`,
        ``,
        `- \u4E66\u540D\uFF1A\u300A${finalTitle}\u300B`,
        `- \u4F5C\u8005\u7F72\u540D\uFF1A${finalAuthor}`,
        `- \u7248\u672C\u53F7\uFF1A${verLabel}`,
        `- \u603B\u5B57\u6570\uFF1A${overview.stats.totalChars.toLocaleString("zh-CN")} \u5B57 / \u7AE0\u8282\u6570\uFF1A${overview.stats.chapterCount} \u7BC7 / \u5355\u7AE0\u5B57\u6570\u533A\u95F4\uFF1A${minChars.toLocaleString("zh-CN")}\u2013${maxChars.toLocaleString("zh-CN")} \u5B57`,
        `- \u4EA4\u4ED8\u6587\u4EF6\uFF1A${delivParts.length > 0 ? delivParts.join("\u3001") + ` + \u672C\u8BF4\u660E\uFF08\`${noteDisplayName}\`\uFF09` : "\u5C1A\u672A\u68C0\u6D4B\u5230\u5DF2\u6784\u5EFA\u4EA4\u4ED8\u4EA7\u7269\uFF0C\u8BF7\u5148\u5728 Stage 6 \u6784\u5EFA\u540E\u5237\u65B0"}`,
        `- \u51FA\u7248\u914D\u5957\u5305\uFF1A${prevBlurbVal || (hasRichBlurb ? `\u5DF2\u9644 \`blurb.md\`\uFF08\u542B 200 \u5B57\u7248 / 50 \u5B57\u7248 / \u4F5C\u8005\u7B80\u4ECB\uFF09` : blurbMatch ? `\u5DF2\u9644 \`${blurbMatch}\`` : "\u5F85\u8865\u5145\uFF08\u53EF\u5728 Stage 6 \u914D\u5957\u7B80\u4ECB\u4E2D\u586B\u5199\u6216\u7531 AI \u751F\u6210\uFF09")}`,
        `- \u5BA1\u7A3F\u62A5\u544A\uFF1A${reviewMatch ? `\`${reviewMatch}\`` : "\u5F85\u8865\u5145"}`,
        `- \u7F16\u8F91\u6807\u8BB0\u5DF2\u6E05\u9664\uFF1A\u7EC8\u7A3F DOCX / PDF / EPUB / HTML \u5747\u5E94\u4EE5 \`--strip-cites\` \u6784\u5EFA\uFF0C\u786E\u4FDD\u6B63\u6587\u65E0 \`\u3010S001\u3011\`/\`\u3010S-new-N\u3011\` \u6B8B\u7559\u3002`,
        `- \u5BA1\u7A3F\u7ED3\u8BBA\uFF1A${prevFields["\u5BA1\u7A3F\u7ED3\u8BBA"] || `\u5F53\u524D\u5171 ${overview.stats.chapterCount} \u7BC7\u521D\u7A3F\uFF08${overview.stats.figCount} \u5F20\u914D\u56FE\u8D44\u6E90\uFF0C${overview.wordlists.sources.verified}/${overview.wordlists.sources.total} \u6761\u6765\u6E90\u5DF2\u6838\u5B9E\uFF09\uFF1B\u8BF7\u786E\u8BA4\u811A\u672C\u68C0\u67E5 ERROR \u5DF2\u6E05\u96F6\u4E14\u4EBA\u5DE5\u5341\u4E8C\u9879\u590D\u6838\u901A\u8FC7\u3002`}`,
        `- \u5F85\u786E\u8BA4\u4E8B\u9879\uFF1A${todoDetails.length > 0 ? `\u5171 ${todoDetails.length} \u5904\u6B8B\u7559 [\u5F85\u6838\u5B9E]\uFF1A` + todoDetails.join("\uFF1B") : "\u65E0\uFF08\u5168\u6587\u672A\u68C0\u6D4B\u5230 [\u5F85\u6838\u5B9E] \u6807\u8BB0\uFF09"}`,
        `- \u53D8\u66F4\u65E5\u5FD7\uFF1A${prevFields["\u53D8\u66F4\u65E5\u5FD7"] || `${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)} \u7531\u521B\u4F5C\u5DE5\u574A\u751F\u6210 ${verLabel} \u4EA4\u4ED8\u8BF4\u660E`}`,
        `- \u5EFA\u8BAE\uFF1A${prevFields["\u5EFA\u8BAE"] || "\u6B63\u5F0F\u51FA\u7248\u6216\u5BF9\u5916\u53D1\u5E03\u524D\uFF0C\u5EFA\u8BAE\u7ED3\u5408\u5B9E\u9645\u9886\u57DF\u8FDB\u884C\u6700\u7EC8\u4EBA\u5DE5\u901A\u8BFB\u4E0E\u5408\u89C4\u590D\u6838\u3002"}`,
        `- \u7CBE\u88C5 HTML \u7535\u5B50\u4E66\uFF1A${htmlInfo?.exists ? `\`${htmlInfo.fileName}\`\uFF08${fmtSize(htmlInfo.sizeBytes)}\uFF09` : "\u5C1A\u672A\u751F\u6210"}\uFF1B\u7AE0\u8282\u89E3\u6790\u7EDF\u8BA1\uFF1A${overview.stats.chapterCount} \u7BC7 / \u5206\u7F16 ${partCount} \u7F16 / ${overview.stats.totalChars.toLocaleString("zh-CN")} \u5B57\uFF1B\u4E13\u5C5E \`localStorage\` \u952E\uFF1A\`${storageKey}\`\uFF08\u6216\u4EE5 slug \`${finalSlug}\` \u4E3A\u51C6\uFF09\uFF1B\u6249\u9875\u5F15\u5BFC\u5F39\u7A97\uFF1A${hasFlyleaf ? "\u5DF2\u914D\u7F6E\u81EA\u5B9A\u4E49\u5F15\u5BFC\u56FE" : "\u672A\u914D\u7F6E\uFF08\u65E0\u5F00\u5C4F\u5F39\u7A97\uFF09"}\u3002`,
        ``
      ].join("\n");
      await fs13.writeFile(notePath, noteContent, "utf8");
      const nextOverview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u751F\u6210\u5E76\u4FDD\u5B58\u300A${noteDisplayName}\u300B` }],
        structuredContent: {
          notePath,
          content: noteContent,
          activeProject: nextOverview,
          deliverables: nextOverview.deliverables
        }
      };
    }
  );
  server2.registerTool(
    "read_html_preview",
    {
      title: "\u8BFB\u53D6\u7CBE\u88C5 HTML \u7535\u5B50\u4E66\u7528\u4E8E\u8BD5\u8BFB\u5668\u9884\u89C8",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6 Stage 6 \u751F\u6210\u7684\u7CBE\u88C5 HTML \u7535\u5B50\u4E66\u6587\u4EF6\u5185\u5BB9\uFF08\u4E0A\u9650 25 MB\uFF09",
      inputSchema: { project_dir: z2.string(), file_path: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path }) => {
      const resolved = path13.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const data = await readHtmlPreview(resolved, file_path);
      return {
        content: [{ type: "text", text: `\u5DF2\u52A0\u8F7D\u7535\u5B50\u4E66\u9884\u89C8 ${data.fileName}` }],
        structuredContent: data
      };
    }
  );
  server2.registerTool(
    "read_blurb",
    {
      title: "\u8BFB\u53D6\u56FE\u4E66\u914D\u5957\u7B80\u4ECB (blurb.md)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6 200 \u5B57\u7248\u5185\u5BB9\u7B80\u4ECB\u300150 \u5B57\u7248\u4E00\u53E5\u8BDD\u5356\u70B9\u4E0E 100 \u5B57\u5185\u4F5C\u8005\u7B80\u4ECB",
      inputSchema: { project_dir: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const pkg = await readBlurbPackage(project_dir);
      return {
        content: [{ type: "text", text: pkg.exists ? "\u5DF2\u8BFB\u53D6 blurb.md" : "\u5C1A\u672A\u521B\u5EFA blurb.md" }],
        structuredContent: { blurb: pkg }
      };
    }
  );
  server2.registerTool(
    "save_blurb",
    {
      title: "\u4FDD\u5B58\u56FE\u4E66\u914D\u5957\u7B80\u4ECB (blurb.md)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4FDD\u5B58 200 \u5B57\u7248 / 50 \u5B57\u7248\u5185\u5BB9\u7B80\u4ECB\u4E0E\u4F5C\u8005\u7B80\u4ECB\u81F3 blurb.md",
      inputSchema: {
        project_dir: z2.string(),
        blurb200: z2.string(),
        blurb50: z2.string(),
        author_bio100: z2.string()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, blurb200, blurb50, author_bio100 }) => {
      const pkg = await saveBlurbPackage({
        projectDir: project_dir,
        blurb200,
        blurb50,
        authorBio100: author_bio100
      });
      const overview = await buildProjectOverview(path13.resolve(project_dir));
      return {
        content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u914D\u5957\u7B80\u4ECB\u81F3 blurb.md" }],
        structuredContent: { blurb: pkg, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "export_project_archive",
    {
      title: "\u4E00\u952E\u6253\u5305\u5168\u4E66\u5F52\u6863 (.zip)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u539F\u7A3F\u3001\u7B80\u62A5\u3001\u8BCD\u8868\u3001\u5927\u7EB2\u3001\u7B80\u4ECB\u4E0E\u5DF2\u751F\u6210\u4EA4\u4ED8\u7269\u6253\u5305\u4E3A\u6839\u76EE\u5F55 zip \u538B\u7F29\u5305",
      inputSchema: { project_dir: z2.string(), file_prefix: z2.string().optional() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_prefix }) => {
      const archive = await exportProjectArchive(project_dir, file_prefix);
      return {
        content: [{ type: "text", text: `\u5DF2\u5BFC\u51FA\u5F52\u6863\u538B\u7F29\u5305\uFF1A${archive.fileName}\uFF08\u5171 ${archive.fileCount} \u4E2A\u6587\u4EF6\uFF09` }],
        structuredContent: { archive }
      };
    }
  );
  server2.registerTool(
    "export_merged_markdown",
    {
      title: "\u5BFC\u51FA\u5168\u4E66\u5408\u5E76\u7EAF\u6587\u7A3F (.md)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6309\u6807\u51C6\u7AE0\u8282\u987A\u5E8F\u5408\u5E76 drafts/ \u4E3A\u5355\u4E00\u7EAF\u51C0 Markdown \u7A3F\u4EF6\uFF0C\u65B9\u4FBF\u6295\u7A3F\u4E0E\u5B57\u6570\u590D\u6838",
      inputSchema: {
        project_dir: z2.string(),
        file_prefix: z2.string().optional(),
        strip_cites: z2.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_prefix, strip_cites }) => {
      const res = await exportMergedMarkdown({
        projectDir: project_dir,
        filePrefix: file_prefix,
        stripCites: strip_cites
      });
      return {
        content: [{ type: "text", text: `\u5DF2\u5BFC\u51FA\u5168\u6587\u5408\u7A3F\uFF1A${res.fileName}\uFF08${res.chapterCount} \u7AE0\uFF0C${res.charCount} \u5B57\uFF09` }],
        structuredContent: { merged: res }
      };
    }
  );
  server2.registerTool(
    "export_sample_bundle",
    {
      title: "\u5BFC\u51FA\u524D N \u7AE0\u63A8\u5E7F\u8BD5\u8BFB\u6837\u672C (HTML + EPUB)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u751F\u6210\u524D N \u7AE0\u7684\u8F7B\u91CF\u8BD5\u8BFB\u6837\u7AE0 HTML \u4E0E EPUB\uFF0C\u4FDD\u7559\u5F53\u524D\u4E3B\u9898\u914D\u8272",
      inputSchema: {
        project_dir: z2.string(),
        version: z2.enum(["v1", "v2"]).default("v2"),
        title: z2.string().min(1),
        subtitle: z2.string().optional(),
        author: z2.string().optional(),
        file_prefix: z2.string().optional(),
        visual_theme: z2.enum(["copper", "business", "warm", "magazine"]).optional(),
        sample_chapters: z2.number().int().min(1).max(10).optional(),
        strip_cites: z2.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async (args) => {
      const bundle = await exportSampleBundle({
        projectDir: args.project_dir,
        version: args.version,
        title: args.title,
        subtitle: args.subtitle,
        author: args.author,
        filePrefix: args.file_prefix,
        visualTheme: args.visual_theme,
        sampleChapters: args.sample_chapters,
        stripCites: args.strip_cites
      });
      return {
        content: [{ type: "text", text: `\u5DF2\u751F\u6210\u524D ${bundle.sampleChapters} \u7AE0\u63A8\u5E7F\u8BD5\u8BFB\u6837\u672C\uFF08HTML + EPUB\uFF09` }],
        structuredContent: { sampleBundle: bundle }
      };
    }
  );
  server2.registerTool(
    "inspect_pdf_deliverable",
    {
      title: "\u68C0\u89C6\u4E0E\u9884\u89C8 Stage 6 PDF \u4EA4\u4ED8\u7269",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u89E3\u6790 PDF \u9875\u6570\u3001\u5F00\u672C\u3001\u76EE\u5F55\u5927\u7EB2\u3001\u8DF3\u8F6C\u94FE\u63A5\u3001\u5185\u5D4C\u5B57\u4F53\u5E76\u8FD4\u56DE\u9884\u89C8 Data URL",
      inputSchema: { project_dir: z2.string(), file_path: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path }) => {
      const info = await inspectPdfDeliverable(project_dir, file_path);
      return {
        content: [{ type: "text", text: `\u5DF2\u89E3\u6790 PDF\uFF1A${info.fileName}\uFF08${info.pageCount} \u9875\uFF09` }],
        structuredContent: { pdfInfo: info }
      };
    }
  );
  server2.registerTool(
    "inspect_epub_deliverable",
    {
      title: "\u68C0\u89C6 Stage 6 EPUB \u7ED3\u6784\u5B8C\u6574\u6027",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u89E3\u6790 EPUB \u5143\u6570\u636E\u3001Spine \u7AE0\u8282\u5217\u8868\u3001TOC \u5BFC\u822A\u6570\u4E0E\u5C01\u9762/\u56FE\u7247\u8D44\u6E90\u7EDF\u8BA1",
      inputSchema: { project_dir: z2.string(), file_path: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path }) => {
      const info = await inspectEpubDeliverable(project_dir, file_path);
      return {
        content: [{ type: "text", text: `\u5DF2\u89E3\u6790 EPUB\uFF1A${info.fileName}\uFF08Spine ${info.spineCount} \u7BC7\uFF09` }],
        structuredContent: { epubInfo: info }
      };
    }
  );
  server2.registerTool(
    "generate_promo_kit",
    {
      title: "\u751F\u6210\u65B0\u4E66\u5BA3\u53D1\u7269\u6599\u5957\u4EF6 (promo-kit.md)",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6C47\u603B blurb.md\u3001\u7AE0\u8282\u76EE\u5F55\u4E0E\u4E66\u540D\u5143\u6570\u636E\u751F\u6210\u8170\u5C01/\u8BE6\u60C5\u9875/\u670B\u53CB\u5708/\u53E3\u64AD\u5F00\u573A\u767D\u7269\u6599",
      inputSchema: { project_dir: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const res = await generatePromoKit(project_dir);
      return {
        content: [{ type: "text", text: `\u5DF2\u751F\u6210\u5BA3\u53D1\u7269\u6599\u5957\u4EF6\uFF1A${res.fileName}` }],
        structuredContent: { promoKit: res }
      };
    }
  );
  server2.registerTool(
    "scan_derivative_assets",
    {
      title: "\u626B\u63CF\u53E3\u64AD\u9010\u5B57\u7A3F\u4E0E\u5BA3\u53D1\u884D\u751F\u8D44\u4EA7",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u7EDF\u8BA1 exports/oral-scripts/*.md \u9884\u4F30\u914D\u97F3\u65F6\u957F\u3001exports/promo/*.png \u5361\u7247\u4E0E promo-kit.md",
      inputSchema: { project_dir: z2.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const assets = await scanDerivativeAssets(project_dir);
      return {
        content: [
          {
            type: "text",
            text: `\u884D\u751F\u8D44\u4EA7\u626B\u63CF\u5B8C\u6210\uFF1A\u53E3\u64AD\u9010\u5B57\u7A3F ${assets.oralScripts.length} \u7BC7\uFF0C\u91D1\u53E5\u5361\u7247 ${assets.promoCards.length} \u5F20`
          }
        ],
        structuredContent: { assets }
      };
    }
  );
  server2.registerTool(
    "verify_ebook_deliverable",
    {
      title: "\u68C0\u89C6\u4E0E\u9A8C\u6536 EPUB / \u7CBE\u88C5 HTML \u7535\u5B50\u4E66",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6821\u9A8C EPUB3/HTML \u7AE0\u8282\u6570\u5BF9\u9F50\u3001\u79BB\u7EBF\u5B8C\u6574\u6027\u4E0E\u96F6\u5185\u90E8\u5F15\u7528\u6807\u7B7E\u6CC4\u9732",
      inputSchema: {
        project_dir: z2.string(),
        file_path: z2.string(),
        expect_stripped: z2.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path, expect_stripped }) => {
      const ebookInfo = await verifyEbookDeliverable(project_dir, file_path, expect_stripped ?? true);
      return {
        content: [{ type: "text", text: `\u7535\u5B50\u4E66\u9A8C\u6536${ebookInfo.ok ? "\u901A\u8FC7" : "\u672A\u901A\u8FC7"}\uFF1A${ebookInfo.fileName}` }],
        structuredContent: { ebookInfo }
      };
    }
  );
}

// src/server/tools/files.ts
import fs14 from "node:fs/promises";
import path14 from "node:path";
import { z as z3 } from "zod";
init_utils();
function registerFileTools(server2) {
  server2.registerTool(
    "read_project_file",
    {
      title: "\u8BFB\u53D6\u9879\u76EE\u6587\u672C\u6587\u4EF6",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6\u5F53\u524D\u4E66\u7C4D\u9879\u76EE\u5185\u6307\u5B9A\u6587\u672C\u6587\u4EF6\u7528\u4E8E\u5185\u5D4C\u9884\u89C8\u6216\u7F16\u8F91",
      inputSchema: { project_dir: z3.string(), file_path: z3.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path }) => {
      const resolvedRoot = path14.resolve(project_dir);
      const target = assertInsideProject(resolvedRoot, file_path);
      const fileExists = await exists(target);
      let content = "";
      if (fileExists) {
        const st = await fs14.stat(target);
        if (st.size > 1024 * 1024) {
          throw new Error(`\u6587\u4EF6\u8D85\u8FC7 1 MB\uFF0C\u8BF7\u5728\u5916\u90E8\u7F16\u8F91\u5668\u4E2D\u6253\u5F00\uFF1A${target}`);
        }
        content = await fs14.readFile(target, "utf8");
      }
      return {
        content: [{ type: "text", text: `\u5DF2\u8BFB\u53D6 ${path14.relative(resolvedRoot, target)}` }],
        structuredContent: {
          filePath: target,
          relPath: path14.relative(resolvedRoot, target).replace(/\\/g, "/"),
          exists: fileExists,
          content
        }
      };
    }
  );
  server2.registerTool(
    "save_project_file",
    {
      title: "\u4FDD\u5B58\u9879\u76EE\u6587\u672C\u6587\u4EF6",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u628A\u5DE5\u4F5C\u53F0\u7F16\u8F91\u7684\u5185\u5BB9\u5199\u56DE\u5F53\u524D\u4E66\u7C4D\u9879\u76EE\u5185\u7684\u6587\u4EF6",
      inputSchema: { project_dir: z3.string(), file_path: z3.string(), content: z3.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_path, content }) => {
      const resolvedRoot = path14.resolve(project_dir);
      const target = assertInsideProject(resolvedRoot, file_path);
      await fs14.mkdir(path14.dirname(target), { recursive: true });
      await fs14.writeFile(target, content, "utf8");
      return {
        content: [{ type: "text", text: `\u5DF2\u4FDD\u5B58 ${path14.relative(resolvedRoot, target)}` }],
        structuredContent: {
          saved: true,
          filePath: target,
          relPath: path14.relative(resolvedRoot, target).replace(/\\/g, "/")
        }
      };
    }
  );
  server2.registerTool(
    "create_chapter_scaffold",
    {
      title: "\u521B\u5EFA\u7AE0\u8282\u53CA\u5199\u4F5C\u7B80\u62A5\u9AA8\u67B6",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6309\u89C4\u8303\u547D\u540D\u5728 drafts/ \u4E0E briefs/ \u521B\u5EFA\u7F3A\u5931\u7AE0\u8282\u9AA8\u67B6\u6587\u4EF6",
      inputSchema: {
        project_dir: z3.string(),
        items: z3.array(
          z3.object({
            fileName: z3.string().optional(),
            title: z3.string().min(1),
            targetChars: z3.number().optional(),
            createBrief: z3.boolean().optional()
          })
        )
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, items }) => {
      const res = await createChapterScaffold({ projectDir: project_dir, items });
      const overview = await buildProjectOverview(path14.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u751F\u6210 ${res.createdFiles.length} \u4E2A\u9AA8\u67B6\u6587\u4EF6` }],
        structuredContent: { scaffold: res, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "rename_chapter_file",
    {
      title: "\u5B89\u5168\u91CD\u547D\u540D\u7AE0\u8282\u6587\u4EF6\u540D\u5E76\u540C\u6B65\u5206\u7F16\u6620\u5C04",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u91CD\u547D\u540D drafts/ \u4E0B\u7AE0\u8282\uFF08\u53CA\u540C\u540D\u7B80\u62A5\uFF09\u5E76\u81EA\u52A8\u66F4\u65B0 book-meta.json \u7684 parts",
      inputSchema: {
        project_dir: z3.string(),
        old_file_name: z3.string().min(1),
        new_file_name: z3.string().min(1)
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, old_file_name, new_file_name }) => {
      const res = await renameChapterFile({
        projectDir: project_dir,
        oldFileName: old_file_name,
        newFileName: new_file_name
      });
      const overview = await buildProjectOverview(path14.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u5C06 ${res.oldFileName} \u91CD\u547D\u540D\u4E3A ${res.newFileName}` }],
        structuredContent: { renameResult: res, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "reorder_chapters",
    {
      title: "\u5B89\u5168\u8C03\u5E8F\u5E76\u91CD\u7F16\u53F7\u7AE0\u8282\u6587\u4EF6",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6309\u65B0\u987A\u5E8F\u4E24\u9636\u6BB5\u91CD\u547D\u540D drafts/ \u4E0E briefs/\uFF0C\u5E76\u540C\u6B65\u66F4\u65B0 book-meta.json \u7684 parts \u5206\u7F16",
      inputSchema: { project_dir: z3.string(), ordered_files: z3.array(z3.string()) },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, ordered_files }) => {
      const res = await reorderChapters({ projectDir: project_dir, orderedFiles: ordered_files });
      const overview = await buildProjectOverview(path14.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u5B8C\u6210\u7AE0\u8282\u8C03\u5E8F\uFF1A\u5171\u66F4\u65B0 ${res.renamedCount} \u4E2A\u6587\u4EF6\u524D\u7F00` }],
        structuredContent: { reorderResult: res, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "search_project_text",
    {
      title: "\u5168\u4E66\u8DE8\u6587\u4EF6\u6781\u901F\u5168\u6587\u68C0\u7D22",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728 drafts/\u3001briefs/ \u4E0E\u6839\u76EE\u5F55\u6587\u6863\u4E2D\u68C0\u7D22\u5173\u952E\u8BCD\u6216\u6B63\u5219",
      inputSchema: {
        project_dir: z3.string(),
        query: z3.string().min(1),
        is_regex: z3.boolean().optional(),
        case_sensitive: z3.boolean().optional(),
        scope: z3.enum(["all", "drafts", "briefs", "root"]).optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async (args) => {
      const res = await searchProjectText({
        projectDir: args.project_dir,
        query: args.query,
        isRegex: args.is_regex,
        caseSensitive: args.case_sensitive,
        scope: args.scope
      });
      return {
        content: [{ type: "text", text: `\u5171\u627E\u5230 ${res.totalMatches} \u6761\u5339\u914D` }],
        structuredContent: res
      };
    }
  );
  server2.registerTool(
    "save_draft_snapshot",
    {
      title: "\u4FDD\u5B58\u5168\u4E66\u6216\u5355\u7AE0\u8349\u7A3F\u5FEB\u7167",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06 drafts/ \u5185\u5BB9\u5907\u4EFD\u81F3\u6301\u4E45\u5316\u5FEB\u7167\u533A\uFF0C\u652F\u6301\u5907\u6CE8\u4E0E\u56DE\u6EDA",
      inputSchema: { project_dir: z3.string(), note: z3.string().optional(), target_file: z3.string().optional() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, note, target_file }) => {
      const snap = await saveDraftSnapshot({ projectDir: project_dir, note, targetFile: target_file });
      return {
        content: [{ type: "text", text: `\u5DF2\u521B\u5EFA\u8349\u7A3F\u5FEB\u7167\uFF1A${snap.note}\uFF08${snap.fileCount} \u7BC7\uFF0C${snap.totalChars} \u5B57\uFF09` }],
        structuredContent: { snapshot: snap }
      };
    }
  );
  server2.registerTool(
    "list_draft_snapshots",
    {
      title: "\u83B7\u53D6\u9879\u76EE\u5386\u53F2\u8349\u7A3F\u5FEB\u7167\u5217\u8868",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5217\u51FA\u5F53\u524D\u9879\u76EE\u5DF2\u4FDD\u5B58\u7684\u5168\u90E8\u8349\u7A3F\u5907\u4EFD\u5FEB\u7167",
      inputSchema: { project_dir: z3.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const snapshots = await listDraftSnapshots(project_dir);
      return {
        content: [{ type: "text", text: `\u5171\u627E\u5230 ${snapshots.length} \u4EFD\u5386\u53F2\u5FEB\u7167` }],
        structuredContent: { snapshots }
      };
    }
  );
  server2.registerTool(
    "restore_draft_snapshot",
    {
      title: "\u6062\u590D\u5230\u5386\u53F2\u8349\u7A3F\u5FEB\u7167\uFF08\u542B\u81EA\u52A8\u56DE\u6EDA\u4FDD\u62A4\uFF09",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u81EA\u52A8\u5907\u4EFD\u5F53\u524D\u72B6\u6001\u540E\uFF0C\u5C06 drafts/ \u6062\u590D\u4E3A\u6307\u5B9A\u5FEB\u7167\u5185\u5BB9",
      inputSchema: { project_dir: z3.string(), snapshot_id: z3.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, snapshot_id }) => {
      const res = await restoreDraftSnapshot({ projectDir: project_dir, snapshotId: snapshot_id });
      const overview = await buildProjectOverview(path14.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u4ECE\u5FEB\u7167\u6062\u590D ${res.restoredCount} \u4E2A\u7AE0\u8282\u6587\u4EF6` }],
        structuredContent: { restoreResult: res, activeProject: overview }
      };
    }
  );
}

// src/server/tools/projects.ts
init_context();
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import fs15 from "node:fs/promises";
import path15 from "node:path";
import { z as z4 } from "zod";
init_utils();
function registerProjectTools(server2) {
  registerAppTool(
    server2,
    "open_studio",
    {
      title: "\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A",
      description: "\u6253\u5F00\u975E\u865A\u6784\u7545\u9500\u4E66\u521B\u4F5C\u5DE5\u574A\u53EF\u89C6\u5316\u9762\u677F\uFF0C\u67E5\u770B\u9636\u6BB5\u8FDB\u5EA6\u3001\u7AE0\u8282\u5B57\u6570\u4E0E\u5BA1\u7A3F\u72B6\u6001",
      inputSchema: {
        project_dir: z4.string().optional().describe("\u53EF\u9009\uFF1A\u4E66\u7C4D\u9879\u76EE\u6839\u76EE\u5F55\u8DEF\u5F84"),
        workspace_dirs: z4.array(z4.string()).optional().describe("\u53EF\u9009\uFF1A\u989D\u5916\u626B\u63CF\u7684\u5DE5\u4F5C\u533A\u76EE\u5F55\u5217\u8868"),
        version: z4.enum(["v1", "v2"]).optional().describe("\u53EF\u9009\uFF1A\u9ED8\u8BA4\u4F7F\u7528\u7684\u6280\u80FD\u7248\u672C v1 \u6216 v2")
      },
      _meta: {
        ui: { resourceUri: APP_URI },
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
      const isFreshEmpty = Boolean(recent.freshStart && !project_dir);
      const discovered = isFreshEmpty ? [] : await scanProjects(workspace_dirs ?? []);
      let activeVersion = version ?? recent.preferredVersion ?? "v2";
      let targetDir = project_dir ? path15.resolve(project_dir) : void 0;
      if (!isFreshEmpty && !targetDir && recent.lastProjectDir && await isBookProjectDir(recent.lastProjectDir)) {
        targetDir = recent.lastProjectDir;
      }
      if (!isFreshEmpty && !targetDir && discovered.length > 0) {
        targetDir = discovered[0].path;
      }
      let overview = null;
      let loadError = null;
      if (targetDir) {
        try {
          overview = await buildProjectOverview(targetDir);
          if (!version && overview.lockedVersion) {
            activeVersion = overview.lockedVersion;
          }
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
  server2.registerTool(
    "scan_projects",
    {
      title: "\u626B\u63CF\u4E66\u7C4D\u9879\u76EE",
      description: "\u626B\u63CF\u6307\u5B9A\u5DE5\u4F5C\u533A\u6216\u9ED8\u8BA4\u76EE\u5F55\u4E0B\u7684\u975E\u865A\u6784\u7545\u9500\u4E66\u9879\u76EE",
      inputSchema: {
        workspace_dirs: z4.array(z4.string()).optional().describe("\u5F85\u626B\u63CF\u7684\u76EE\u5F55\u5217\u8868")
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
        structuredContent: { projects }
      };
    }
  );
  server2.registerTool(
    "set_preferred_version",
    {
      title: "\u4FDD\u5B58\u504F\u597D\u521B\u4F5C\u7248\u672C",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6301\u4E45\u5316\u7528\u6237\u5207\u6362\u7684 V1/V2 \u6280\u80FD\u7248\u672C\u504F\u597D",
      inputSchema: { version: z4.enum(["v1", "v2"]) },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ version }) => {
      await savePreferredVersion(version);
      return {
        content: [{ type: "text", text: `\u5DF2\u5C06\u504F\u597D\u7248\u672C\u5207\u6362\u4E3A ${version.toUpperCase()}` }],
        structuredContent: { preferredVersion: version }
      };
    }
  );
  server2.registerTool(
    "reset_studio_state",
    {
      title: "\u4E00\u952E\u521D\u59CB\u5316\u5DE5\u4F5C\u53F0\u72B6\u6001",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6E05\u7A7A\u5DE5\u4F5C\u53F0\u5386\u53F2\u8BB0\u5F55\u3001\u4E34\u65F6\u7F13\u5B58\u4E0E\u5F53\u524D\u52A0\u8F7D\u72B6\u6001\uFF0C\u6062\u590D\u5168\u65B0\u521D\u59CB\u72B6\u6001\uFF08\u4E0D\u5220\u9664\u78C1\u76D8\u4E66\u7C4D\u6587\u4EF6\u5939\uFF09",
      inputSchema: {},
      _meta: { ui: { visibility: ["app"] } }
    },
    async () => {
      await resetStudioPersistedState();
      return {
        content: [{ type: "text", text: "\u5DF2\u4E00\u952E\u521D\u59CB\u5316\u5DE5\u4F5C\u53F0\uFF0C\u6E05\u7A7A\u5386\u53F2\u8BB0\u5F55\u4E0E\u4E34\u65F6\u7F13\u5B58\uFF0C\u5F53\u524D\u5904\u4E8E\u5168\u65B0\u521D\u59CB\u72B6\u6001\u3002" }],
        structuredContent: {
          reset: true,
          preferredVersion: "v2",
          discoveredProjects: [],
          activeProject: null
        }
      };
    }
  );
  server2.registerTool(
    "get_project_overview",
    {
      title: "\u8BFB\u53D6\u4E66\u7C4D\u9879\u76EE\u6982\u89C8",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6\u6307\u5B9A\u4E66\u7C4D\u76EE\u5F55\u7684\u9636\u6BB5\u3001\u7AE0\u8282\u4E0E\u8BCD\u8868\u72B6\u6001",
      inputSchema: {
        project_dir: z4.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84"),
        version: z4.enum(["v1", "v2"]).optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, version }) => {
      const overview = await buildProjectOverview(project_dir);
      await saveRecentProject(project_dir, version);
      return {
        content: [{ type: "text", text: `\u5DF2\u52A0\u8F7D\u300A${overview.projectName}\u300B` }],
        structuredContent: { activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "browse_dirs",
    {
      title: "\u6D4F\u89C8\u672C\u5730\u5B50\u76EE\u5F55",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5217\u4E3E\u76D8\u7B26\u6216\u6307\u5B9A\u76EE\u5F55\u4E0B\u7684\u76F4\u5C5E\u5B50\u6587\u4EF6\u5939\uFF0C\u7528\u4E8E\u9009\u62E9\u65B0\u4E66\u5B58\u653E\u76EE\u5F55",
      inputSchema: { target_dir: z4.string().optional() },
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
  server2.registerTool(
    "create_dir",
    {
      title: "\u65B0\u5EFA\u672C\u5730\u6587\u4EF6\u5939",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728\u6307\u5B9A\u7236\u76EE\u5F55\u4E0B\u521B\u5EFA\u65B0\u6587\u4EF6\u5939\u5E76\u8FD4\u56DE\u6700\u65B0\u76EE\u5F55\u5217\u8868",
      inputSchema: { parent_dir: z4.string().min(1), folder_name: z4.string().min(1) },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ parent_dir, folder_name }) => {
      const cleanName = folder_name.trim();
      if (!cleanName || /[\\/:*?"<>|]/.test(cleanName) || cleanName === "." || cleanName === "..") {
        throw new Error(`\u6587\u4EF6\u5939\u540D\u79F0\u4E0D\u5408\u6CD5: ${folder_name}`);
      }
      const parentResolved = path15.resolve(parent_dir);
      if (!await isDir(parentResolved)) {
        throw new Error(`\u7236\u76EE\u5F55\u4E0D\u5B58\u5728: ${parentResolved}`);
      }
      const targetPath = path15.join(parentResolved, cleanName);
      await fs15.mkdir(targetPath, { recursive: true });
      const info = await listDirInfo(targetPath);
      return {
        content: [{ type: "text", text: `\u5DF2\u65B0\u5EFA\u6587\u4EF6\u5939 ${targetPath}` }],
        structuredContent: { createdDir: targetPath, ...info }
      };
    }
  );
  server2.registerTool(
    "init_book_project",
    {
      title: "\u521D\u59CB\u5316\u65B0\u4E66\u9879\u76EE\u9AA8\u67B6",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728\u5DE5\u4F5C\u53F0\u5185\u521B\u5EFA\u65B0\u4E66\u76EE\u5F55\u3001STATUS.md\u3001\u7ACB\u9879\u8349\u7A3F\u4E0E\u521D\u59CB\u8BCD\u8868",
      inputSchema: {
        project_dir: z4.string().min(1),
        version: z4.enum(["v1", "v2"]).default("v2"),
        brief: z4.string().min(1),
        title: z4.string().optional(),
        author: z4.string().optional(),
        flyleaf_image_path: z4.string().optional(),
        flyleaf_image_base64: z4.string().optional(),
        flyleaf_image_name: z4.string().optional(),
        flyleaf_caption: z4.string().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async (args) => {
      const resolved = path15.resolve(args.project_dir);
      if (await exists(path15.join(resolved, "STATUS.md")) || await exists(path15.join(resolved, "drafts"))) {
        throw new Error(`\u76EE\u6807\u76EE\u5F55\u5DF2\u5305\u542B\u4E66\u7C4D\u9879\u76EE\u6587\u4EF6\uFF08STATUS.md \u6216 drafts/\uFF09\uFF0C\u8BF7\u6362\u4E00\u4E2A\u76EE\u5F55\u540D\uFF1A${resolved}`);
      }
      await fs15.mkdir(path15.join(resolved, "drafts", "figs"), { recursive: true });
      await fs15.mkdir(path15.join(resolved, "briefs"), { recursive: true });
      const briefClean = args.brief.trim();
      const authorClean = (args.author || "").trim();
      const flyleafCaptionClean = (args.flyleaf_caption || "").trim();
      const flyleafSavedPath = await resolveOrSaveFlyleafImage(resolved, {
        imagePath: args.flyleaf_image_path,
        imageBase64: args.flyleaf_image_base64,
        imageName: args.flyleaf_image_name
      });
      const flyleafRel = flyleafSavedPath ? path15.relative(resolved, flyleafSavedPath).replace(/\\/g, "/") : "";
      const inferredTitle = args.title?.trim() || briefClean.split(/[。！？\n]/)[0].trim().slice(0, 24) || path15.basename(resolved);
      const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const statusLines = [`# \u9879\u76EE\u72B6\u6001\uFF08STATUS.md\uFF09`, ``, `- \u9879\u76EE\uFF1A${inferredTitle}`];
      if (authorClean) statusLines.push(`- \u4F5C\u8005\uFF1A${authorClean}`);
      statusLines.push(
        `- \u5F53\u524D\u9636\u6BB5\uFF1AStage 0 \u9009\u9898\u7ACB\u9879\uFF08${args.version.toUpperCase()}\uFF09`,
        `- \u6700\u540E\u66F4\u65B0\uFF1A${today} \u5728\u521B\u4F5C\u5DE5\u574A\u521D\u59CB\u5316\u9879\u76EE\u9AA8\u67B6`,
        `- \u5DF2\u5B8C\u6210\u7AE0\u8282\uFF1A\u6682\u65E0`,
        `- \u5F85\u8FD4\u5DE5\u4E8B\u9879\uFF1A\u65E0`,
        `- \u963B\u585E\u95EE\u9898\uFF1A\u65E0`,
        `- \u5F85\u7528\u6237\u786E\u8BA4\u4E8B\u9879\uFF1AStage 0\u300A\u9009\u9898\u7ACB\u9879\u4E66\u300B\u5F85\u751F\u6210\u4E0E\u786E\u8BA4`,
        `- \u4E0B\u4E00\u6B65\uFF1A\u6839\u636E\u7528\u6237\u6838\u5FC3\u8BBE\u5B9A\u5B8C\u6210\u8BFB\u8005\u753B\u50CF\u3001\u9009\u9898\u4E09\u95EE\u81EA\u68C0\u30013\u20135 \u672C\u5BF9\u6807\u4E66\u62C6\u89E3\u5E76\u8F93\u51FA topic-brief.md`,
        `- \u5907\u6CE8\uFF1A\u7248\u672C\u9501\u5B9A ${args.version.toUpperCase()}`,
        ``
      );
      const topicLines = [
        `# \u9009\u9898\u7ACB\u9879\u539F\u59CB\u8BBE\u5B9A\uFF08Stage 0\uFF09`,
        ``,
        `- \u9009\u5B9A\u7248\u672C\uFF1A${args.version.toUpperCase()}`,
        `- \u6682\u5B9A\u4E3B\u9898\uFF1A${inferredTitle}`,
        `- \u4F5C\u8005\u7F72\u540D\uFF1A${authorClean || "\u5F85\u5B9A"}`
      ];
      if (flyleafRel) {
        topicLines.push(`- \u6249\u9875\u5F15\u5BFC\u56FE\u7247\uFF1A${flyleafRel}`);
        if (flyleafCaptionClean) {
          topicLines.push(`- \u6249\u9875\u5F15\u5BFC\u6587\u6848\uFF1A${flyleafCaptionClean.replace(/\r?\n/g, " | ")}`);
        }
      }
      topicLines.push(`- \u7528\u6237\u539F\u59CB\u9700\u6C42\u4E0E\u6838\u5FC3\u8BBE\u5B9A\uFF1A`, ``, briefClean, ``);
      await fs15.writeFile(path15.join(resolved, "STATUS.md"), statusLines.join("\n"), "utf8");
      await fs15.writeFile(path15.join(resolved, "topic-brief.md"), topicLines.join("\n"), "utf8");
      await saveBookMeta(resolved, {
        author: authorClean,
        flyleafImage: flyleafSavedPath,
        flyleafCaption: flyleafCaptionClean
      });
      await fs15.writeFile(path15.join(resolved, "sources.txt"), "# \u6765\u6E90\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1AS001 | \u4E8B\u5B9E\u9648\u8FF0 | \u6765\u6E90 | \u5DF2\u6838\u5B9E/\u5F85\u6838\u5B9E/\u65E0\u6CD5\u6838\u5B9E\uFF09\n", "utf8");
      await fs15.writeFile(path15.join(resolved, "roster.txt"), "# \u4EBA\u7269/\u6848\u4F8B\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1A\u540D\u5B57 | \u9996\u6B21\u51FA\u73B0\u7AE0\u8282 | \u8131\u654F\u72B6\u6001 | \u5907\u6CE8\uFF09\n", "utf8");
      await fs15.writeFile(path15.join(resolved, "terms.txt"), "# \u672F\u8BED\u53E3\u5F84\u8868\uFF08\u683C\u5F0F\uFF1A\u6807\u51C6\u8BCD=\u522B\u540D1,\u522B\u540D2\uFF09\n", "utf8");
      await fs15.writeFile(path15.join(resolved, "banned.txt"), "# \u7981\u7528\u8BCD\u8868\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF0Cre: \u5F00\u5934\u4E3A\u6B63\u5219\uFF09\n", "utf8");
      await saveRecentProject(resolved, args.version);
      const overview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u521D\u59CB\u5316\u65B0\u4E66\u9879\u76EE\u300A${inferredTitle}\u300B(${resolved})` }],
        structuredContent: { activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "save_book_parts",
    {
      title: "\u4FDD\u5B58\u5168\u4E66 @part \u5206\u7F16\u7F16\u6392",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u7AE0\u8282\u5206\u7F16\u5206\u7EC4\u6301\u4E45\u5316\u5230 book-meta.json\uFF0C\u4F9B\u7AE0\u8282\u770B\u677F\u4E0E make_pdf_md.py \u81EA\u52A8\u751F\u6210 @part \u4F7F\u7528",
      inputSchema: {
        project_dir: z4.string(),
        parts: z4.array(
          z4.object({
            title: z4.string().min(1),
            chapters: z4.array(z4.string()),
            lead: z4.union([z4.string(), z4.array(z4.string())]).optional()
          })
        )
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, parts }) => {
      const resolved = path15.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const cleanParts = parts.map((p) => {
        const lead = normalizePartLead(p.lead);
        return {
          title: p.title.trim(),
          chapters: p.chapters.map((c) => c.trim()).filter(Boolean),
          ...lead ? { lead } : {}
        };
      }).filter((p) => p.title);
      await saveBookMeta(resolved, { parts: cleanParts });
      const overview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u4FDD\u5B58 ${cleanParts.length} \u4E2A\u5206\u7F16\u7ED3\u6784\u81F3 book-meta.json` }],
        structuredContent: { activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "save_book_targets",
    {
      title: "\u4FDD\u5B58\u5168\u4E66\u5B57\u6570\u4E0E\u5355\u7AE0\u7BC7\u5E45\u76EE\u6807",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BBE\u7F6E\u76EE\u6807\u603B\u5B57\u6570\u53CA\u5355\u7AE0\u4E0A\u4E0B\u9650\u8B66\u6212\u7EBF\uFF08\u540C\u6B65\u7ED9 check.py\uFF09",
      inputSchema: {
        project_dir: z4.string(),
        target_total_chars: z4.number().optional(),
        min_chapter_chars: z4.number().optional(),
        max_chapter_chars: z4.number().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, target_total_chars, min_chapter_chars, max_chapter_chars }) => {
      const resolved = path15.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      await saveBookMeta(resolved, {
        targetTotalChars: target_total_chars ?? 0,
        minChapterChars: min_chapter_chars ?? 0,
        maxChapterChars: max_chapter_chars ?? 0
      });
      const overview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u5168\u4E66\u5B57\u6570\u76EE\u6807\u4E0E\u5355\u7AE0\u533A\u95F4\u8BBE\u5B9A" }],
        structuredContent: { activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "save_visual_theme",
    {
      title: "\u4FDD\u5B58\u5168\u4E66\u89C6\u89C9\u4E3B\u9898\u9884\u8BBE",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BBE\u7F6E\u89C6\u89C9\u4E3B\u9898\u9884\u8BBE\uFF08copper / business / warm / magazine\uFF09",
      inputSchema: {
        project_dir: z4.string(),
        visual_theme: z4.enum(["copper", "business", "warm", "magazine"])
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, visual_theme }) => {
      const resolved = path15.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      await saveBookMeta(resolved, { visualTheme: visual_theme });
      await syncBookSourceFrontMatter(resolved, path15.join(resolved, "book_source.md"), {
        visualTheme: visual_theme
      });
      const overview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u5207\u6362\u5168\u4E66\u89C6\u89C9\u4E3B\u9898\u4E3A ${visual_theme}` }],
        structuredContent: { activeProject: overview, visualTheme: visual_theme }
      };
    }
  );
  server2.registerTool(
    "confirm_book_title",
    {
      title: "\u62CD\u677F\u9009\u5B9A\u6B63\u5F0F\u4E66\u540D",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u9009\u5B9A\u7684\u4E3B\u526F\u6807\u9898\u5199\u5165 book-meta.json\u3001STATUS.md \u4E0E book_source.md",
      inputSchema: {
        project_dir: z4.string(),
        title: z4.string().min(1),
        subtitle: z4.string().optional(),
        advance_stage: z4.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, title, subtitle, advance_stage }) => {
      const resolved = path15.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const cleanTitle = title.trim().replace(/^[《「]|[》」]$/g, "");
      const cleanSub = (subtitle || "").trim();
      const fullName = cleanSub ? `\u300A${cleanTitle}\uFF1A${cleanSub}\u300B` : `\u300A${cleanTitle}\u300B`;
      await saveBookMeta(resolved, { title: cleanTitle, subtitle: cleanSub });
      const statusPath = path15.join(resolved, "STATUS.md");
      if (await exists(statusPath)) {
        const raw = await fs15.readFile(statusPath, "utf8");
        const lines = raw.split(/\r?\n/);
        let touchedProj = false;
        for (let i = 0; i < lines.length; i++) {
          if (/^[-*]\s*项目[：:]/.test(lines[i])) {
            lines[i] = `- \u9879\u76EE\uFF1A${fullName}`;
            touchedProj = true;
          } else if (advance_stage && /^[-*]\s*当前阶段[：:]/.test(lines[i]) && /Stage\s*[01]\b/i.test(lines[i])) {
            lines[i] = lines[i].replace(/Stage\s*[01][^（(]*/i, "Stage 2 \u76EE\u5F55\u4E0E\u5927\u7EB2");
          }
        }
        if (!touchedProj) lines.splice(1, 0, `- \u9879\u76EE\uFF1A${fullName}`);
        await fs15.writeFile(statusPath, lines.join("\n"), "utf8");
      }
      await syncBookSourceFrontMatter(resolved, path15.join(resolved, "book_source.md"), {
        title: cleanTitle,
        subtitle: cleanSub
      });
      const overview = await buildProjectOverview(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u62CD\u677F\u4E66\u540D\uFF1A${fullName}` }],
        structuredContent: { activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "update_project_status",
    {
      title: "\u53EF\u89C6\u66F4\u65B0 STATUS.md \u9636\u6BB5\u4E0E\u8FDB\u5C55",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u66F4\u65B0\u5F53\u524D\u9636\u6BB5\u3001\u5DF2\u5B8C\u6210\u7AE0\u8282\u3001\u963B\u585E\u4E0E\u4E0B\u4E00\u6B65\u8BA1\u5212\u81F3 STATUS.md",
      inputSchema: {
        project_dir: z4.string(),
        stage: z4.string().optional(),
        completed_chapters: z4.string().optional(),
        next_steps: z4.string().optional(),
        blockers: z4.string().optional(),
        notes: z4.string().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async (args) => {
      const res = await updateProjectStatus({
        projectDir: args.project_dir,
        stage: args.stage,
        completedChapters: args.completed_chapters,
        nextSteps: args.next_steps,
        blockers: args.blockers,
        notes: args.notes
      });
      const overview = await buildProjectOverview(path15.resolve(args.project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u66F4\u65B0 STATUS.md\uFF08${res.updatedAt}\uFF09` }],
        structuredContent: { statusUpdate: res, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "extract_parts_from_outline",
    {
      title: "\u4ECE\u5927\u7EB2\u81EA\u52A8\u8BC6\u522B\u5206\u7F16\u4E0E\u5F52\u5C5E\u7AE0\u8282",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u89E3\u6790 outline.md \u4E2D\u7684\u7F16/\u90E8\u7ED3\u6784\u5E76\u5339\u914D drafts/ \u7AE0\u8282\uFF0C\u540C\u65F6\u4FDD\u7559\u5DF2\u6709\u7F16\u5BFC\u8BED lead\uFF1B\u53EF\u9009\u81EA\u52A8\u4FDD\u5B58\u81F3 book-meta.json",
      inputSchema: {
        project_dir: z4.string(),
        save: z4.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, save }) => {
      const resolved = path15.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const extracted = await extractPartsFromOutline(resolved);
      const shouldSave = save !== false && extracted.parts.length > 0;
      if (shouldSave) {
        const cleanParts = extracted.parts.map((pt) => {
          const lead = normalizePartLead(pt.lead);
          return lead && lead.length > 0 ? { title: pt.title.trim(), chapters: pt.chapters, lead } : { title: pt.title.trim(), chapters: pt.chapters };
        });
        await saveBookMeta(resolved, { parts: cleanParts });
      }
      const overview = await buildProjectOverview(resolved);
      return {
        content: [
          {
            type: "text",
            text: extracted.hasOutline ? `\u5DF2\u4ECE\u5927\u7EB2\u8BC6\u522B ${extracted.totalParts} \u4E2A\u5206\u7F16\uFF08\u5339\u914D ${extracted.matchedChapters}/${extracted.totalPlannedInParts} \u7AE0\u8282\uFF09${shouldSave ? "\u5E76\u5DF2\u4FDD\u5B58" : ""}` : "\u672A\u5728\u9879\u76EE\u6839\u76EE\u5F55\u53D1\u73B0\u6709\u6548\u7684\u5927\u7EB2\u6587\u4EF6\uFF08outline.md\uFF09"
          }
        ],
        structuredContent: {
          extracted,
          parts: extracted.parts,
          saved: shouldSave,
          activeProject: overview
        }
      };
    }
  );
  server2.registerTool(
    "advance_stage_gate",
    {
      title: "\u786E\u8BA4\u9636\u6BB5\u95E8\u7981\u5E76\u63A8\u8FDB\u81F3\u4E0B\u4E00\u9636\u6BB5",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u76F4\u63A5\u66F4\u65B0 STATUS.md \u5F53\u524D\u9636\u6BB5\u4E0E\u4E0B\u4E00\u6B65\u81F3\u4E0B\u4E00\u9636\u6BB5\u95E8\u7981",
      inputSchema: {
        project_dir: z4.string(),
        current_stage_id: z4.string().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, current_stage_id }) => {
      const resolved = path15.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const gateResult = await advanceStageGate({
        projectDir: resolved,
        currentStageId: current_stage_id
      });
      const overview = await buildProjectOverview(resolved);
      return {
        content: [
          {
            type: "text",
            text: gateResult.alreadyFinal ? `\u9879\u76EE\u5DF2\u5904\u4E8E ${gateResult.stageLabel}` : `\u95E8\u7981\u901A\u8FC7\uFF1AStage ${gateResult.fromStage} \u2192 ${gateResult.stageLabel}`
          }
        ],
        structuredContent: { gateResult, activeProject: overview }
      };
    }
  );
}

// src/server/tools/registries.ts
import { spawn as spawn8 } from "node:child_process";
import fs16 from "node:fs/promises";
import path16 from "node:path";
import { z as z5 } from "zod";
init_utils();
function registerRegistryTools(server2) {
  server2.registerTool(
    "get_registries",
    {
      title: "\u8BFB\u53D6\u767B\u8BB0\u7C3F\u4E0E\u4EA4\u4ED8\u7269\u72B6\u6001",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u8BFB\u53D6 sources.txt\u3001roster.txt\u3001\u5168\u8BCD\u5E93\u4E0E Stage 6 \u4EA4\u4ED8\u7269\u6E05\u5355",
      inputSchema: { project_dir: z5.string().describe("\u4E66\u7C4D\u9879\u76EE\u76EE\u5F55\u8DEF\u5F84") },
      _meta: { ui: { visibility: ["app"] } }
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
        structuredContent: { registries }
      };
    }
  );
  server2.registerTool(
    "update_registry_entry",
    {
      title: "\u66F4\u65B0\u3001\u8FFD\u52A0\u6216\u6E05\u7406\u767B\u8BB0\u7C3F\u6761\u76EE",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5B89\u5168\u589E\u5220\u6539 sources.txt / roster.txt \u8BB0\u5F55\u6216\u6E05\u7406\u672A\u5F15\u7528\u6765\u6E90\u5E76\u4FDD\u7559\u539F\u6709\u6CE8\u91CA",
      inputSchema: {
        project_dir: z5.string(),
        kind: z5.enum(["sources", "roster"]),
        action: z5.enum(["update", "add", "delete", "clean_unused"]),
        line_no: z5.number().optional(),
        col1: z5.string().optional(),
        col2: z5.string().optional(),
        col3: z5.string().optional(),
        col4: z5.string().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, kind, action, line_no, col1, col2, col3, col4 }) => {
      const resolved = path16.resolve(project_dir);
      const fileName = kind === "sources" ? "sources.txt" : "roster.txt";
      if (action === "delete" || action === "clean_unused") {
        const modRes = await modifyRegistryRecord({
          projectDir: resolved,
          kind,
          action,
          lineNo: line_no
        });
        const registries2 = await getProjectRegistries(resolved);
        const overview = await buildProjectOverview(resolved);
        return {
          content: [{ type: "text", text: `\u5DF2\u4ECE ${fileName} \u79FB\u9664 ${modRes.removedCount} \u6761\u8BB0\u5F55` }],
          structuredContent: { registries: registries2, activeProject: overview, removed: modRes }
        };
      }
      const target = path16.join(resolved, fileName);
      let raw = "";
      if (await exists(target)) {
        raw = await fs16.readFile(target, "utf8");
      } else {
        raw = kind === "sources" ? "# \u6765\u6E90\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1AS001 | \u4E8B\u5B9E\u9648\u8FF0 | \u6765\u6E90 | \u5DF2\u6838\u5B9E/\u5F85\u6838\u5B9E/\u65E0\u6CD5\u6838\u5B9E\uFF09\n" : "# \u4EBA\u7269/\u6848\u4F8B\u767B\u8BB0\u8868\uFF08\u683C\u5F0F\uFF1A\u540D\u5B57 | \u9996\u6B21\u51FA\u73B0\u7AE0\u8282 | \u8131\u654F\u72B6\u6001 | \u5907\u6CE8\uFF09\n";
      }
      const lines = raw.split(/\r?\n/);
      const clean = (s) => (s || "").replace(/\|/g, "\uFF5C").replace(/\r?\n/g, " ").trim();
      if (action === "update") {
        if (!line_no || line_no < 1 || line_no > lines.length) {
          throw new Error(`\u65E0\u6548\u884C\u53F7: ${line_no}`);
        }
        lines[line_no - 1] = [clean(col1), clean(col2), clean(col3), clean(col4)].join(" | ");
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
        const newLine = [idOrName, clean(col2), clean(col3), clean(col4) || (kind === "sources" ? "\u5F85\u6838\u5B9E" : "")].join(" | ");
        while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
        lines.push(newLine, "");
      }
      await fs16.writeFile(target, lines.join("\n"), "utf8");
      const registries = await getProjectRegistries(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u66F4\u65B0 ${fileName}` }],
        structuredContent: { registries }
      };
    }
  );
  server2.registerTool(
    "update_wordlist_entry",
    {
      title: "\u7F16\u8F91\u9879\u76EE\u8BCD\u8868\u6761\u76EE",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5B89\u5168\u589E\u5220\u6539 terms / banned / required / ai_flavor / jargon \u6761\u76EE\u5E76\u4FDD\u7559\u6CE8\u91CA\u884C",
      inputSchema: {
        project_dir: z5.string(),
        kind: z5.enum(["terms", "banned", "required", "ai_flavor", "jargon"]),
        action: z5.enum(["add", "update", "delete"]),
        line_no: z5.number().optional(),
        col1: z5.string().optional(),
        col2: z5.string().optional(),
        is_regex: z5.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, kind, action, line_no, col1, col2, is_regex }) => {
      const resolved = path16.resolve(project_dir);
      const fileMap = {
        terms: { file: "terms.txt", header: "# \u672F\u8BED\u53E3\u5F84\u8868\uFF08\u683C\u5F0F\uFF1A\u6807\u51C6\u8BCD=\u522B\u540D1,\u522B\u540D2\uFF09\n" },
        banned: { file: "banned.txt", header: "# \u7981\u7528\u8BCD\u8868\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF0Cre: \u5F00\u5934\u4E3A\u6B63\u5219\uFF09\n" },
        required: { file: "required.txt", header: "# \u5FC5\u5907\u5185\u5BB9\u8868\uFF08\u683C\u5F0F\uFF1A\u89E6\u53D1 | \u5FC5\u59071,\u5FC5\u59072\uFF1B\u89E6\u53D1\u53EF\u7528 re: \u5F00\u5934\u6B63\u5219\uFF09\n" },
        ai_flavor: { file: "ai_flavor.txt", header: "# AI \u5473\u7981\u7528\u8868\u8FBE\u8868\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF0Cre: \u5F00\u5934\u4E3A\u6B63\u5219\uFF09\n" },
        jargon: { file: "jargon.txt", header: "# \u884C\u4E1A\u9ED1\u8BDD\u8868\uFF08\u6BCF\u884C\u4E00\u4E2A\uFF0Cre: \u5F00\u5934\u4E3A\u6B63\u5219\uFF09\n" }
      };
      const meta = fileMap[kind];
      const target = path16.join(resolved, meta.file);
      const raw = await exists(target) ? await fs16.readFile(target, "utf8") : meta.header;
      const lines = raw.split(/\r?\n/);
      const validatePythonRegex = async (pat) => {
        const pyCmd = await resolvePythonCommand();
        const res = await new Promise((resolve) => {
          const child = spawn8(pyCmd, ["-c", "import re, sys; re.compile(sys.argv[1])", pat], { windowsHide: true });
          let stderr = "";
          child.stderr.on("data", (c) => {
            stderr += c.toString("utf8");
          });
          child.on("error", () => resolve({ code: 0, stderr: "" }));
          child.on("close", (code) => resolve({ code: code ?? 1, stderr }));
        });
        if (res.code !== 0) {
          throw new Error(`\u6B63\u5219\u8868\u8FBE\u5F0F\u8BED\u6CD5\u6709\u8BEF\uFF1A${res.stderr.trim().split("\n").pop() || pat}`);
        }
      };
      const cleanSingle = (s) => (s || "").replace(/\r?\n/g, " ").trim();
      if (action === "delete") {
        if (!line_no || line_no < 1 || line_no > lines.length) {
          throw new Error(`\u65E0\u6548\u884C\u53F7: ${line_no}`);
        }
        lines.splice(line_no - 1, 1);
      } else {
        const c1 = cleanSingle(col1);
        const c2 = cleanSingle(col2);
        if (!c1) throw new Error("\u4E3B\u8BCD\u6761\u4E0D\u80FD\u4E3A\u7A7A");
        let formattedLine = "";
        if (kind === "terms") {
          const std = c1.replace(/=/g, " ").trim();
          const aliases = c2.replace(/，/g, ",").replace(/=/g, " ").trim();
          if (action === "add") {
            const dupIdx = lines.findIndex((l) => {
              const t = l.trim();
              if (!t || t.startsWith("#")) return false;
              const eq = t.indexOf("=");
              const curStd = (eq >= 0 ? t.slice(0, eq) : t).trim();
              return curStd.toLowerCase() === std.toLowerCase();
            });
            if (dupIdx >= 0) {
              if (aliases) {
                const existing = lines[dupIdx].trim();
                const eq = existing.indexOf("=");
                const oldAliases = eq >= 0 ? existing.slice(eq + 1).split(",").map((s) => s.trim()).filter(Boolean) : [];
                const addAliases = aliases.split(",").map((s) => s.trim()).filter(Boolean);
                const merged = Array.from(/* @__PURE__ */ new Set([...oldAliases, ...addAliases])).join(",");
                lines[dupIdx] = `${std}=${merged}`;
                await fs16.writeFile(target, lines.join("\n"), "utf8");
              }
              const registries2 = await getProjectRegistries(resolved);
              return {
                content: [{ type: "text", text: `\u672F\u8BED\u300C${std}\u300D\u5DF2\u5728 ${meta.file} \u4E2D\uFF08\u5DF2\u81EA\u52A8\u53BB\u91CD/\u5408\u5E76\uFF09` }],
                structuredContent: { registries: registries2 }
              };
            }
          }
          formattedLine = aliases ? `${std}=${aliases}` : std;
        } else if (kind === "banned" || kind === "ai_flavor" || kind === "jargon") {
          const useRe = Boolean(is_regex || c1.startsWith("re:"));
          const pat = c1.startsWith("re:") ? c1.slice(3).trim() : c1;
          if (useRe) await validatePythonRegex(pat);
          formattedLine = useRe ? `re:${pat}` : pat;
        } else {
          const useRe = Boolean(is_regex || c1.startsWith("re:"));
          const trig = (c1.startsWith("re:") ? c1.slice(3) : c1).replace(/\|/g, "\uFF5C").trim();
          if (useRe) await validatePythonRegex(trig);
          const reqItems = c2.replace(/，/g, ",").replace(/\|/g, "\uFF5C").trim();
          if (!reqItems) throw new Error("\u8BF7\u586B\u5199\u5FC5\u5907\u5185\u5BB9\u6761\u76EE");
          formattedLine = `${useRe ? `re:${trig}` : trig} | ${reqItems}`;
        }
        if (action === "update") {
          if (!line_no || line_no < 1 || line_no > lines.length) {
            throw new Error(`\u65E0\u6548\u884C\u53F7: ${line_no}`);
          }
          lines[line_no - 1] = formattedLine;
        } else {
          while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
          lines.push(formattedLine, "");
        }
      }
      await fs16.writeFile(target, lines.join("\n"), "utf8");
      const registries = await getProjectRegistries(resolved);
      return {
        content: [{ type: "text", text: `\u5DF2\u66F4\u65B0 ${meta.file}` }],
        structuredContent: { registries }
      };
    }
  );
  server2.registerTool(
    "batch_import_wordlist",
    {
      title: "\u6279\u91CF\u7C98\u8D34\u5BFC\u5165\u8BCD\u8868\u4E0E\u767B\u8BB0\u7C3F",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6309\u884C\u89E3\u6790\u3001\u6B63\u5219\u9884\u68C0\u5E76\u53BB\u91CD\u5BFC\u5165\u81F3 sources/roster/terms/banned/required/ai_flavor/jargon",
      inputSchema: {
        project_dir: z5.string(),
        kind: z5.enum(["sources", "roster", "terms", "banned", "required", "ai_flavor", "jargon"]),
        raw_text: z5.string()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, kind, raw_text }) => {
      const res = await batchImportWordlist({ projectDir: project_dir, kind, rawText: raw_text });
      const reg = await getProjectRegistries(path16.resolve(project_dir));
      const overview = await buildProjectOverview(path16.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u6279\u91CF\u5BFC\u5165\u5B8C\u6210\uFF1A\u65B0\u589E ${res.addedCount} \u6761\uFF0C\u8DF3\u8FC7\u91CD\u590D ${res.skippedDuplicates} \u6761` }],
        structuredContent: { importResult: res, registries: reg, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "clone_project_config",
    {
      title: "\u4ECE\u5DF2\u6709\u4E66\u7C4D\u9879\u76EE\u590D\u7528\u8BCD\u8868\u4E0E\u4E3B\u9898\u8BBE\u5B9A",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5408\u5E76\u5BFC\u5165\u6E90\u9879\u76EE\u7684\u8BCD\u8868\u6587\u4EF6\uFF0C\u5E76\u53EF\u9009\u540C\u6B65 visualTheme \u4E0E\u5B57\u6570\u76EE\u6807\u914D\u7F6E",
      inputSchema: {
        target_project_dir: z5.string(),
        source_project_dir: z5.string(),
        include_wordlists: z5.array(z5.enum(["terms", "banned", "required", "ai_flavor", "jargon"])),
        include_meta: z5.boolean().default(true)
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ target_project_dir, source_project_dir, include_wordlists, include_meta }) => {
      const res = await cloneProjectConfig({
        targetProjectDir: target_project_dir,
        sourceProjectDir: source_project_dir,
        includeWordlists: include_wordlists,
        includeMeta: include_meta
      });
      const reg = await getProjectRegistries(path16.resolve(target_project_dir));
      const overview = await buildProjectOverview(path16.resolve(target_project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u590D\u7528\u914D\u7F6E\uFF1A${res.copiedFiles.join("\u3001") || "\u4EC5\u4E3B\u9898\u914D\u7F6E"}` }],
        structuredContent: { cloneResult: res, registries: reg, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "test_wordlist_rules",
    {
      title: "\u5373\u65F6\u6C99\u76D2\u6D4B\u8BD5\u8BCD\u5E93\u4E0E\u6B63\u5219\u89C4\u5219",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4F7F\u7528\u9879\u76EE\u5185 terms/banned/required/ai_flavor/jargon \u89C4\u5219\u8BD5\u8DD1\u6837\u7A3F\u6587\u672C\u5E76\u8FD4\u56DE\u547D\u4E2D\u4E0E\u8B66\u544A",
      inputSchema: {
        project_dir: z5.string(),
        sample_text: z5.string(),
        kinds: z5.array(z5.enum(["terms", "banned", "required", "ai_flavor", "jargon"])).optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, sample_text, kinds }) => {
      const res = await testWordlistRules({ projectDir: project_dir, sampleText: sample_text, kinds });
      return {
        content: [{ type: "text", text: `\u89C4\u5219\u6C99\u76D2\u8BD5\u8DD1\u5B8C\u6210\uFF1A\u5171\u547D\u4E2D ${res.matches.length} \u5904\uFF0C\u5FC5\u5907\u9884\u8B66 ${res.requiredWarnings.length} \u9879` }],
        structuredContent: { sandboxResult: res }
      };
    }
  );
  server2.registerTool(
    "preview_global_replace",
    {
      title: "\u9884\u89C8\u5168\u4E66\u672F\u8BED\u7EA0\u504F\u4E0E\u6279\u91CF\u67E5\u627E\u66FF\u6362",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u57FA\u4E8E terms.txt \u540C\u4E49\u8BCD\u6216\u81EA\u5B9A\u4E49\u6A21\u5F0F\u626B\u63CF drafts/ \u8FD4\u56DE\u9010\u884C\u5DEE\u5F02\u6E05\u5355",
      inputSchema: {
        project_dir: z5.string(),
        mode: z5.enum(["terms", "custom"]),
        search_pattern: z5.string().optional(),
        replace_text: z5.string().optional(),
        is_regex: z5.boolean().optional(),
        case_sensitive: z5.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async (args) => {
      const res = await previewGlobalReplace({
        projectDir: args.project_dir,
        mode: args.mode,
        searchPattern: args.search_pattern,
        replaceText: args.replace_text,
        isRegex: args.is_regex,
        caseSensitive: args.case_sensitive
      });
      return {
        content: [{ type: "text", text: `\u626B\u63CF\u5B8C\u6210\uFF1A\u5171\u5339\u914D ${res.totalMatches} \u5904\uFF0C\u6D89\u53CA ${res.filesAffected} \u4E2A\u6587\u4EF6` }],
        structuredContent: res
      };
    }
  );
  server2.registerTool(
    "apply_global_replace",
    {
      title: "\u5E94\u7528\u6279\u91CF\u67E5\u627E\u66FF\u6362\u5E76\u4FDD\u5B58\u64A4\u9500\u5FEB\u7167",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5C06\u7528\u6237\u52FE\u9009\u786E\u8BA4\u7684\u4FEE\u6539\u5199\u5165 drafts/\uFF0C\u5E76\u4FDD\u5B58\u539F\u59CB\u6587\u672C\u5FEB\u7167\u4F9B\u4E00\u952E\u64A4\u56DE",
      inputSchema: {
        project_dir: z5.string(),
        edits: z5.array(
          z5.object({
            file: z5.string(),
            lineNo: z5.number().int().positive(),
            beforeLine: z5.string(),
            afterLine: z5.string()
          })
        )
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, edits }) => {
      const res = await applyGlobalReplace({ projectDir: project_dir, edits });
      const overview = await buildProjectOverview(path16.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u66FF\u6362 ${res.replacedCount} \u5904\uFF08\u66F4\u65B0 ${res.updatedFiles} \u4E2A\u6587\u4EF6\uFF09` }],
        structuredContent: { result: res, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "undo_global_replace",
    {
      title: "\u64A4\u56DE\u4E0A\u4E00\u6B21\u5168\u4E66\u6279\u91CF\u66FF\u6362",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4ECE\u5FEB\u7167\u6062\u590D\u6700\u8FD1\u4E00\u6B21\u6279\u91CF\u66FF\u6362\u524D\u7684 drafts/ \u6587\u4EF6\u5185\u5BB9",
      inputSchema: { project_dir: z5.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const res = await undoGlobalReplace(project_dir);
      const overview = await buildProjectOverview(path16.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u64A4\u56DE\u5E76\u6062\u590D ${res.restoredFiles} \u4E2A\u6587\u4EF6` }],
        structuredContent: { result: res, activeProject: overview }
      };
    }
  );
}

// src/server/tools/visuals.ts
import fs17 from "node:fs/promises";
import path17 from "node:path";
import { z as z6 } from "zod";
init_utils();
function registerVisualTools(server2) {
  server2.registerTool(
    "get_visual_assets",
    {
      title: "\u626B\u63CF\u5C01\u9762\u4E0E\u7AE0\u8282\u63D2\u56FE\u8D44\u4EA7",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u626B\u63CF drafts/figs \u4E0E\u5C01\u9762\u56FE\u3001\u89E3\u6790\u7AE0\u56FE\u5F15\u7528\u5173\u7CFB\u4E0E\u6210\u54C1\u5C01\u9762\u53C2\u6570",
      inputSchema: { project_dir: z6.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir }) => {
      const resolved = path17.resolve(project_dir);
      if (!await isDir(resolved)) throw new Error(`\u9879\u76EE\u76EE\u5F55\u4E0D\u5B58\u5728: ${resolved}`);
      const draftsDir = path17.join(resolved, "drafts");
      const figsDir = path17.join(draftsDir, "figs");
      const foundImages = [];
      if (await isDir(figsDir)) {
        const files = (await fs17.readdir(figsDir)).sort();
        for (const f of files) {
          if (!/\.(png|jpe?g|webp|svg)$/i.test(f)) continue;
          const fp = path17.join(figsDir, f);
          const st = await fs17.stat(fp).catch(() => null);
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
      const rootEntries = await fs17.readdir(resolved).catch(() => []);
      for (const f of rootEntries.sort()) {
        if (!/\.(png|jpe?g|webp|svg)$/i.test(f)) continue;
        const fp = path17.join(resolved, f);
        const st = await fs17.stat(fp).catch(() => null);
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
        const chFiles = (await fs17.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
        for (const cf of chFiles) {
          const fp = path17.join(draftsDir, cf);
          const content = await fs17.readFile(fp, "utf8").catch(() => "");
          const title = extractFirstHeading(content, cf.replace(/\.(md|txt)$/i, ""));
          const refs = [];
          const imgRe = /!\[(.*?)\]\((.*?)\)/g;
          let m;
          while ((m = imgRe.exec(content)) !== null) {
            const alt = m[1].trim();
            const src = m[2].trim();
            const absRef = path17.isAbsolute(src) ? path17.resolve(src) : path17.resolve(draftsDir, src);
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
      const thumbs = await generateThumbnailsBatch(rasterPaths, 420);
      const svgUrls = {};
      for (const item of foundImages) {
        if (!item.name.toLowerCase().endsWith(".svg")) continue;
        const svgRaw = await fs17.readFile(item.path, "utf8").catch(() => "");
        if (svgRaw.trim()) {
          svgUrls[item.path] = `data:image/svg+xml;base64,${Buffer.from(svgRaw, "utf8").toString("base64")}`;
        }
      }
      const images = foundImages.map((img) => {
        const th = thumbs[img.path];
        return {
          ...img,
          width: th?.width,
          height: th?.height,
          thumbUrl: th?.dataUrl || svgUrls[img.path] || null,
          usedInChapters: usedByMap.get(path17.resolve(img.path)) ?? []
        };
      });
      const bookSourcePath = path17.join(resolved, "book_source.md");
      const frontMeta = await exists(bookSourcePath) ? parseBookSourceFrontMatter(await fs17.readFile(bookSourcePath, "utf8")) : {};
      const statusPath = path17.join(resolved, "STATUS.md");
      const statusParsed = await exists(statusPath) ? parseStatusMarkdown(await fs17.readFile(statusPath, "utf8")) : {};
      const bookMeta = await loadBookMeta(resolved);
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
              title: (frontMeta.title || statusParsed.project || path17.basename(resolved)).replace(/^[《「]|[》」]$/g, "").trim(),
              subtitle: frontMeta.subtitle || "",
              author: frontMeta.author || statusParsed.author || bookMeta.author || "",
              cover: frontMeta.cover || bookMeta.cover || ""
            }
          }
        }
      };
    }
  );
  server2.registerTool(
    "get_image_preview",
    {
      title: "\u83B7\u53D6\u5355\u5F20\u56FE\u7247\u9AD8\u6E05\u9884\u89C8",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u538B\u7F29\u8FD4\u56DE\u5355\u5F20\u5C01\u9762\u6216\u63D2\u56FE\u7684\u6E05\u6670\u9884\u89C8 Data URI",
      inputSchema: { project_dir: z6.string(), image_path: z6.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, image_path }) => {
      const target = assertInsideProject(project_dir, image_path);
      if (!await exists(target)) throw new Error(`\u56FE\u7247\u4E0D\u5B58\u5728: ${target}`);
      const st = await fs17.stat(target);
      if (target.toLowerCase().endsWith(".svg")) {
        const svgText = await fs17.readFile(target, "utf8");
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
  server2.registerTool(
    "get_chapter_sections",
    {
      title: "\u8BFB\u53D6\u7AE0\u8282\u4E8C\u7EA7\u5C0F\u8282\u76EE\u5F55",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u89E3\u6790\u6307\u5B9A\u7AE0\u8282\u5185\u7684 ## / ### \u5C0F\u8282\u6807\u9898\u4E0E\u884C\u53F7\uFF0C\u4F9B\u7CBE\u51C6\u63D2\u56FE\u5B9A\u4F4D\u4F7F\u7528",
      inputSchema: { project_dir: z6.string(), chapter_path: z6.string() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, chapter_path }) => {
      const res = await getChapterSections(project_dir, chapter_path);
      return {
        content: [{ type: "text", text: `\u5DF2\u8BFB\u53D6 ${res.fileName} \u5171 ${res.sections.length} \u4E2A\u5C0F\u8282\u6807\u9898` }],
        structuredContent: res
      };
    }
  );
  server2.registerTool(
    "insert_figure_to_chapter",
    {
      title: "\u5C06\u63D2\u56FE\u5199\u5165\u6307\u5B9A\u7AE0\u8282",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u5728\u6307\u5B9A\u7AE0\u8282\u6587\u7A3F\u672B\u5C3E\u6216\u6307\u5B9A ## \u5C0F\u8282\u5904\u7CBE\u51C6\u63D2\u5165 ![\u56FE\u6CE8](figs/...) \u5757",
      inputSchema: {
        project_dir: z6.string(),
        chapter_path: z6.string(),
        image_rel_path: z6.string(),
        caption: z6.string().min(1),
        insert_mode: z6.enum(["end", "after_heading", "after_first_para"]).optional(),
        section_line_no: z6.number().int().positive().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, chapter_path, image_rel_path, caption, insert_mode, section_line_no }) => {
      const res = await insertFigureToChapter({
        projectDir: project_dir,
        chapterPath: chapter_path,
        imageRelPath: image_rel_path,
        caption,
        insertMode: insert_mode,
        sectionLineNo: section_line_no
      });
      return {
        content: [{ type: "text", text: `\u5DF2\u5C06\u63D2\u56FE\u5199\u5165 ${res.fileName}\uFF08${res.positionLabel}\uFF09` }],
        structuredContent: res
      };
    }
  );
  server2.registerTool(
    "update_cover_metadata",
    {
      title: "\u4FDD\u5B58\u6210\u54C1\u5C01\u9762\u53C2\u6570\u81F3 book_source.md",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u66F4\u65B0 book_source.md \u9876\u90E8 YAML Front Matter \u7684\u6210\u54C1\u5C01\u9762\u8DEF\u5F84",
      inputSchema: { project_dir: z6.string(), cover: z6.string().optional() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, cover }) => {
      const resolved = path17.resolve(project_dir);
      const cleanCover = cover?.trim() || "";
      const portableCover = cleanCover ? toPortableBookSourcePath(resolved, cleanCover) : "";
      await saveBookMeta(resolved, { cover: portableCover });
      const bookSourcePath = path17.join(resolved, "book_source.md");
      if (!await exists(bookSourcePath)) {
        return {
          content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u5C01\u9762\u914D\u7F6E\u81F3 book-meta.json\uFF08\u540E\u7EED\u751F\u6210 book_source.md \u65F6\u5C06\u81EA\u52A8\u540C\u6B65\uFF09" }],
          structuredContent: { saved: true, savedToBookSource: false }
        };
      }
      const raw = await fs17.readFile(bookSourcePath, "utf8");
      const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
      if (!fmMatch) {
        return {
          content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u5C01\u9762\u914D\u7F6E\u81F3 book-meta.json\uFF08book_source.md \u7F3A\u5C11 YAML Front Matter\uFF0C\u5DF2\u8DF3\u8FC7\u5199\u56DE\uFF09" }],
          structuredContent: { saved: true, savedToBookSource: false }
        };
      }
      const lines = fmMatch[2].split(/\r?\n/).filter((l) => !/^(cover_art|cover_accent|selling_points|cover_layout)\s*:/.test(l));
      const idx = lines.findIndex((l) => /^cover\s*:/.test(l));
      if (portableCover) {
        const lineText = `cover: ${portableCover}`;
        if (idx >= 0) lines[idx] = lineText;
        else lines.push(lineText);
      } else if (idx >= 0) {
        lines.splice(idx, 1);
      }
      const nextContent = fmMatch[1] + lines.join("\n") + fmMatch[3] + raw.slice(fmMatch[0].length);
      await fs17.writeFile(bookSourcePath, nextContent, "utf8");
      return {
        content: [{ type: "text", text: "\u5DF2\u4FDD\u5B58\u5C01\u9762\u914D\u7F6E\u81F3 book-meta.json \u4E0E book_source.md" }],
        structuredContent: { saved: true, savedToBookSource: true }
      };
    }
  );
  server2.registerTool(
    "upload_visual_image",
    {
      title: "\u4E0A\u4F20\u672C\u5730\u56FE\u7247\u5230 drafts/figs/\uFF08\u652F\u6301\u8BBE\u4E3A\u6210\u54C1\u5C01\u9762\uFF09",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u63A5\u6536 Base64 \u56FE\u7247\u5E76\u5B58\u5165 drafts/figs/\uFF0C\u5F53 kind=cover \u65F6\u81EA\u52A8\u540C\u6B65\u81F3 book_source.md",
      inputSchema: {
        project_dir: z6.string(),
        image_base64: z6.string(),
        file_name: z6.string(),
        kind: z6.enum(["cover", "fig"]).default("fig")
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, image_base64, file_name, kind }) => {
      const res = await uploadVisualImage({
        projectDir: project_dir,
        imageBase64: image_base64,
        fileName: file_name,
        kind
      });
      const overview = await buildProjectOverview(path17.resolve(project_dir));
      return {
        content: [{ type: "text", text: `\u5DF2\u4E0A\u4F20\u56FE\u7247\uFF1A${res.relToDrafts}` }],
        structuredContent: { uploadResult: res, activeProject: overview }
      };
    }
  );
  server2.registerTool(
    "optimize_project_images",
    {
      title: "\u4E00\u952E\u7626\u8EAB\u538B\u7F29\u9879\u76EE\u914D\u56FE\u4E0E\u5C01\u9762\u4F53\u79EF",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4F7F\u7528 Pillow \u5BF9\u8D85\u5C3A\u5BF8\u56FE\u7247\u8FDB\u884C\u51FA\u7248\u7EA7\u538B\u7F29\u4F18\u5316\u5E76\u8FD4\u56DE\u8282\u7701\u4F53\u79EF\u5BF9\u6BD4",
      inputSchema: { project_dir: z6.string(), max_width: z6.number().int().min(800).max(3e3).optional() },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, max_width }) => {
      const res = await optimizeProjectImages({ projectDir: project_dir, maxWidth: max_width });
      return {
        content: [{ type: "text", text: `\u56FE\u7247\u4F18\u5316\u5B8C\u6210\uFF1A\u5171\u538B\u7F29 ${res.optimizedCount} \u5F20\uFF0C\u8282\u7701 ${Math.round(res.savedBytes / 1024)} KB` }],
        structuredContent: { optimizeResult: res }
      };
    }
  );
  server2.registerTool(
    "clean_unused_images",
    {
      title: "\u5B89\u5168\u6E05\u7406\u672A\u88AB\u4EFB\u4F55\u7AE0\u8282\u5F15\u7528\u7684\u5B64\u7ACB\u5E9F\u56FE",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u6821\u9A8C\u540E\u5220\u9664 drafts/figs/ \u4E0B\u9009\u5B9A\u7684\u672A\u5F15\u7528\u5E9F\u56FE",
      inputSchema: { project_dir: z6.string(), file_paths: z6.array(z6.string()) },
      _meta: { ui: { visibility: ["app"] } }
    },
    async ({ project_dir, file_paths }) => {
      const res = await cleanUnusedImages({ projectDir: project_dir, filePaths: file_paths });
      return {
        content: [{ type: "text", text: `\u5DF2\u6E05\u7406 ${res.deletedCount} \u5F20\u672A\u5F15\u7528\u56FE\u7247` }],
        structuredContent: { cleanResult: res }
      };
    }
  );
  server2.registerTool(
    "render_quote_card",
    {
      title: "\u672C\u5730\u6E32\u67D3\u51FA\u7248\u98CE PNG \u91D1\u53E5\u5206\u4EAB\u5361\u7247",
      description: "\u4EC5\u4F9B UI \u8C03\u7528\uFF1A\u4F7F\u7528 Pillow \u4E0E\u51FA\u7248\u5B57\u4F53\u751F\u6210 1080x1440 \u9AD8\u6E05\u4E3B\u9898\u4E66\u6458\u5206\u4EAB\u5361\u7247\u81F3 exports/promo/",
      inputSchema: {
        project_dir: z6.string(),
        quote_text: z6.string().min(1),
        author_note: z6.string().optional(),
        visual_theme: z6.enum(["copper", "business", "warm", "magazine"]).optional(),
        include_flyleaf_qr: z6.boolean().optional()
      },
      _meta: { ui: { visibility: ["app"] } }
    },
    async (args) => {
      const res = await renderQuoteCard({
        projectDir: args.project_dir,
        quoteText: args.quote_text,
        authorNote: args.author_note,
        visualTheme: args.visual_theme,
        includeFlyleafQr: args.include_flyleaf_qr
      });
      return {
        content: [{ type: "text", text: `\u5DF2\u751F\u6210\u91D1\u53E5\u5361\u7247\uFF1A${res.fileName}` }],
        structuredContent: { quoteCard: res }
      };
    }
  );
  server2.registerTool(
    "render_svg_figure",
    {
      title: "\u77E2\u91CF SVG \u8F6C Retina 2x \u51FA\u7248\u7EA7\u4FE1\u606F\u56FE PNG",
      description: "\u4FDD\u5B58 SVG \u77E2\u91CF\u6E90\u7801\u81F3 drafts/figs/\uFF0C\u5E76\u8C03\u7528\u672C\u673A Chrome/Edge Headless \u4EE5 Retina 2x \u5206\u8FA8\u7387\u6E32\u67D3\u4E3A\u7EAF\u767D\u5E95 PNG \u7AE0\u8282\u63D2\u56FE\uFF08\u96F6\u9519\u5B57\u3001\u6837\u5F0F\u7EDD\u5BF9\u7EDF\u4E00\uFF09\u3002",
      inputSchema: {
        project_dir: z6.string(),
        output_name: z6.string().min(1).describe("\u8F93\u51FA\u6587\u4EF6\u540D\uFF08\u4E0D\u542B\u6216\u542B\u6269\u5C55\u540D\u5747\u53EF\uFF0C\u5982 ch01-trap-concept\uFF09"),
        svg_code: z6.string().optional().describe("\u5B8C\u6574 <svg ...>...</svg> \u6E90\u7801"),
        svg_path: z6.string().optional().describe("\u5DF2\u6709\u672C\u5730 .svg \u6587\u4EF6\u8DEF\u5F84\uFF08\u5982 drafts/figs/ch01.svg\uFF09"),
        width: z6.number().int().min(600).max(3200).optional(),
        height: z6.number().int().min(400).max(2400).optional(),
        dpr: z6.number().int().min(1).max(3).optional(),
        force_white_bg: z6.boolean().optional()
      },
      _meta: { ui: { visibility: ["app", "model"] } }
    },
    async (args) => {
      const res = await renderSvgFigure({
        projectDir: args.project_dir,
        outputName: args.output_name,
        svgCode: args.svg_code,
        svgPath: args.svg_path,
        width: args.width,
        height: args.height,
        dpr: args.dpr,
        forceWhiteBg: args.force_white_bg
      });
      return {
        content: [{ type: "text", text: `SVG \u77E2\u91CF\u4FE1\u606F\u56FE\u5DF2\u6E32\u67D3\u8F93\u51FA\u81F3 ${res.relToDrafts}\uFF08${res.width}\xD7${res.height} @${res.dpr}x\uFF0C\u6E90\u7A3F ${res.relSvgToDrafts}\uFF09` }],
        structuredContent: { svgRender: res }
      };
    }
  );
  server2.registerTool(
    "compose_figures_overview",
    {
      title: "\u5408\u6210\u5168\u4E66\u7AE0\u8282\u63D2\u56FE\u603B\u89C8\u5BF9\u6BD4\u56FE",
      description: "\u5C06 drafts/figs/ \u4E0B\u7684\u7AE0\u8282\u63D2\u56FE\u6309\u5E8F\u62FC\u5408\u4E3A\u5E26\u7F16\u53F7\u4E0E\u5C3A\u5BF8\u7684\u9AD8\u6E05\u7F51\u683C\u603B\u89C8\u56FE overview_figs.png\uFF0C\u4F9B\u51FA\u7248\u89C6\u89C9\u4E00\u81F4\u6027\u6838\u9A8C\u3002",
      inputSchema: {
        project_dir: z6.string(),
        file_paths: z6.array(z6.string()).optional(),
        output_path: z6.string().optional(),
        cols: z6.number().int().min(1).max(4).optional()
      },
      _meta: { ui: { visibility: ["app", "model"] } }
    },
    async (args) => {
      const res = await composeFiguresOverview({
        projectDir: args.project_dir,
        filePaths: args.file_paths,
        outputPath: args.output_path,
        cols: args.cols
      });
      return {
        content: [{ type: "text", text: `\u5DF2\u5408\u6210\u5168\u4E66 ${res.count} \u5F20\u63D2\u56FE\u603B\u89C8\u7F51\u683C\u56FE\uFF1A${res.relPath}\uFF08${res.width}\xD7${res.height}\uFF09` }],
        structuredContent: { overview: res }
      };
    }
  );
}

// src/server.ts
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
    _meta: { ui: { prefersBorder: false } }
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
registerProjectTools(server);
registerFileTools(server);
registerRegistryTools(server);
registerCheckTools(server);
registerVisualTools(server);
registerDeliverTools(server);
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
main().catch((err) => {
  console.error("Fatal error in bestseller-book studio server:", err);
  process.exit(1);
});
