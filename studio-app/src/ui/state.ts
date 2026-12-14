import { App } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import type {
  BuildResult,
  CheckResult,
  DiscoveredProject,
  EnvStatus,
  ProjectOverview,
  ProjectRegistries,
  VisualAssetsData,
} from './types.js';

export const actions = {
  renderAll: () => {},
  loadProject: async (_dir: string) => {},
  fetchRegistries: async (_forceResetForm?: boolean) => {},
  fetchVisualAssets: async (_forceReset?: boolean) => {},
  runScriptCheck: async () => {},
  switchTab: (_tab: 'overview' | 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver') => {},
  renderPipeline: () => {},
  openNewBookWizard: () => {},
};

export const state: {
  version: 'v1' | 'v2';
  activeTab: 'overview' | 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver';
  projects: DiscoveredProject[];
  project: ProjectOverview | null;
  selectedStageId: string | null;
  autoRefresh: boolean;
  lastSyncedAt: string;
  stagePreview: {
    stageId: string;
    path: string;
    label: string;
    exists: boolean;
    loading: boolean;
    content: string;
    error: string;
    suggestion: string;
  } | null;
  chartMode: 'bars' | 'cumulative';
  toneMetricTab: 'cv' | 'subhead' | 'dash';
  chapterSearch: string;
  checkResult: CheckResult | null;
  issueFilter: 'high' | 'all' | 'ERROR' | 'ai_flavor' | 'hook' | 'term' | 'long_sentence';
  issueGroupByFile: boolean;
  checking: boolean;
  canMessage: boolean;
  registries: ProjectRegistries | null;
  loadingRegistries: boolean;
  regKind: 'sources' | 'roster' | 'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon';
  regStatusFilter: string;
  regSearch: string;
  regAddOpen: boolean;
  envStatus: EnvStatus | null;
  checkingEnv: boolean;
  generatingNote: boolean;
  savingSnapshot: boolean;
  chapterGroupByPart: boolean;
  flyleafPreviewUrl: string;
  flyleafPreviewFor: string;
  visuals: VisualAssetsData | null;
  loadingVisuals: boolean;
  coverForm: {
    cover: string;
    coverAccent: string;
    sellingPoints: string;
    stylePreset: 'oriental' | 'architectural' | 'humanist' | 'prism';
    coverStyle: string;
  };
  deliverForm: {
    title: string;
    subtitle: string;
    author: string;
    filePrefix: string;
    slug: string;
    htmlPreset: 'song' | 'magazine' | 'business' | 'warm';
    pageSize: 'a4' | 'b5' | '16k';
    cover: string;
    flyleafImage: string;
    flyleafImageBase64: string;
    flyleafImageName: string;
    flyleafCaption: string;
    stripCites: boolean;
    regenPdfMd: boolean;
  };
  buildingTarget: string | null;
  buildResult: BuildResult | null;
} = {
  version: 'v2',
  activeTab: 'overview',
  projects: [],
  project: null,
  selectedStageId: null,
  autoRefresh: true,
  lastSyncedAt: '',
  stagePreview: null,
  chartMode: 'bars',
  toneMetricTab: 'cv',
  chapterSearch: '',
  checkResult: null,
  issueFilter: 'high',
  issueGroupByFile: true,
  checking: false,
  canMessage: false,
  registries: null,
  loadingRegistries: false,
  regKind: 'sources',
  regStatusFilter: 'all',
  regSearch: '',
  regAddOpen: false,
  envStatus: null,
  checkingEnv: false,
  generatingNote: false,
  savingSnapshot: false,
  chapterGroupByPart: true,
  flyleafPreviewUrl: '',
  flyleafPreviewFor: '',
  visuals: null,
  loadingVisuals: false,
  coverForm: {
    cover: '',
    coverAccent: '',
    sellingPoints: '',
    stylePreset: 'architectural',
    coverStyle: '',
  },
  deliverForm: {
    title: '',
    subtitle: '',
    author: '',
    filePrefix: '',
    slug: '',
    htmlPreset: 'song',
    pageSize: 'a4',
    cover: '',
    flyleafImage: '',
    flyleafImageBase64: '',
    flyleafImageName: '',
    flyleafCaption: '',
    stripCites: true,
    regenPdfMd: false,
  },
  buildingTarget: null,
  buildResult: null,
};

export const reqTokens = {
  project: 0,
  registries: 0,
  visuals: 0,
  check: 0,
};

export const app = new App({ name: '非虚构畅销书创作工坊', version: '0.2.0' }, {});

export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function showBanner(msg: string | null) {
  const box = el('bannerMsg');
  const txt = el('bannerText');
  if (!msg) {
    box.classList.add('hidden');
    txt.textContent = '';
    return;
  }
  txt.textContent = msg;
  box.classList.remove('hidden');
}

export function toFileUri(winOrPosixPath: string): string {
  const normalized = winOrPosixPath.replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(normalized)) {
    return `file:///${normalized}`;
  }
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

export async function openFileInAuxPane(filePath: string) {
  try {
    const res = (await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: toFileUri(filePath) },
      } as unknown as Parameters<typeof app.request>[0],
      z.object({ isError: z.boolean().optional() }).passthrough() as unknown as Parameters<typeof app.request>[1],
    )) as { isError?: boolean } | undefined;
    if (res?.isError) {
      showBanner(`当前视图不支持侧边栏打开文件：${filePath}`);
    }
  } catch {
    showBanner(`打开文件失败（当前宿主可能不支持 fileView 侧边栏）：${filePath}`);
  }
}

export async function sendPromptToChat(text: string) {
  if (!state.canMessage) {
    showBanner('当前为全局视图，无所属对话；请在会话内打开本面板以直接发送创作指令。');
    return;
  }
  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text }],
    });
    showBanner('已将指令发送至当前对话。');
  } catch (err) {
    showBanner(`发送消息失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ==================== 模态框、立项向导与内嵌编辑器 ==================== */

export function resetClientStateToInitial() {
  reqTokens.project++;
  reqTokens.registries++;
  reqTokens.visuals++;
  reqTokens.check++;
  state.version = 'v2';
  state.activeTab = 'overview';
  state.projects = [];
  state.project = null;
  state.selectedStageId = null;
  state.autoRefresh = true;
  state.lastSyncedAt = '';
  state.stagePreview = null;
  state.chartMode = 'bars';
  state.toneMetricTab = 'cv';
  state.chapterSearch = '';
  state.checkResult = null;
  state.issueFilter = 'all';
  state.checking = false;
  state.registries = null;
  state.loadingRegistries = false;
  state.regKind = 'sources';
  state.regStatusFilter = 'all';
  state.regSearch = '';
  state.regAddOpen = false;
  state.envStatus = null;
  state.checkingEnv = false;
  state.generatingNote = false;
  state.savingSnapshot = false;
  state.chapterGroupByPart = true;
  state.flyleafPreviewUrl = '';
  state.flyleafPreviewFor = '';
  state.visuals = null;
  state.loadingVisuals = false;
  state.coverForm = {
    cover: '',
    coverAccent: '',
    sellingPoints: '',
    stylePreset: 'architectural',
    coverStyle: '',
  };
  state.deliverForm = {
    title: '',
    subtitle: '',
    author: '',
    filePrefix: '',
    slug: '',
    htmlPreset: 'song',
    pageSize: 'a4',
    cover: '',
    flyleafImage: '',
    flyleafImageBase64: '',
    flyleafImageName: '',
    flyleafCaption: '',
    stripCites: true,
    regenPdfMd: false,
  };
  state.buildingTarget = null;
  state.buildResult = null;
}

