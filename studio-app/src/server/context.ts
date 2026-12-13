import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RecentState } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_URI = 'ui://bestseller-book/studio.html';

function parseArgs(argv: string[]) {
  let pluginRoot = path.resolve(__dirname, '../..');
  let dataDir = path.join(pluginRoot, '.studio-data');
  for (const arg of argv) {
    if (arg.startsWith('--plugin-root=')) {
      pluginRoot = path.resolve(arg.slice('--plugin-root='.length));
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = path.resolve(arg.slice('--data-dir='.length));
    }
  }
  return { pluginRoot, dataDir };
}

export const { pluginRoot: PLUGIN_ROOT, dataDir: DATA_DIR } = parseArgs(process.argv.slice(2));
export const RECENT_FILE = path.join(DATA_DIR, 'recent.json');

export async function loadRecentState(): Promise<RecentState> {
  try {
    const raw = await fs.readFile(RECENT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as RecentState;
    return {
      lastProjectDir: parsed.lastProjectDir,
      recentProjects: Array.isArray(parsed.recentProjects) ? parsed.recentProjects : [],
      preferredVersion: parsed.preferredVersion === 'v1' ? 'v1' : 'v2',
      freshStart: Boolean(parsed.freshStart),
    };
  } catch {
    return { recentProjects: [], preferredVersion: 'v2', freshStart: false };
  }
}

export async function saveRecentProject(projectDir: string, version?: 'v1' | 'v2'): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const state = await loadRecentState();
    const normalized = path.resolve(projectDir);
    const list = [normalized, ...state.recentProjects.filter((p) => path.resolve(p) !== normalized)].slice(0, 12);
    const next: RecentState = {
      lastProjectDir: normalized,
      recentProjects: list,
      preferredVersion: version ?? state.preferredVersion ?? 'v2',
      freshStart: false,
    };
    await fs.writeFile(RECENT_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // 忽略持久化失败，不阻塞主流程
  }
}

let cachedPythonCmd: string | null = null;


export async function savePreferredVersion(version: 'v1' | 'v2'): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const state = await loadRecentState();
    const next: RecentState = {
      ...state,
      preferredVersion: version,
    };
    await fs.writeFile(RECENT_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // 忽略持久化失败
  }
}

export async function resetStudioPersistedState(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true }).catch(() => []);
  for (const ent of entries) {
    if (ent.isFile() && ent.name !== 'recent.json') {
      await fs.unlink(path.join(DATA_DIR, ent.name)).catch(() => undefined);
    }
  }
  const freshState: RecentState = {
    recentProjects: [],
    preferredVersion: 'v2',
    freshStart: true,
  };
  await fs.writeFile(RECENT_FILE, JSON.stringify(freshState, null, 2), 'utf8');
}


export async function readAppHtml(): Promise<string> {
  const overridePath = process.env.BESTSELLER_APP_HTML;
  const htmlPath = overridePath
    ? path.resolve(overridePath)
    : path.join(PLUGIN_ROOT, 'studio-app', 'dist', 'app.html');
  return fs.readFile(htmlPath, 'utf8');
}
