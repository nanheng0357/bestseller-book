import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PLUGIN_ROOT } from './context.js';
import type { EnvStatus } from './types.js';

let cachedPythonCmd: string | null = null;

export async function resolvePythonCommand(): Promise<string> {
  if (cachedPythonCmd) return cachedPythonCmd;
  const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  for (const cmd of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(cmd, ['--version'], { windowsHide: true });
      child.on('error', () => resolve(false));
      child.on('close', (code) => resolve(code === 0));
    });
    if (ok) {
      cachedPythonCmd = cmd;
      return cmd;
    }
  }
  cachedPythonCmd = 'python';
  return 'python';
}


export async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function isDir(target: string): Promise<boolean> {
  try {
    const st = await fs.stat(target);
    return st.isDirectory();
  } catch {
    return false;
  }
}

export async function isBookProjectDir(dirPath: string): Promise<boolean> {
  if (!(await isDir(dirPath))) return false;
  const markers = ['STATUS.md', 'drafts', 'briefs', 'sources.txt', 'terms.txt'];
  for (const m of markers) {
    if (await exists(path.join(dirPath, m))) return true;
  }
  return false;
}


export async function runPythonScript(scriptPath: string, args: string[], cwd: string) {
  const pyCmd = await resolvePythonCommand();
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(pyCmd, [scriptPath, ...args], {
      cwd,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}


let cachedEnvStatus: { at: number; val: EnvStatus } | null = null;

export async function checkRuntimeEnvironment(forceRefresh = false): Promise<EnvStatus> {
  if (!forceRefresh && cachedEnvStatus && Date.now() - cachedEnvStatus.at < 60_000) {
    return cachedEnvStatus.val;
  }

  const pyCmd = await resolvePythonCommand();
  const probeScript = [
    'import importlib.util, json, sys',
    'mods = {"docx": "docx", "pil": "PIL", "reportlab": "reportlab", "pypdf": "pypdf"}',
    'pkgs = {k: (importlib.util.find_spec(v) is not None) for k, v in mods.items()}',
    'print(json.dumps({"version": sys.version.split()[0], "packages": pkgs}))',
  ].join('\n');

  const pyRes = await new Promise<{ ok: boolean; version: string; packages: EnvStatus['packages'] }>((resolve) => {
    const child = spawn(pyCmd, ['-c', probeScript], { windowsHide: true });
    let stdout = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.on('error', () => resolve({ ok: false, version: '', packages: { docx: false, pil: false, reportlab: false, pypdf: false } }));
    child.on('close', (code) => {
      if (code === 0 && stdout.trim()) {
        try {
          const parsed = JSON.parse(stdout.trim()) as { version?: string; packages?: Partial<EnvStatus['packages']> };
          resolve({
            ok: true,
            version: parsed.version || '',
            packages: {
              docx: Boolean(parsed.packages?.docx),
              pil: Boolean(parsed.packages?.pil),
              reportlab: Boolean(parsed.packages?.reportlab),
              pypdf: Boolean(parsed.packages?.pypdf),
            },
          });
          return;
        } catch {
          // ignore parse error
        }
      }
      resolve({ ok: false, version: '', packages: { docx: false, pil: false, reportlab: false, pypdf: false } });
    });
  });

  const pdfSkillDir = path.resolve(PLUGIN_ROOT, '..', 'book-pdf-style', 'skills', 'local-book-pdf-style');
  const pdfSkillReady =
    (await exists(path.join(pdfSkillDir, 'build.py'))) &&
    (await exists(path.join(pdfSkillDir, 'bin', 'check.py')));

  const pkgNames: Array<[keyof EnvStatus['packages'], string]> = [
    ['docx', 'python-docx'],
    ['pil', 'pillow'],
    ['reportlab', 'reportlab'],
    ['pypdf', 'pypdf'],
  ];
  const missingPackages = pkgNames.filter(([k]) => !pyRes.packages[k]).map(([, pipName]) => pipName);
  const allReady = pyRes.ok && missingPackages.length === 0 && pdfSkillReady;
  const installHint = missingPackages.length > 0 ? `${pyCmd} -m pip install ${missingPackages.join(' ')}` : '';

  const val: EnvStatus = {
    pythonCmd: pyCmd,
    pythonOk: pyRes.ok,
    pythonVersion: pyRes.version,
    packages: pyRes.packages,
    pdfSkillReady,
    allReady,
    missingPackages,
    installHint,
    checkedAt: new Date().toISOString(),
  };
  cachedEnvStatus = { at: Date.now(), val };
  return val;
}


export function assertInsideProject(projectDir: string, targetPath: string): string {
  const root = path.resolve(projectDir);
  const resolvedTarget = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(root, targetPath);
  const rel = path.relative(root, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`拒绝访问项目目录之外的路径: ${targetPath}`);
  }
  return resolvedTarget;
}

export async function generateThumbnailsBatch(imagePaths: string[], maxSide: number): Promise<Record<string, { dataUrl?: string; width?: number; height?: number; error?: string }>> {
  if (imagePaths.length === 0) return {};
  const pyCode = [
    'import base64, io, json, os, sys',
    'from PIL import Image',
    'payload = json.loads(sys.stdin.read())',
    'max_side = int(payload["max_side"])',
    'out = {}',
    'for p in payload["paths"]:',
    '    try:',
    '        with Image.open(p) as im:',
    '            w, h = im.size',
    '            fmt = "PNG" if p.lower().endswith(".png") and im.mode in ("RGBA", "LA") else "JPEG"',
    '            if fmt == "JPEG" and im.mode != "RGB":',
    '                im = im.convert("RGB")',
    '            im.thumbnail((max_side, max_side))',
    '            buf = io.BytesIO()',
    '            if fmt == "JPEG":',
    '                im.save(buf, format="JPEG", quality=78, optimize=True)',
    '                mime = "image/jpeg"',
    '            else:',
    '                im.save(buf, format="PNG", optimize=True)',
    '                mime = "image/png"',
    '            b64 = base64.b64encode(buf.getvalue()).decode("ascii")',
    '            out[p] = {"width": w, "height": h, "dataUrl": f"data:{mime};base64,{b64}"}',
    '    except Exception as e:',
    '        out[p] = {"error": str(e)}',
    'print(json.dumps(out, ensure_ascii=False))',
  ].join('\n');

  const pyCmd = await resolvePythonCommand();
  const res = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(pyCmd, ['-c', pyCode], {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (err) => resolve({ code: 1, stdout: '', stderr: String(err) }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(JSON.stringify({ paths: imagePaths, max_side: maxSide }));
    child.stdin.end();
  });

  if (res.code === 0 && res.stdout.trim()) {
    try {
      return JSON.parse(res.stdout) as Record<string, { dataUrl?: string; width?: number; height?: number; error?: string }>;
    } catch {
      return {};
    }
  }
  return {};
}

let cachedBrowserExe: string | null | undefined = undefined;

export async function findHeadlessBrowserExecutable(): Promise<string | null> {
  if (cachedBrowserExe !== undefined) return cachedBrowserExe;
  const candidates: string[] = [];
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const pwDir = path.join(localAppData, 'ms-playwright');
    const dirs = await fs.readdir(pwDir).catch(() => [] as string[]);
    for (const d of dirs.sort().reverse()) {
      if (d.startsWith('chromium-')) {
        candidates.push(path.join(pwDir, d, 'chrome-win64', 'chrome.exe'));
        candidates.push(path.join(pwDir, d, 'chrome-linux', 'chrome'));
      }
    }
  }
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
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

export async function listDirInfo(targetDir?: string) {
  const drives: string[] = [];
  if (process.platform === 'win32') {
    for (const letter of 'CDEFGHIJKL'.split('')) {
      const dp = `${letter}:\\`;
      if (await isDir(dp)) drives.push(dp);
    }
  } else {
    drives.push('/');
  }

  const fallback = process.cwd();
  const current = targetDir?.trim() ? path.resolve(targetDir.trim()) : fallback;
  const validCurrent = (await isDir(current)) ? current : fallback;
  const parent = path.dirname(validCurrent);
  const parentDir = parent !== validCurrent ? parent : null;

  const subdirs: Array<{ name: string; path: string; isBook: boolean }> = [];
  try {
    const entries = await fs.readdir(validCurrent, { withFileTypes: true });
    for (const ent of entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === '$RECYCLE.BIN' || ent.name === 'System Volume Information') continue;
      const full = path.join(validCurrent, ent.name);
      subdirs.push({
        name: ent.name,
        path: full,
        isBook: await isBookProjectDir(full),
      });
    }
  } catch {
    // 忽略无权限目录
  }

  return {
    currentDir: validCurrent,
    parentDir,
    drives,
    subdirs: subdirs.slice(0, 80),
  };
}

