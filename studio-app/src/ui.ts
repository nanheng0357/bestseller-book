import { applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { hideTooltip } from './ui/charts.js';
import {
  closeModal,
  openAlertsModal,
  openNewBookWizard,
  openResetStudioConfirm,
} from './ui/modals.js';
import { openGlobalSearchModal } from './ui/p4modals.js';
import { renderPipeline, renderTopState } from './ui/pipeline.js';
import { actions, app, el, reqTokens, showBanner, state } from './ui/state.js';
import { renderChaptersTab } from './ui/tabs/chapters.js';
import { renderCheckTab } from './ui/tabs/check.js';
import { renderDeliverTab, syncDeliverFormFromRegistries } from './ui/tabs/deliver.js';
import { renderOverviewTab } from './ui/tabs/overview.js';
import { renderRegistriesTab } from './ui/tabs/registries.js';
import { fetchVisualAssets, renderVisualsTab } from './ui/tabs/visuals.js';
import type {
  CheckResult,
  DiscoveredProject,
  ProjectOverview,
  ProjectRegistries,
  StudioPayload,
} from './ui/types.js';

function renderAll() {
  hideTooltip();
  renderTopState();
  renderPipeline();

  el('tab-overview').classList.toggle('hidden', state.activeTab !== 'overview');
  el('tab-chapters').classList.toggle('hidden', state.activeTab !== 'chapters');
  el('tab-check').classList.toggle('hidden', state.activeTab !== 'check');
  el('tab-registries').classList.toggle('hidden', state.activeTab !== 'registries');
  el('tab-visuals').classList.toggle('hidden', state.activeTab !== 'visuals');
  el('tab-deliver').classList.toggle('hidden', state.activeTab !== 'deliver');

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  renderOverviewTab();
  renderChaptersTab();
  renderCheckTab();
  renderRegistriesTab();
  renderVisualsTab();
  renderDeliverTab();
}

async function fetchRegistries(forceResetForm = false) {
  if (!state.project) return;
  const targetDir = state.project.projectDir;
  const token = ++reqTokens.registries;
  state.loadingRegistries = true;
  if (state.activeTab === 'registries') renderRegistriesTab();
  if (state.activeTab === 'deliver') renderDeliverTab();
  try {
    const res = await app.callServerTool({
      name: 'get_registries',
      arguments: { project_dir: targetDir },
    });
    if (token !== reqTokens.registries || state.project?.projectDir !== targetDir) return;
    const sc = res.structuredContent as { registries?: ProjectRegistries } | undefined;
    if (sc?.registries) {
      const changedProject = state.registries?.projectDir !== sc.registries.projectDir;
      state.registries = sc.registries;
      if (sc.registries.envStatus) state.envStatus = sc.registries.envStatus;
      if (forceResetForm || changedProject || !state.deliverForm.title) {
        syncDeliverFormFromRegistries(sc.registries);
      }
    }
  } catch (err) {
    if (token === reqTokens.registries) {
      showBanner(`读取登记簿失败：${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    if (token === reqTokens.registries) {
      state.loadingRegistries = false;
      renderAll();
    }
  }
}


async function loadProject(projectDir: string) {
  if (!projectDir.trim()) return;
  showBanner(null);
  const token = ++reqTokens.project;
  reqTokens.registries++;
  reqTokens.visuals++;
  reqTokens.check++;
  state.loadingRegistries = false;
  state.loadingVisuals = false;
  state.checking = false;
  try {
    const res = await app.callServerTool({
      name: 'get_project_overview',
      arguments: { project_dir: projectDir.trim(), version: state.version },
    });
    if (token !== reqTokens.project) return;
    const sc = res.structuredContent as { activeProject?: ProjectOverview } | undefined;
    if (sc?.activeProject) {
      state.project = sc.activeProject;
      if (sc.activeProject.lockedVersion) {
        state.version = sc.activeProject.lockedVersion;
      }
      state.selectedStageId = null;
      state.checkResult = null;
      state.registries = null;
      state.visuals = null;
      state.buildResult = null;
      if (!state.projects.some((p) => p.path === sc.activeProject!.projectDir)) {
        state.projects.unshift({
          path: sc.activeProject.projectDir,
          name: sc.activeProject.projectName,
          hasStatus: sc.activeProject.status.exists,
          hasDrafts: sc.activeProject.stats.chapterCount > 0,
          hasBriefs: sc.activeProject.stats.briefCount > 0,
          draftCount: sc.activeProject.stats.chapterCount,
          currentStage: `Stage ${sc.activeProject.currentStageId}`,
        });
      }
      renderAll();
      if (state.activeTab === 'registries' || state.activeTab === 'deliver') {
        fetchRegistries(true);
      } else if (state.activeTab === 'visuals') {
        fetchVisualAssets(true);
      }
    }
  } catch (err) {
    if (token === reqTokens.project) {
      showBanner(`加载目录失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

async function rescanProjects() {
  showBanner(null);
  try {
    const res = await app.callServerTool({
      name: 'scan_projects',
      arguments: {},
    });
    const sc = res.structuredContent as { projects?: DiscoveredProject[] } | undefined;
    state.projects = sc?.projects ?? [];
    if (!state.project && state.projects.length > 0) {
      await loadProject(state.projects[0].path);
    } else {
      renderAll();
    }
    showBanner(`扫描完成，共发现 ${state.projects.length} 个书籍项目。`);
  } catch (err) {
    showBanner(`扫描失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function runScriptCheck() {
  if (!state.project || state.checking) return;
  const targetDir = state.project.projectDir;
  const token = ++reqTokens.check;
  state.checking = true;
  showBanner(null);
  renderCheckTab();
  try {
    const res = await app.callServerTool({
      name: 'run_check',
      arguments: {
        project_dir: targetDir,
        version: state.version,
      },
    });
    if (token !== reqTokens.check || state.project?.projectDir !== targetDir) return;
    const sc = res.structuredContent as { checkResult?: CheckResult } | undefined;
    if (sc?.checkResult) {
      state.checkResult = sc.checkResult;
      state.issueFilter = 'all';
    }
  } catch (err) {
    if (token === reqTokens.check) {
      showBanner(`运行 check.py 失败：${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    if (token === reqTokens.check) {
      state.checking = false;
      renderAll();
    }
  }
}

function applyPayload(payload: StudioPayload | undefined) {
  if (!payload) return;
  if (payload.preferredVersion === 'v1' || payload.preferredVersion === 'v2') {
    state.version = payload.preferredVersion;
  }
  if (Array.isArray(payload.discoveredProjects)) {
    state.projects = payload.discoveredProjects;
  }
  if (payload.activeProject !== undefined) {
    state.project = payload.activeProject;
    if (payload.activeProject?.lockedVersion && !payload.preferredVersion) {
      state.version = payload.activeProject.lockedVersion;
    }
  }
  if (payload.loadError) {
    showBanner(payload.loadError);
  }
  renderAll();
}

function switchTab(tab: 'overview' | 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver') {
  state.activeTab = tab;
  renderAll();
  if (
    (tab === 'registries' || tab === 'deliver') &&
    state.project &&
    (!state.registries || state.registries.projectDir !== state.project.projectDir)
  ) {
    fetchRegistries(true);
  } else if (tab === 'visuals' && state.project && (!state.visuals || state.visuals.projectDir !== state.project.projectDir)) {
    fetchVisualAssets(true);
  }
}


function wireEvents() {
  el('bannerClose').addEventListener('click', () => showBanner(null));
  el('btnV1').addEventListener('click', () => {
    state.version = 'v1';
    renderAll();
    app.callServerTool({ name: 'set_preferred_version', arguments: { version: 'v1' } }).catch(() => undefined);
  });
  el('btnV2').addEventListener('click', () => {
    state.version = 'v2';
    renderAll();
    app.callServerTool({ name: 'set_preferred_version', arguments: { version: 'v2' } }).catch(() => undefined);
  });
  window.addEventListener('scroll', hideTooltip, true);
  el('btnRefresh').addEventListener('click', () => {
    if (state.project) loadProject(state.project.projectDir);
    else rescanProjects();
  });
  el('btnResetStudio').addEventListener('click', openResetStudioConfirm);
  el('btnScan').addEventListener('click', rescanProjects);
  el('btnLoadPath').addEventListener('click', () => {
    loadProject(el<HTMLInputElement>('projectPathInput').value);
  });
  el<HTMLSelectElement>('projectSelect').addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    if (val) loadProject(val);
  });
  el('modalClose').addEventListener('click', closeModal);
  el('modalBackdrop').addEventListener('click', (e) => {
    if (e.target === el('modalBackdrop')) closeModal();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('modalBackdrop').classList.contains('hidden')) {
      closeModal();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openGlobalSearchModal(state.project);
    }
  });
  el('btnGlobalSearch').addEventListener('click', () => openGlobalSearchModal(state.project));
  el('btnNewBook').addEventListener('click', openNewBookWizard);
  el('alertBellBtn').addEventListener('click', openAlertsModal);
  el('btnFooterCheck').addEventListener('click', () => switchTab('check'));
  el('btnFooterDeliver').addEventListener('click', () => switchTab('deliver'));

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab as 'overview' | 'chapters' | 'check' | 'registries' | 'visuals' | 'deliver';
      switchTab(tab);
    });
  });
}


actions.renderAll = renderAll;
actions.loadProject = loadProject;
actions.fetchRegistries = fetchRegistries;
actions.fetchVisualAssets = fetchVisualAssets;
actions.runScriptCheck = runScriptCheck;
actions.switchTab = switchTab;
actions.renderPipeline = renderPipeline;
actions.openNewBookWizard = openNewBookWizard;

async function bootstrap() {
  wireEvents();

  app.ontoolresult = (result) => {
    applyPayload(result.structuredContent as StudioPayload | undefined);
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };

  await app.connect();

  const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
  state.canMessage = Boolean(caps?.message);

  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  renderAll();
}

bootstrap().catch((err) => {
  showBanner(`界面初始化异常：${err instanceof Error ? err.message : String(err)}`);
});
