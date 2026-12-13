import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  APP_URI,
  PLUGIN_ROOT,
  loadRecentState,
  readAppHtml,
  resetStudioPersistedState,
  savePreferredVersion,
  saveRecentProject,
} from './server/context.js';
import {
  compareChapterNames,
  extractFirstHeading,
  loadBookMeta,
  parseBookSourceFrontMatter,
  parseStatusMarkdown,
  resolveOrSaveFlyleafImage,
  saveBookMeta,
  syncBookSourceFrontMatter,
  toPortableBookSourcePath,
} from './server/metadata.js';
import { buildDeliverable, runCheckScript } from './server/runner.js';
import {
  exportProjectArchive,
  applyGlobalReplace,
  previewGlobalReplace,
  readBlurbPackage,
  readHtmlPreview,
  saveBlurbPackage,
  undoGlobalReplace,
} from './server/p3tools.js';
import {
  auditProjectHealth,
  createChapterScaffold,
  exportMergedMarkdown,
  exportSampleBundle,
  readClaimsAndReports,
  renameChapterFile,
  saveClaimsFile,
  saveReviewChecklist,
  searchProjectText,
  updateProjectStatus,
} from './server/p4tools.js';
import {
  inspectEpubDeliverable,
  inspectPdfDeliverable,
  listDraftSnapshots,
  reorderChapters,
  restoreDraftSnapshot,
  saveDraftSnapshot,
} from './server/p5tools.js';
import {
  batchImportWordlist,
  cleanUnusedImages,
  cloneProjectConfig,
  generatePromoKit,
  optimizeProjectImages,
  renderQuoteCard,
  uploadVisualImage,
} from './server/p6tools.js';
import { buildProjectOverview, getProjectRegistries, scanProjects } from './server/scanner.js';
import {
  assertInsideProject,
  checkRuntimeEnvironment,
  exists,
  generateThumbnailsBatch,
  isBookProjectDir,
  isDir,
  listDirInfo,
  resolvePythonCommand,
} from './server/utils.js';

const server = new McpServer({
  name: 'bestseller-book-studio',
  version: '0.1.0',
});

registerAppResource(
  server,
  'Bestseller Book Studio UI',
  APP_URI,
  {
    description: '非虚构畅销书创作工坊可视化面板',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = await readAppHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
        },
      ],
    };
  },
);

registerAppTool(
  server,
  'open_studio',
  {
    title: '畅销书创作工坊',
    description: '打开非虚构畅销书创作工坊可视化面板，查看阶段进度、章节字数与审稿状态',
    inputSchema: {
      project_dir: z.string().optional().describe('可选：书籍项目根目录路径'),
      workspace_dirs: z.array(z.string()).optional().describe('可选：额外扫描的工作区目录列表'),
      version: z.enum(['v1', 'v2']).optional().describe('可选：默认使用的技能版本 v1 或 v2'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '畅销书创作工坊' },
          { type: 'global', title: '畅销书创作工坊' },
        ],
      },
    },
  },
  async ({ project_dir, workspace_dirs, version }) => {
    const recent = await loadRecentState();
    const isFreshEmpty = Boolean(recent.freshStart && !project_dir);
    const discovered = isFreshEmpty ? [] : await scanProjects(workspace_dirs ?? []);
    let activeVersion = version ?? recent.preferredVersion ?? 'v2';

    let targetDir = project_dir ? path.resolve(project_dir) : undefined;
    if (!isFreshEmpty && !targetDir && recent.lastProjectDir && (await isBookProjectDir(recent.lastProjectDir))) {
      targetDir = recent.lastProjectDir;
    }
    if (!isFreshEmpty && !targetDir && discovered.length > 0) {
      targetDir = discovered[0].path;
    }

    let overview: Awaited<ReturnType<typeof buildProjectOverview>> | null = null;
    let loadError: string | null = null;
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

    const summaryText = overview
      ? `已打开《${overview.projectName}》（${overview.projectDir}），当前 Stage ${overview.currentStageId}，已有初稿 ${overview.stats.chapterCount} 章（${overview.stats.totalChars} 字）。`
      : `已打开非虚构畅销书创作工坊，共发现 ${discovered.length} 个书籍项目。`;

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: {
        pluginRoot: PLUGIN_ROOT,
        preferredVersion: activeVersion,
        discoveredProjects: discovered,
        activeProject: overview,
        loadError,
      },
    };
  },
);

server.registerTool(
  'scan_projects',
  {
    title: '扫描书籍项目',
    description: '扫描指定工作区或默认目录下的非虚构畅销书项目',
    inputSchema: {
      workspace_dirs: z.array(z.string()).optional().describe('待扫描的目录列表'),
    },
  },
  async ({ workspace_dirs }) => {
    const projects = await scanProjects(workspace_dirs ?? []);
    return {
      content: [
        {
          type: 'text',
          text:
            projects.length > 0
              ? `发现 ${projects.length} 个书籍项目：\n` +
                projects.map((p) => `- ${p.name} (${p.path}) [${p.currentStage}]`).join('\n')
              : '未在默认目录或指定目录中发现包含 STATUS.md / drafts/ 的书籍项目。',
        },
      ],
      structuredContent: {
        projects,
      },
    };
  },
);

server.registerTool(
  'set_preferred_version',
  {
    title: '保存偏好创作版本',
    description: '仅供 UI 调用：持久化用户切换的 V1/V2 技能版本偏好',
    inputSchema: {
      version: z.enum(['v1', 'v2']),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ version }) => {
    await savePreferredVersion(version);
    return {
      content: [{ type: 'text', text: `已将偏好版本切换为 ${version.toUpperCase()}` }],
      structuredContent: { preferredVersion: version },
    };
  },
);

server.registerTool(
  'reset_studio_state',
  {
    title: '一键初始化工作台状态',
    description: '仅供 UI 调用：清空工作台历史记录、临时缓存与当前加载状态，恢复全新初始状态（不删除磁盘书籍文件夹）',
    inputSchema: {},
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    await resetStudioPersistedState();
    return {
      content: [{ type: 'text', text: '已一键初始化工作台，清空历史记录与临时缓存，当前处于全新初始状态。' }],
      structuredContent: {
        reset: true,
        preferredVersion: 'v2',
        discoveredProjects: [],
        activeProject: null,
      },
    };
  },
);

server.registerTool(
  'get_project_overview',
  {
    title: '读取书籍项目概览',
    description: '仅供 UI 调用：读取指定书籍目录的阶段、章节与词表状态',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
      version: z.enum(['v1', 'v2']).optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ project_dir, version }) => {
    const overview = await buildProjectOverview(project_dir);
    await saveRecentProject(project_dir, version);
    return {
      content: [{ type: 'text', text: `已加载《${overview.projectName}》` }],
      structuredContent: {
        activeProject: overview,
      },
    };
  },
);

server.registerTool(
  'run_check',
  {
    title: '运行书稿检查脚本',
    description: '仅供 UI 调用：对当前项目 drafts/ 运行 V1 或 V2 的 bin/check.py',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
      version: z.enum(['v1', 'v2']).default('v2'),
      max_sentence: z.number().optional(),
      no_hook_check: z.boolean().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ project_dir, version, max_sentence, no_hook_check }) => {
    const result = await runCheckScript({
      projectDir: project_dir,
      version,
      maxSentence: max_sentence,
      noHookCheck: no_hook_check,
    });
    return {
      content: [
        {
          type: 'text',
          text: `check.py (${version.toUpperCase()}) 执行完成：退出码 ${result.exitCode}，ERROR ${result.errorCount}，WARNING ${result.warningCount}`,
        },
      ],
      structuredContent: {
        checkResult: result,
      },
    };
  },
);

server.registerTool(
  'get_registries',
  {
    title: '读取登记簿与交付物状态',
    description: '仅供 UI 调用：读取 sources.txt、roster.txt 与 Stage 6 交付物清单',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ project_dir }) => {
    const registries = await getProjectRegistries(project_dir);
    return {
      content: [
        {
          type: 'text',
          text: `已读取登记簿：来源 ${registries.sources.length} 条，人物/案例 ${registries.roster.length} 条`,
        },
      ],
      structuredContent: {
        registries,
      },
    };
  },
);

server.registerTool(
  'build_deliverable',
  {
    title: '构建 Stage 6 交付物',
    description: '仅供 UI 调用：一键导出 DOCX / EPUB / 精装 HTML / 铜金排版 PDF 并执行验收',
    inputSchema: {
      project_dir: z.string().describe('书籍项目目录路径'),
      version: z.enum(['v1', 'v2']).default('v2'),
      target: z.enum(['docx', 'epub', 'html', 'pdf_sample', 'pdf', 'all']),
      title: z.string().min(1),
      subtitle: z.string().optional(),
      author: z.string().optional(),
      slug: z.string().optional(),
      file_prefix: z.string().optional(),
      html_preset: z.enum(['song', 'magazine', 'business', 'warm']).optional(),
      visual_theme: z.enum(['copper', 'business', 'warm', 'magazine']).optional(),
      page_size: z.enum(['a4', 'b5', '16k']).optional(),
      cover: z.string().optional(),
      flyleaf_image: z.string().optional(),
      flyleaf_image_base64: z.string().optional(),
      flyleaf_image_name: z.string().optional(),
      flyleaf_caption: z.string().optional(),
      strip_cites: z.boolean().optional(),
      regen_pdf_md: z.boolean().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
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
      regenPdfMd: args.regen_pdf_md,
    });
    const okCount = result.steps.filter((s) => s.ok).length;
    return {
      content: [
        {
          type: 'text',
          text: `构建完成 (${args.target})：${okCount}/${result.steps.length} 步成功`,
        },
      ],
      structuredContent: {
        buildResult: result,
      },
    };
  },
);

server.registerTool(
  'browse_dirs',
  {
    title: '浏览本地子目录',
    description: '仅供 UI 调用：列举盘符或指定目录下的直属子文件夹，用于选择新书存放目录',
    inputSchema: {
      target_dir: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ target_dir }) => {
    const info = await listDirInfo(target_dir);
    return {
      content: [{ type: 'text', text: `当前目录 ${info.currentDir}，含 ${info.subdirs.length} 个子文件夹` }],
      structuredContent: info,
    };
  },
);

server.registerTool(
  'create_dir',
  {
    title: '新建本地文件夹',
    description: '仅供 UI 调用：在指定父目录下创建新文件夹并返回最新目录列表',
    inputSchema: {
      parent_dir: z.string().min(1),
      folder_name: z.string().min(1),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ parent_dir, folder_name }) => {
    const cleanName = folder_name.trim();
    if (!cleanName || /[\\/:*?"<>|]/.test(cleanName) || cleanName === '.' || cleanName === '..') {
      throw new Error(`文件夹名称不合法: ${folder_name}`);
    }
    const parentResolved = path.resolve(parent_dir);
    if (!(await isDir(parentResolved))) {
      throw new Error(`父目录不存在: ${parentResolved}`);
    }
    const targetPath = path.join(parentResolved, cleanName);
    await fs.mkdir(targetPath, { recursive: true });
    const info = await listDirInfo(targetPath);
    return {
      content: [{ type: 'text', text: `已新建文件夹 ${targetPath}` }],
      structuredContent: {
        createdDir: targetPath,
        ...info,
      },
    };
  },
);

server.registerTool(
  'init_book_project',
  {
    title: '初始化新书项目骨架',
    description: '仅供 UI 调用：在工作台内创建新书目录、STATUS.md、立项草稿与初始词表',
    inputSchema: {
      project_dir: z.string().min(1),
      version: z.enum(['v1', 'v2']).default('v2'),
      brief: z.string().min(1),
      title: z.string().optional(),
      author: z.string().optional(),
      flyleaf_image_path: z.string().optional(),
      flyleaf_image_base64: z.string().optional(),
      flyleaf_image_name: z.string().optional(),
      flyleaf_caption: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const resolved = path.resolve(args.project_dir);
    if (await exists(path.join(resolved, 'STATUS.md')) || await exists(path.join(resolved, 'drafts'))) {
      throw new Error(`目标目录已包含书籍项目文件（STATUS.md 或 drafts/），请换一个目录名：${resolved}`);
    }

    await fs.mkdir(path.join(resolved, 'drafts', 'figs'), { recursive: true });
    await fs.mkdir(path.join(resolved, 'briefs'), { recursive: true });

    const briefClean = args.brief.trim();
    const authorClean = (args.author || '').trim();
    const flyleafCaptionClean = (args.flyleaf_caption || '').trim();
    const flyleafSavedPath = await resolveOrSaveFlyleafImage(resolved, {
      imagePath: args.flyleaf_image_path,
      imageBase64: args.flyleaf_image_base64,
      imageName: args.flyleaf_image_name,
    });
    const flyleafRel = flyleafSavedPath
      ? path.relative(resolved, flyleafSavedPath).replace(/\\/g, '/')
      : '';

    const inferredTitle =
      args.title?.trim() ||
      briefClean.split(/[。！？\n]/)[0].trim().slice(0, 24) ||
      path.basename(resolved);

    const today = new Date().toISOString().slice(0, 10);
    const statusLines = [
      `# 项目状态（STATUS.md）`,
      ``,
      `- 项目：${inferredTitle}`,
    ];
    if (authorClean) {
      statusLines.push(`- 作者：${authorClean}`);
    }
    statusLines.push(
      `- 当前阶段：Stage 0 选题立项（${args.version.toUpperCase()}）`,
      `- 最后更新：${today} 在创作工坊初始化项目骨架`,
      `- 已完成章节：暂无`,
      `- 待返工事项：无`,
      `- 阻塞问题：无`,
      `- 待用户确认事项：Stage 0《选题立项书》待生成与确认`,
      `- 下一步：根据用户核心设定完成读者画像、选题三问自检、3–5 本对标书拆解并输出 topic-brief.md`,
      `- 备注：版本锁定 ${args.version.toUpperCase()}`,
      ``,
    );
    const statusMd = statusLines.join('\n');

    const topicLines = [
      `# 选题立项原始设定（Stage 0）`,
      ``,
      `- 选定版本：${args.version.toUpperCase()}`,
      `- 暂定主题：${inferredTitle}`,
      `- 作者署名：${authorClean || '待定'}`,
    ];
    if (flyleafRel) {
      topicLines.push(`- 扉页引导图片：${flyleafRel}`);
      if (flyleafCaptionClean) {
        topicLines.push(`- 扉页引导文案：${flyleafCaptionClean.replace(/\r?\n/g, ' | ')}`);
      }
    }
    topicLines.push(
      `- 用户原始需求与核心设定：`,
      ``,
      briefClean,
      ``,
    );
    const topicMd = topicLines.join('\n');

    await fs.writeFile(path.join(resolved, 'STATUS.md'), statusMd, 'utf8');
    await fs.writeFile(path.join(resolved, 'topic-brief.md'), topicMd, 'utf8');
    await saveBookMeta(resolved, {
      author: authorClean,
      flyleafImage: flyleafSavedPath,
      flyleafCaption: flyleafCaptionClean,
    });
    await fs.writeFile(path.join(resolved, 'sources.txt'), '# 来源登记表（格式：S001 | 事实陈述 | 来源 | 已核实/待核实/无法核实）\n', 'utf8');
    await fs.writeFile(path.join(resolved, 'roster.txt'), '# 人物/案例登记表（格式：名字 | 首次出现章节 | 脱敏状态 | 备注）\n', 'utf8');
    await fs.writeFile(path.join(resolved, 'terms.txt'), '# 术语口径表（格式：标准词=别名1,别名2）\n', 'utf8');
    await fs.writeFile(path.join(resolved, 'banned.txt'), '# 禁用词表（每行一个，re: 开头为正则）\n', 'utf8');

    await saveRecentProject(resolved, args.version);
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已初始化新书项目《${inferredTitle}》(${resolved})` }],
      structuredContent: { activeProject: overview },
    };
  },
);

server.registerTool(
  'read_project_file',
  {
    title: '读取项目文本文件',
    description: '仅供 UI 调用：读取当前书籍项目内指定文本文件用于内嵌预览或编辑',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path }) => {
    const resolvedRoot = path.resolve(project_dir);
    const target = assertInsideProject(resolvedRoot, file_path);
    const fileExists = await exists(target);
    let content = '';
    if (fileExists) {
      const st = await fs.stat(target);
      if (st.size > 1024 * 1024) {
        throw new Error(`文件超过 1 MB，请在外部编辑器中打开：${target}`);
      }
      content = await fs.readFile(target, 'utf8');
    }
    return {
      content: [{ type: 'text', text: `已读取 ${path.relative(resolvedRoot, target)}` }],
      structuredContent: {
        filePath: target,
        relPath: path.relative(resolvedRoot, target).replace(/\\/g, '/'),
        exists: fileExists,
        content,
      },
    };
  },
);

server.registerTool(
  'save_project_file',
  {
    title: '保存项目文本文件',
    description: '仅供 UI 调用：把工作台编辑的内容写回当前书籍项目内的文件',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
      content: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path, content }) => {
    const resolvedRoot = path.resolve(project_dir);
    const target = assertInsideProject(resolvedRoot, file_path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    return {
      content: [{ type: 'text', text: `已保存 ${path.relative(resolvedRoot, target)}` }],
      structuredContent: {
        saved: true,
        filePath: target,
        relPath: path.relative(resolvedRoot, target).replace(/\\/g, '/'),
      },
    };
  },
);

server.registerTool(
  'update_registry_entry',
  {
    title: '更新或追加登记簿条目',
    description: '仅供 UI 调用：安全更新或追加 sources.txt / roster.txt 中的单行记录并保留原有注释',
    inputSchema: {
      project_dir: z.string(),
      kind: z.enum(['sources', 'roster']),
      action: z.enum(['update', 'add']),
      line_no: z.number().optional(),
      col1: z.string(),
      col2: z.string(),
      col3: z.string(),
      col4: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, kind, action, line_no, col1, col2, col3, col4 }) => {
    const resolved = path.resolve(project_dir);
    const fileName = kind === 'sources' ? 'sources.txt' : 'roster.txt';
    const target = path.join(resolved, fileName);

    let raw = '';
    if (await exists(target)) {
      raw = await fs.readFile(target, 'utf8');
    } else {
      raw =
        kind === 'sources'
          ? '# 来源登记表（格式：S001 | 事实陈述 | 来源 | 已核实/待核实/无法核实）\n'
          : '# 人物/案例登记表（格式：名字 | 首次出现章节 | 脱敏状态 | 备注）\n';
    }

    const lines = raw.split(/\r?\n/);
    const clean = (s: string) => s.replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();

    if (action === 'update') {
      if (!line_no || line_no < 1 || line_no > lines.length) {
        throw new Error(`无效行号: ${line_no}`);
      }
      const newLine = [clean(col1), clean(col2), clean(col3), clean(col4 || '')].join(' | ');
      lines[line_no - 1] = newLine;
    } else {
      let idOrName = clean(col1);
      if (kind === 'sources' && !idOrName) {
        let maxNum = 0;
        for (const l of lines) {
          const m = l.trim().match(/^S(\d+)\s*\|/);
          if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
        idOrName = `S${String(maxNum + 1).padStart(3, '0')}`;
      }
      const newLine = [idOrName, clean(col2), clean(col3), clean(col4 || (kind === 'sources' ? '待核实' : ''))].join(' | ');
      while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      lines.push(newLine, '');
    }

    await fs.writeFile(target, lines.join('\n'), 'utf8');
    const registries = await getProjectRegistries(resolved);
    return {
      content: [{ type: 'text', text: `已更新 ${fileName}` }],
      structuredContent: { registries },
    };
  },
);

server.registerTool(
  'update_wordlist_entry',
  {
    title: '编辑项目词表条目',
    description: '仅供 UI 调用：安全增删改 terms.txt / banned.txt / required.txt 条目并保留注释行',
    inputSchema: {
      project_dir: z.string(),
      kind: z.enum(['terms', 'banned', 'required']),
      action: z.enum(['add', 'update', 'delete']),
      line_no: z.number().optional(),
      col1: z.string().optional(),
      col2: z.string().optional(),
      is_regex: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, kind, action, line_no, col1, col2, is_regex }) => {
    const resolved = path.resolve(project_dir);
    const fileMap: Record<'terms' | 'banned' | 'required', { file: string; header: string }> = {
      terms: { file: 'terms.txt', header: '# 术语口径表（格式：标准词=别名1,别名2）\n' },
      banned: { file: 'banned.txt', header: '# 禁用词表（每行一个，re: 开头为正则）\n' },
      required: { file: 'required.txt', header: '# 必备内容表（格式：触发 | 必备1,必备2；触发可用 re: 开头正则）\n' },
    };
    const meta = fileMap[kind];
    const target = path.join(resolved, meta.file);
    let raw = (await exists(target)) ? await fs.readFile(target, 'utf8') : meta.header;
    const lines = raw.split(/\r?\n/);

    const validatePythonRegex = async (pat: string) => {
      const pyCmd = await resolvePythonCommand();
      const res = await new Promise<{ code: number; stderr: string }>((resolve) => {
        const child = spawn(pyCmd, ['-c', 'import re, sys; re.compile(sys.argv[1])', pat], { windowsHide: true });
        let stderr = '';
        child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
        child.on('error', () => resolve({ code: 0, stderr: '' }));
        child.on('close', (code) => resolve({ code: code ?? 1, stderr }));
      });
      if (res.code !== 0) {
        throw new Error(`正则表达式语法有误：${res.stderr.trim().split('\n').pop() || pat}`);
      }
    };

    const cleanSingle = (s?: string) => (s || '').replace(/\r?\n/g, ' ').trim();

    if (action === 'delete') {
      if (!line_no || line_no < 1 || line_no > lines.length) {
        throw new Error(`无效行号: ${line_no}`);
      }
      lines.splice(line_no - 1, 1);
    } else {
      let c1 = cleanSingle(col1);
      const c2 = cleanSingle(col2);
      if (!c1) throw new Error('主词条不能为空');

      let formattedLine = '';
      if (kind === 'terms') {
        const std = c1.replace(/=/g, ' ').trim();
        const aliases = c2.replace(/，/g, ',').replace(/=/g, ' ').trim();
        if (action === 'add') {
          const dupIdx = lines.findIndex((l) => {
            const t = l.trim();
            if (!t || t.startsWith('#')) return false;
            const eq = t.indexOf('=');
            const curStd = (eq >= 0 ? t.slice(0, eq) : t).trim();
            return curStd.toLowerCase() === std.toLowerCase();
          });
          if (dupIdx >= 0) {
            if (aliases) {
              const existing = lines[dupIdx].trim();
              const eq = existing.indexOf('=');
              const oldAliases = eq >= 0 ? existing.slice(eq + 1).split(',').map((s) => s.trim()).filter(Boolean) : [];
              const addAliases = aliases.split(',').map((s) => s.trim()).filter(Boolean);
              const merged = Array.from(new Set([...oldAliases, ...addAliases])).join(',');
              lines[dupIdx] = `${std}=${merged}`;
              await fs.writeFile(target, lines.join('\n'), 'utf8');
            }
            const registries = await getProjectRegistries(resolved);
            return {
              content: [{ type: 'text', text: `术语「${std}」已在 ${meta.file} 中（已自动去重/合并）` }],
              structuredContent: { registries },
            };
          }
        }
        formattedLine = aliases ? `${std}=${aliases}` : std;
      } else if (kind === 'banned') {
        const useRe = Boolean(is_regex || c1.startsWith('re:'));
        const pat = c1.startsWith('re:') ? c1.slice(3).trim() : c1;
        if (useRe) await validatePythonRegex(pat);
        formattedLine = useRe ? `re:${pat}` : pat;
      } else {
        const useRe = Boolean(is_regex || c1.startsWith('re:'));
        const trig = (c1.startsWith('re:') ? c1.slice(3) : c1).replace(/\|/g, '｜').trim();
        if (useRe) await validatePythonRegex(trig);
        const reqItems = c2.replace(/，/g, ',').replace(/\|/g, '｜').trim();
        if (!reqItems) throw new Error('请填写必备内容条目');
        formattedLine = `${useRe ? `re:${trig}` : trig} | ${reqItems}`;
      }

      if (action === 'update') {
        if (!line_no || line_no < 1 || line_no > lines.length) {
          throw new Error(`无效行号: ${line_no}`);
        }
        lines[line_no - 1] = formattedLine;
      } else {
        while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
        lines.push(formattedLine, '');
      }
    }

    await fs.writeFile(target, lines.join('\n'), 'utf8');
    const registries = await getProjectRegistries(resolved);
    return {
      content: [{ type: 'text', text: `已更新 ${meta.file}` }],
      structuredContent: { registries },
    };
  },
);

server.registerTool(
  'save_tone_snapshot',
  {
    title: '保存 V2 去 AI 味结构快照',
    description: '仅供 UI 调用：将当前 check.py 结构报告保存为 tone-before.json 或 tone-after.json 用于前后对比图',
    inputSchema: {
      project_dir: z.string(),
      kind: z.enum(['before', 'after']),
      report: z.record(z.unknown()),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, kind, report }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
    const fileName = kind === 'before' ? 'tone-before.json' : 'tone-after.json';
    await fs.writeFile(path.join(resolved, fileName), JSON.stringify(report, null, 2), 'utf8');
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已保存 ${fileName}` }],
      structuredContent: {
        savedFile: fileName,
        toneSnapshots: overview.toneSnapshots,
      },
    };
  },
);

server.registerTool(
  'check_environment',
  {
    title: '检测 Stage 6 运行环境依赖',
    description: '仅供 UI 调用：检查 Python、python-docx、Pillow、reportlab、pypdf 与 book-pdf-style 是否就绪',
    inputSchema: {
      force: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ force }) => {
    const envStatus = await checkRuntimeEnvironment(Boolean(force));
    return {
      content: [
        {
          type: 'text',
          text: envStatus.allReady
            ? `运行环境就绪 (${envStatus.pythonCmd} ${envStatus.pythonVersion})`
            : `缺失依赖：${envStatus.missingPackages.join(', ') || 'book-pdf-style'}`,
        },
      ],
      structuredContent: { envStatus },
    };
  },
);

server.registerTool(
  'generate_delivery_note',
  {
    title: '生成或更新《交付说明.md》',
    description: '仅供 UI 调用：采集真实字数、章节统计、交付物路径、HTML 视觉增强配置与残留待核实项生成交付说明',
    inputSchema: {
      project_dir: z.string(),
      title: z.string().optional(),
      author: z.string().optional(),
      slug: z.string().optional(),
      version_label: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, title, author, slug, version_label }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);

    const overview = await buildProjectOverview(resolved);
    const reg = await getProjectRegistries(resolved);
    const bookMeta = await loadBookMeta(resolved);
    const finalTitle = (title || reg.defaults.title || overview.projectName).replace(/^[《「]|[》」]$/g, '').trim();
    const finalAuthor = (author || reg.defaults.author || '匿名作者').trim();
    const finalSlug = (slug || reg.defaults.slug || path.basename(resolved)).trim();
    const verLabel = (version_label || 'v1.0').trim();

    const charList = overview.chapters.map((c) => c.chars);
    const minChars = charList.length > 0 ? Math.min(...charList) : 0;
    const maxChars = charList.length > 0 ? Math.max(...charList) : 0;

    // 采集 [待核实] 片段与段落编统计
    const todoDetails: string[] = [];
    let partCount = 0;
    const draftsDir = path.join(resolved, 'drafts');
    if (await isDir(draftsDir)) {
      const files = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
      for (const f of files) {
        const txt = await fs.readFile(path.join(draftsDir, f), 'utf8').catch(() => '');
        const firstLine = txt.split(/\r?\n/).find((l) => l.trim()) || '';
        if (/^#*\s*第[一二三四五六七八九十0-9]+编/.test(firstLine.trim())) partCount++;
        const lines = txt.split(/\r?\n/);
        lines.forEach((ln, idx) => {
          if (ln.includes('[待核实]') && todoDetails.length < 20) {
            todoDetails.push(`${f}:${idx + 1} ${ln.trim().slice(0, 60)}`);
          }
        });
      }
    }

    const fmtSize = (b?: number) => {
      if (b === undefined) return '';
      if (b < 1024) return `${b} B`;
      if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
      return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    };
    const delivParts = overview.deliverables
      .filter((d) => d.exists && d.kind !== 'pdf_md')
      .map((d) => `${d.label}（\`${d.fileName}\`，${fmtSize(d.sizeBytes)}）`);
    const htmlInfo = overview.deliverables.find((d) => d.kind === 'html');
    const htmlTitleSlug = slug || ('book-' + crypto.createHash('md5').update(finalTitle, 'utf8').digest('hex').slice(0, 8));
    const storageKey = `ebook-${htmlTitleSlug}-v1`;
    const hasFlyleaf = Boolean(reg.defaults.flyleafImage || bookMeta.flyleafImage);

    // 保留旧交付说明里手工写过的出版配套包与变更日志
    const notePath = path.join(resolved, '交付说明.md');
    const prevFields: Record<string, string> = {};
    if (await exists(notePath)) {
      const oldRaw = await fs.readFile(notePath, 'utf8');
      for (const line of oldRaw.split(/\r?\n/)) {
        const m = line.match(/^[-*]\s*(出版配套包|审稿结论|变更日志|建议)[：:]\s*(.+)$/);
        if (m && m[2].trim()) prevFields[m[1]] = m[2].trim();
      }
    }

    const blurbMatch = (await fs.readdir(resolved).catch(() => [])).find((f) => /^(?:blurb|简介).*\.md$/i.test(f));
    const reviewMatch = (await fs.readdir(resolved).catch(() => [])).find((f) => /审稿报告|review/i.test(f));
    const blurbPkg = await readBlurbPackage(resolved).catch(() => null);
    const hasRichBlurb = Boolean(blurbPkg?.exists && (blurbPkg.blurb200 || blurbPkg.blurb50));
    const prevBlurbVal = prevFields['出版配套包'] && !/待补充/.test(prevFields['出版配套包'])
      ? prevFields['出版配套包']
      : '';

    const noteContent = [
      `# 交付说明`,
      ``,
      `- 书名：《${finalTitle}》`,
      `- 作者署名：${finalAuthor}`,
      `- 版本号：${verLabel}`,
      `- 总字数：${overview.stats.totalChars.toLocaleString('zh-CN')} 字 / 章节数：${overview.stats.chapterCount} 篇 / 单章字数区间：${minChars.toLocaleString('zh-CN')}–${maxChars.toLocaleString('zh-CN')} 字`,
      `- 交付文件：${delivParts.length > 0 ? delivParts.join('、') + ' + 本说明（`交付说明.md`）' : '尚未检测到已构建交付产物，请先在 Stage 6 构建后刷新'}`,
      `- 出版配套包：${prevBlurbVal || (hasRichBlurb ? `已附 \`blurb.md\`（含 200 字版 / 50 字版 / 作者简介）` : blurbMatch ? `已附 \`${blurbMatch}\`` : '待补充（可在 Stage 6 配套简介中填写或由 AI 生成）')}`,
      `- 审稿报告：${reviewMatch ? `\`${reviewMatch}\`` : '待补充'}`,
      `- 编辑标记已清除：终稿 DOCX / PDF / EPUB / HTML 均应以 \`--strip-cites\` 构建，确保正文无 \`【S001】\`/\`【S-new-N】\` 残留。`,
      `- 审稿结论：${prevFields['审稿结论'] || `当前共 ${overview.stats.chapterCount} 篇初稿（${overview.stats.figCount} 张配图资源，${overview.wordlists.sources.verified}/${overview.wordlists.sources.total} 条来源已核实）；请确认脚本检查 ERROR 已清零且人工十二项复核通过。`}`,
      `- 待确认事项：${todoDetails.length > 0 ? `共 ${todoDetails.length} 处残留 [待核实]：` + todoDetails.join('；') : '无（全文未检测到 [待核实] 标记）'}`,
      `- 变更日志：${prevFields['变更日志'] || `${new Date().toISOString().slice(0, 10)} 由创作工坊生成 ${verLabel} 交付说明`}`,
      `- 建议：${prevFields['建议'] || '正式出版或对外发布前，建议结合实际领域进行最终人工通读与合规复核。'}`,
      `- 精装 HTML 电子书：${htmlInfo?.exists ? `\`${htmlInfo.fileName}\`（${fmtSize(htmlInfo.sizeBytes)}）` : '尚未生成'}；章节解析统计：${overview.stats.chapterCount} 篇 / 分编 ${partCount} 编 / ${overview.stats.totalChars.toLocaleString('zh-CN')} 字；专属 \`localStorage\` 键：\`${storageKey}\`（或以 slug \`${finalSlug}\` 为准）；扉页引导弹窗：${hasFlyleaf ? '已配置自定义引导图' : '未配置（无开屏弹窗）'}。`,
      ``,
    ].join('\n');

    await fs.writeFile(notePath, noteContent, 'utf8');
    const nextOverview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已生成并保存《交付说明.md》` }],
      structuredContent: {
        notePath,
        content: noteContent,
        activeProject: nextOverview,
        deliverables: nextOverview.deliverables,
      },
    };
  },
);

server.registerTool(
  'get_visual_assets',
  {
    title: '扫描封面与章节插图资产',
    description: '仅供 UI 调用：扫描 drafts/figs 与封面图、解析章图引用关系与成品封面参数',
    inputSchema: {
      project_dir: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);

    const draftsDir = path.join(resolved, 'drafts');
    const figsDir = path.join(draftsDir, 'figs');
    const foundImages: Array<{ path: string; relToDrafts: string; relToRoot: string; name: string; location: 'figs' | 'root'; sizeBytes: number }> = [];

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
          location: 'figs',
          sizeBytes: st.size,
        });
      }
    }

    const rootEntries = await fs.readdir(resolved).catch(() => [] as string[]);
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
        location: 'root',
        sizeBytes: st.size,
      });
    }

    // 解析 drafts/ 中每章引用的图片
    const chapterCoverage: Array<{
      file: string;
      path: string;
      title: string;
      refs: Array<{ alt: string; src: string; exists: boolean }>;
    }> = [];
    const usedByMap = new Map<string, string[]>();
    const missingRefs: Array<{ chapter: string; alt: string; src: string }> = [];

    if (await isDir(draftsDir)) {
      const chFiles = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
      for (const cf of chFiles) {
        const fp = path.join(draftsDir, cf);
        const content = await fs.readFile(fp, 'utf8').catch(() => '');
        const title = extractFirstHeading(content, cf.replace(/\.(md|txt)$/i, ''));
        const refs: Array<{ alt: string; src: string; exists: boolean }> = [];
        const imgRe = /!\[(.*?)\]\((.*?)\)/g;
        let m: RegExpExecArray | null;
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

    const rasterPaths = foundImages.filter((i) => !i.name.toLowerCase().endsWith('.svg')).map((i) => i.path);
    const thumbs = await generateThumbnailsBatch(rasterPaths, 420);

    const images = foundImages.map((img) => {
      const th = thumbs[img.path];
      return {
        ...img,
        width: th?.width,
        height: th?.height,
        thumbUrl: th?.dataUrl || null,
        usedInChapters: usedByMap.get(path.resolve(img.path)) ?? [],
      };
    });

    const bookSourcePath = path.join(resolved, 'book_source.md');
    const frontMeta = (await exists(bookSourcePath))
      ? parseBookSourceFrontMatter(await fs.readFile(bookSourcePath, 'utf8'))
      : {};
    const statusPath = path.join(resolved, 'STATUS.md');
    const statusParsed = (await exists(statusPath))
      ? parseStatusMarkdown(await fs.readFile(statusPath, 'utf8'))
      : {};
    const bookMeta = await loadBookMeta(resolved);

    return {
      content: [{ type: 'text', text: `已扫描视觉资产：${images.length} 张图片，${chapterCoverage.length} 章节` }],
      structuredContent: {
        visuals: {
          projectDir: resolved,
          images,
          chapterCoverage,
          missingRefs,
          coverMeta: {
            hasBookSource: await exists(bookSourcePath),
            title: (frontMeta.title || statusParsed.project || path.basename(resolved)).replace(/^[《「]|[》」]$/g, '').trim(),
            subtitle: frontMeta.subtitle || '',
            author: frontMeta.author || statusParsed.author || bookMeta.author || '',
            cover: frontMeta.cover || '',
          },
        },
      },
    };
  },
);

server.registerTool(
  'get_image_preview',
  {
    title: '获取单张图片高清预览',
    description: '仅供 UI 调用：压缩返回单张封面或插图的清晰预览 Data URI',
    inputSchema: {
      project_dir: z.string(),
      image_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, image_path }) => {
    const target = assertInsideProject(project_dir, image_path);
    if (!(await exists(target))) throw new Error(`图片不存在: ${target}`);
    const st = await fs.stat(target);
    if (target.toLowerCase().endsWith('.svg')) {
      const svgText = await fs.readFile(target, 'utf8');
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText, 'utf8').toString('base64')}`;
      return {
        content: [{ type: 'text', text: '已生成 SVG 预览' }],
        structuredContent: { imagePath: target, sizeBytes: st.size, dataUrl },
      };
    }
    const res = await generateThumbnailsBatch([target], 960);
    const item = res[target];
    return {
      content: [{ type: 'text', text: '已生成图片预览' }],
      structuredContent: {
        imagePath: target,
        sizeBytes: st.size,
        width: item?.width,
        height: item?.height,
        dataUrl: item?.dataUrl || null,
        error: item?.error,
      },
    };
  },
);

server.registerTool(
  'insert_figure_to_chapter',
  {
    title: '将插图写入指定章节',
    description: '仅供 UI 调用：在指定章节文稿末尾追加 ![图注](figs/...) 块',
    inputSchema: {
      project_dir: z.string(),
      chapter_path: z.string(),
      image_rel_path: z.string(),
      caption: z.string().min(1),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, chapter_path, image_rel_path, caption }) => {
    const targetChapter = assertInsideProject(project_dir, chapter_path);
    if (!(await exists(targetChapter))) throw new Error(`章节文件不存在: ${targetChapter}`);
    const content = await fs.readFile(targetChapter, 'utf8');
    const cleanCaption = caption.replace(/[\[\]\r\n]/g, ' ').trim();
    const cleanSrc = image_rel_path.replace(/\\/g, '/').trim();
    if (content.includes(`(${cleanSrc})`)) {
      throw new Error(`该章节已引用图片 ${cleanSrc}，未重复插入。`);
    }
    const snippet = `\n\n![${cleanCaption}](${cleanSrc})\n`;
    await fs.writeFile(targetChapter, content.replace(/\s*$/, '') + snippet, 'utf8');
    return {
      content: [{ type: 'text', text: `已将 ![${cleanCaption}](${cleanSrc}) 写入 ${path.basename(targetChapter)}` }],
      structuredContent: { inserted: true },
    };
  },
);

server.registerTool(
  'update_cover_metadata',
  {
    title: '保存成品封面参数至 book_source.md',
    description: '仅供 UI 调用：更新 book_source.md 顶部 YAML Front Matter 的成品封面路径',
    inputSchema: {
      project_dir: z.string(),
      cover: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, cover }) => {
    const resolved = path.resolve(project_dir);
    const bookSourcePath = path.join(resolved, 'book_source.md');
    if (!(await exists(bookSourcePath))) {
      throw new Error('当前项目尚未生成 book_source.md，请先在 Stage 6 生成排版源 Markdown 后再写入，或直接在交付中心传参构建。');
    }

    const raw = await fs.readFile(bookSourcePath, 'utf8');
    const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
    if (!fmMatch) {
      throw new Error('book_source.md 缺少 YAML Front Matter (--- ... ---)，无法自动更新封面字段。');
    }

    const cleanCover = cover?.trim();
    const lines = fmMatch[2].split(/\r?\n/).filter((l) => !/^(cover_art|cover_accent|selling_points|cover_layout)\s*:/.test(l));
    const idx = lines.findIndex((l) => /^cover\s*:/.test(l));
    if (cleanCover) {
      const lineText = `cover: ${toPortableBookSourcePath(resolved, cleanCover)}`;
      if (idx >= 0) lines[idx] = lineText;
      else lines.push(lineText);
    } else if (idx >= 0) {
      lines.splice(idx, 1);
    }

    const nextContent = fmMatch[1] + lines.join('\n') + fmMatch[3] + raw.slice(fmMatch[0].length);
    await fs.writeFile(bookSourcePath, nextContent, 'utf8');
    return {
      content: [{ type: 'text', text: '已保存封面配置至 book_source.md' }],
      structuredContent: { saved: true },
    };
  },
);

server.registerTool(
  'save_book_parts',
  {
    title: '保存全书 @part 分编编排',
    description: '仅供 UI 调用：将章节分编分组持久化到 book-meta.json，供章节看板与 make_pdf_md.py 自动生成 @part 使用',
    inputSchema: {
      project_dir: z.string(),
      parts: z.array(
        z.object({
          title: z.string().min(1),
          chapters: z.array(z.string()),
        }),
      ),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, parts }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
    const cleanParts = parts
      .map((p) => ({
        title: p.title.trim(),
        chapters: p.chapters.map((c) => c.trim()).filter(Boolean),
      }))
      .filter((p) => p.title);
    await saveBookMeta(resolved, { parts: cleanParts });
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已保存 ${cleanParts.length} 个分编结构至 book-meta.json` }],
      structuredContent: { activeProject: overview },
    };
  },
);

server.registerTool(
  'save_book_targets',
  {
    title: '保存全书字数与单章篇幅目标',
    description: '仅供 UI 调用：设置目标总字数及单章上下限警戒线（同步给 check.py）',
    inputSchema: {
      project_dir: z.string(),
      target_total_chars: z.number().optional(),
      min_chapter_chars: z.number().optional(),
      max_chapter_chars: z.number().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, target_total_chars, min_chapter_chars, max_chapter_chars }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
    await saveBookMeta(resolved, {
      targetTotalChars: target_total_chars ?? 0,
      minChapterChars: min_chapter_chars ?? 0,
      maxChapterChars: max_chapter_chars ?? 0,
    });
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: '已保存全书字数目标与单章区间设定' }],
      structuredContent: { activeProject: overview },
    };
  },
);

server.registerTool(
  'save_visual_theme',
  {
    title: '保存全书视觉主题预设',
    description: '仅供 UI 调用：设置视觉主题预设（copper / business / warm / magazine）',
    inputSchema: {
      project_dir: z.string(),
      visual_theme: z.enum(['copper', 'business', 'warm', 'magazine']),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, visual_theme }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
    await saveBookMeta(resolved, { visualTheme: visual_theme });
    await syncBookSourceFrontMatter(resolved, path.join(resolved, 'book_source.md'), {
      visualTheme: visual_theme,
    });
    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已切换全书视觉主题为 ${visual_theme}` }],
      structuredContent: { activeProject: overview, visualTheme: visual_theme },
    };
  },
);

server.registerTool(
  'confirm_book_title',
  {
    title: '拍板选定正式书名',
    description: '仅供 UI 调用：将选定的主副标题写入 book-meta.json、STATUS.md 与 book_source.md',
    inputSchema: {
      project_dir: z.string(),
      title: z.string().min(1),
      subtitle: z.string().optional(),
      advance_stage: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, title, subtitle, advance_stage }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
    const cleanTitle = title.trim().replace(/^[《「]|[》」]$/g, '');
    const cleanSub = (subtitle || '').trim();
    const fullName = cleanSub ? `《${cleanTitle}：${cleanSub}》` : `《${cleanTitle}》`;

    await saveBookMeta(resolved, { title: cleanTitle, subtitle: cleanSub });

    const statusPath = path.join(resolved, 'STATUS.md');
    if (await exists(statusPath)) {
      const raw = await fs.readFile(statusPath, 'utf8');
      const lines = raw.split(/\r?\n/);
      let touchedProj = false;
      for (let i = 0; i < lines.length; i++) {
        if (/^[-*]\s*项目[：:]/.test(lines[i])) {
          lines[i] = `- 项目：${fullName}`;
          touchedProj = true;
        } else if (advance_stage && /^[-*]\s*当前阶段[：:]/.test(lines[i]) && /Stage\s*[01]\b/i.test(lines[i])) {
          lines[i] = lines[i].replace(/Stage\s*[01][^（(]*/i, 'Stage 2 目录与大纲');
        }
      }
      if (!touchedProj) {
        lines.splice(1, 0, `- 项目：${fullName}`);
      }
      await fs.writeFile(statusPath, lines.join('\n'), 'utf8');
    }

    await syncBookSourceFrontMatter(resolved, path.join(resolved, 'book_source.md'), {
      title: cleanTitle,
      subtitle: cleanSub,
    });

    const overview = await buildProjectOverview(resolved);
    return {
      content: [{ type: 'text', text: `已拍板书名：${fullName}` }],
      structuredContent: { activeProject: overview },
    };
  },
);

server.registerTool(
  'read_html_preview',
  {
    title: '读取精装 HTML 电子书用于试读器预览',
    description: '仅供 UI 调用：读取 Stage 6 生成的精装 HTML 电子书文件内容（上限 25 MB）',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path }) => {
    const resolved = path.resolve(project_dir);
    if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
    const data = await readHtmlPreview(resolved, file_path);
    return {
      content: [{ type: 'text', text: `已加载电子书预览 ${data.fileName}` }],
      structuredContent: data,
    };
  },
);

server.registerTool(
  'preview_global_replace',
  {
    title: '预览全书术语纠偏与批量查找替换',
    description: '仅供 UI 调用：基于 terms.txt 同义词或自定义模式扫描 drafts/ 返回逐行差异清单',
    inputSchema: {
      project_dir: z.string(),
      mode: z.enum(['terms', 'custom']),
      search_pattern: z.string().optional(),
      replace_text: z.string().optional(),
      is_regex: z.boolean().optional(),
      case_sensitive: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const res = await previewGlobalReplace({
      projectDir: args.project_dir,
      mode: args.mode,
      searchPattern: args.search_pattern,
      replaceText: args.replace_text,
      isRegex: args.is_regex,
      caseSensitive: args.case_sensitive,
    });
    return {
      content: [{ type: 'text', text: `扫描完成：共匹配 ${res.totalMatches} 处，涉及 ${res.filesAffected} 个文件` }],
      structuredContent: res,
    };
  },
);

server.registerTool(
  'apply_global_replace',
  {
    title: '应用批量查找替换并保存撤销快照',
    description: '仅供 UI 调用：将用户勾选确认的修改写入 drafts/，并保存原始文本快照供一键撤回',
    inputSchema: {
      project_dir: z.string(),
      edits: z.array(
        z.object({
          file: z.string(),
          lineNo: z.number().int().positive(),
          beforeLine: z.string(),
          afterLine: z.string(),
        }),
      ),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, edits }) => {
    const res = await applyGlobalReplace({ projectDir: project_dir, edits });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已替换 ${res.replacedCount} 处（更新 ${res.updatedFiles} 个文件）` }],
      structuredContent: { result: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'undo_global_replace',
  {
    title: '撤回上一次全书批量替换',
    description: '仅供 UI 调用：从快照恢复最近一次批量替换前的 drafts/ 文件内容',
    inputSchema: {
      project_dir: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const res = await undoGlobalReplace(project_dir);
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已撤回并恢复 ${res.restoredFiles} 个文件` }],
      structuredContent: { result: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'read_blurb',
  {
    title: '读取图书配套简介 (blurb.md)',
    description: '仅供 UI 调用：读取 200 字版内容简介、50 字版一句话卖点与 100 字内作者简介',
    inputSchema: { project_dir: z.string() },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const pkg = await readBlurbPackage(project_dir);
    return {
      content: [{ type: 'text', text: pkg.exists ? '已读取 blurb.md' : '尚未创建 blurb.md' }],
      structuredContent: { blurb: pkg },
    };
  },
);

server.registerTool(
  'save_blurb',
  {
    title: '保存图书配套简介 (blurb.md)',
    description: '仅供 UI 调用：保存 200 字版 / 50 字版内容简介与作者简介至 blurb.md',
    inputSchema: {
      project_dir: z.string(),
      blurb200: z.string(),
      blurb50: z.string(),
      author_bio100: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, blurb200, blurb50, author_bio100 }) => {
    const pkg = await saveBlurbPackage({
      projectDir: project_dir,
      blurb200,
      blurb50,
      authorBio100: author_bio100,
    });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: '已保存配套简介至 blurb.md' }],
      structuredContent: { blurb: pkg, activeProject: overview },
    };
  },
);

server.registerTool(
  'export_project_archive',
  {
    title: '一键打包全书归档 (.zip)',
    description: '仅供 UI 调用：将原稿、简报、词表、大纲、简介与已生成交付物打包为根目录 zip 压缩包',
    inputSchema: {
      project_dir: z.string(),
      file_prefix: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_prefix }) => {
    const archive = await exportProjectArchive(project_dir, file_prefix);
    return {
      content: [{ type: 'text', text: `已导出归档压缩包：${archive.fileName}（共 ${archive.fileCount} 个文件）` }],
      structuredContent: { archive },
    };
  },
);

server.registerTool(
  'export_merged_markdown',
  {
    title: '导出全书合并纯文稿 (.md)',
    description: '仅供 UI 调用：按标准章节顺序合并 drafts/ 为单一纯净 Markdown 稿件，方便投稿与字数复核',
    inputSchema: {
      project_dir: z.string(),
      file_prefix: z.string().optional(),
      strip_cites: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_prefix, strip_cites }) => {
    const res = await exportMergedMarkdown({
      projectDir: project_dir,
      filePrefix: file_prefix,
      stripCites: strip_cites,
    });
    return {
      content: [{ type: 'text', text: `已导出全文合稿：${res.fileName}（${res.chapterCount} 章，${res.charCount} 字）` }],
      structuredContent: { merged: res },
    };
  },
);

server.registerTool(
  'export_sample_bundle',
  {
    title: '导出前 N 章推广试读样本 (HTML + EPUB)',
    description: '仅供 UI 调用：生成前 N 章的轻量试读样章 HTML 与 EPUB，保留当前主题配色',
    inputSchema: {
      project_dir: z.string(),
      version: z.enum(['v1', 'v2']).default('v2'),
      title: z.string().min(1),
      subtitle: z.string().optional(),
      author: z.string().optional(),
      file_prefix: z.string().optional(),
      visual_theme: z.enum(['copper', 'business', 'warm', 'magazine']).optional(),
      sample_chapters: z.number().int().min(1).max(10).optional(),
      strip_cites: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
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
      stripCites: args.strip_cites,
    });
    return {
      content: [{ type: 'text', text: `已生成前 ${bundle.sampleChapters} 章推广试读样本（HTML + EPUB）` }],
      structuredContent: { sampleBundle: bundle },
    };
  },
);

server.registerTool(
  'save_review_checklist',
  {
    title: '保存 Stage 5 十二项人工审稿清单',
    description: '仅供 UI 调用：将十二项人工审稿复核状态写入 book-meta.json',
    inputSchema: {
      project_dir: z.string(),
      checklist: z.record(z.string(), z.boolean()),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, checklist }) => {
    await saveReviewChecklist(project_dir, checklist);
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: '已保存十二项人工审稿复核进度' }],
      structuredContent: { activeProject: overview },
    };
  },
);

server.registerTool(
  'read_claims_and_reports',
  {
    title: '读取核心论点清单与审稿/试读报告',
    description: '仅供 UI 调用：读取 claims.txt 以及 review-report.md / reader-report.md 状态',
    inputSchema: { project_dir: z.string() },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const data = await readClaimsAndReports(project_dir);
    return {
      content: [{ type: 'text', text: `已读取 ${data.claims.length} 条核心论点` }],
      structuredContent: data,
    };
  },
);

server.registerTool(
  'save_claims',
  {
    title: '保存核心论点清单 (claims.txt)',
    description: '仅供 UI 调用：将各章一句话核心论点写入 claims.txt',
    inputSchema: {
      project_dir: z.string(),
      entries: z.array(z.object({ chapter: z.string(), claim: z.string() })),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, entries }) => {
    const data = await saveClaimsFile(project_dir, entries);
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已保存 ${data.claims.length} 条核心论点至 claims.txt` }],
      structuredContent: { ...data, activeProject: overview },
    };
  },
);

server.registerTool(
  'audit_project_health',
  {
    title: '引用来源双向交叉体检与正文结构审计',
    description: '仅供 UI 调用：扫描 drafts/ 与 sources.txt 找出悬空引用、未引用来源、待核实分布及每章结构块密度',
    inputSchema: { project_dir: z.string() },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const audit = await auditProjectHealth(project_dir);
    return {
      content: [
        {
          type: 'text',
          text: `体检完成：悬空引用 ${audit.orphanCitations.length} 处，冗余来源 ${audit.unusedSources.length} 条，纯文字预警章节 ${audit.chapterStructures.filter((c) => c.plainStretchAlert).length} 篇`,
        },
      ],
      structuredContent: { audit },
    };
  },
);

server.registerTool(
  'create_chapter_scaffold',
  {
    title: '创建章节及写作简报骨架',
    description: '仅供 UI 调用：按规范命名在 drafts/ 与 briefs/ 创建缺失章节骨架文件',
    inputSchema: {
      project_dir: z.string(),
      items: z.array(
        z.object({
          fileName: z.string().optional(),
          title: z.string().min(1),
          targetChars: z.number().optional(),
          createBrief: z.boolean().optional(),
        }),
      ),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, items }) => {
    const res = await createChapterScaffold({ projectDir: project_dir, items });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已生成 ${res.createdFiles.length} 个骨架文件` }],
      structuredContent: { scaffold: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'rename_chapter_file',
  {
    title: '安全重命名章节文件名并同步分编映射',
    description: '仅供 UI 调用：重命名 drafts/ 下章节（及同名简报）并自动更新 book-meta.json 的 parts',
    inputSchema: {
      project_dir: z.string(),
      old_file_name: z.string().min(1),
      new_file_name: z.string().min(1),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, old_file_name, new_file_name }) => {
    const res = await renameChapterFile({
      projectDir: project_dir,
      oldFileName: old_file_name,
      newFileName: new_file_name,
    });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已将 ${res.oldFileName} 重命名为 ${res.newFileName}` }],
      structuredContent: { renameResult: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'search_project_text',
  {
    title: '全书跨文件极速全文检索',
    description: '仅供 UI 调用：在 drafts/、briefs/ 与根目录文档中检索关键词或正则',
    inputSchema: {
      project_dir: z.string(),
      query: z.string().min(1),
      is_regex: z.boolean().optional(),
      case_sensitive: z.boolean().optional(),
      scope: z.enum(['all', 'drafts', 'briefs', 'root']).optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const res = await searchProjectText({
      projectDir: args.project_dir,
      query: args.query,
      isRegex: args.is_regex,
      caseSensitive: args.case_sensitive,
      scope: args.scope,
    });
    return {
      content: [{ type: 'text', text: `共找到 ${res.totalMatches} 条匹配` }],
      structuredContent: res,
    };
  },
);

server.registerTool(
  'update_project_status',
  {
    title: '可视更新 STATUS.md 阶段与进展',
    description: '仅供 UI 调用：更新当前阶段、已完成章节、阻塞与下一步计划至 STATUS.md',
    inputSchema: {
      project_dir: z.string(),
      stage: z.string().optional(),
      completed_chapters: z.string().optional(),
      next_steps: z.string().optional(),
      blockers: z.string().optional(),
      notes: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const res = await updateProjectStatus({
      projectDir: args.project_dir,
      stage: args.stage,
      completedChapters: args.completed_chapters,
      nextSteps: args.next_steps,
      blockers: args.blockers,
      notes: args.notes,
    });
    const overview = await buildProjectOverview(path.resolve(args.project_dir));
    return {
      content: [{ type: 'text', text: `已更新 STATUS.md（${res.updatedAt}）` }],
      structuredContent: { statusUpdate: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'reorder_chapters',
  {
    title: '安全调序并重编号章节文件',
    description: '仅供 UI 调用：按新顺序两阶段重命名 drafts/ 与 briefs/，并同步更新 book-meta.json 的 parts 分编',
    inputSchema: {
      project_dir: z.string(),
      ordered_files: z.array(z.string()),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, ordered_files }) => {
    const res = await reorderChapters({ projectDir: project_dir, orderedFiles: ordered_files });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已完成章节调序：共更新 ${res.renamedCount} 个文件前缀` }],
      structuredContent: { reorderResult: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'inspect_pdf_deliverable',
  {
    title: '检视与预览 Stage 6 PDF 交付物',
    description: '仅供 UI 调用：解析 PDF 页数、开本、目录大纲、跳转链接、内嵌字体并返回预览 Data URL',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path }) => {
    const info = await inspectPdfDeliverable(project_dir, file_path);
    return {
      content: [{ type: 'text', text: `已解析 PDF：${info.fileName}（${info.pageCount} 页）` }],
      structuredContent: { pdfInfo: info },
    };
  },
);

server.registerTool(
  'inspect_epub_deliverable',
  {
    title: '检视 Stage 6 EPUB 结构完整性',
    description: '仅供 UI 调用：解析 EPUB 元数据、Spine 章节列表、TOC 导航数与封面/图片资源统计',
    inputSchema: {
      project_dir: z.string(),
      file_path: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_path }) => {
    const info = await inspectEpubDeliverable(project_dir, file_path);
    return {
      content: [{ type: 'text', text: `已解析 EPUB：${info.fileName}（Spine ${info.spineCount} 篇）` }],
      structuredContent: { epubInfo: info },
    };
  },
);

server.registerTool(
  'save_draft_snapshot',
  {
    title: '保存全书或单章草稿快照',
    description: '仅供 UI 调用：将 drafts/ 内容备份至持久化快照区，支持备注与回滚',
    inputSchema: {
      project_dir: z.string(),
      note: z.string().optional(),
      target_file: z.string().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, note, target_file }) => {
    const snap = await saveDraftSnapshot({ projectDir: project_dir, note, targetFile: target_file });
    return {
      content: [{ type: 'text', text: `已创建草稿快照：${snap.note}（${snap.fileCount} 篇，${snap.totalChars} 字）` }],
      structuredContent: { snapshot: snap },
    };
  },
);

server.registerTool(
  'list_draft_snapshots',
  {
    title: '获取项目历史草稿快照列表',
    description: '仅供 UI 调用：列出当前项目已保存的全部草稿备份快照',
    inputSchema: { project_dir: z.string() },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const snapshots = await listDraftSnapshots(project_dir);
    return {
      content: [{ type: 'text', text: `共找到 ${snapshots.length} 份历史快照` }],
      structuredContent: { snapshots },
    };
  },
);

server.registerTool(
  'restore_draft_snapshot',
  {
    title: '恢复到历史草稿快照（含自动回滚保护）',
    description: '仅供 UI 调用：自动备份当前状态后，将 drafts/ 恢复为指定快照内容',
    inputSchema: {
      project_dir: z.string(),
      snapshot_id: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, snapshot_id }) => {
    const res = await restoreDraftSnapshot({ projectDir: project_dir, snapshotId: snapshot_id });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已从快照恢复 ${res.restoredCount} 个章节文件` }],
      structuredContent: { restoreResult: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'upload_visual_image',
  {
    title: '上传本地图片到 drafts/figs/（支持设为成品封面）',
    description: '仅供 UI 调用：接收 Base64 图片并存入 drafts/figs/，当 kind=cover 时自动同步至 book_source.md',
    inputSchema: {
      project_dir: z.string(),
      image_base64: z.string(),
      file_name: z.string(),
      kind: z.enum(['cover', 'fig']).default('fig'),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, image_base64, file_name, kind }) => {
    const res = await uploadVisualImage({
      projectDir: project_dir,
      imageBase64: image_base64,
      fileName: file_name,
      kind,
    });
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `已上传图片：${res.relToDrafts}` }],
      structuredContent: { uploadResult: res, activeProject: overview },
    };
  },
);

server.registerTool(
  'optimize_project_images',
  {
    title: '一键瘦身压缩项目配图与封面体积',
    description: '仅供 UI 调用：使用 Pillow 对超尺寸图片进行出版级压缩优化并返回节省体积对比',
    inputSchema: {
      project_dir: z.string(),
      max_width: z.number().int().min(800).max(3000).optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, max_width }) => {
    const res = await optimizeProjectImages({ projectDir: project_dir, maxWidth: max_width });
    return {
      content: [{ type: 'text', text: `图片优化完成：共压缩 ${res.optimizedCount} 张，节省 ${Math.round(res.savedBytes / 1024)} KB` }],
      structuredContent: { optimizeResult: res },
    };
  },
);

server.registerTool(
  'clean_unused_images',
  {
    title: '安全清理未被任何章节引用的孤立废图',
    description: '仅供 UI 调用：校验后删除 drafts/figs/ 下选定的未引用废图',
    inputSchema: {
      project_dir: z.string(),
      file_paths: z.array(z.string()),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, file_paths }) => {
    const res = await cleanUnusedImages({ projectDir: project_dir, filePaths: file_paths });
    return {
      content: [{ type: 'text', text: `已清理 ${res.deletedCount} 张未引用图片` }],
      structuredContent: { cleanResult: res },
    };
  },
);

server.registerTool(
  'batch_import_wordlist',
  {
    title: '批量粘贴导入词表与登记簿',
    description: '仅供 UI 调用：按行解析、正则预检并去重导入至 sources/roster/terms/banned/required',
    inputSchema: {
      project_dir: z.string(),
      kind: z.enum(['sources', 'roster', 'terms', 'banned', 'required']),
      raw_text: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir, kind, raw_text }) => {
    const res = await batchImportWordlist({ projectDir: project_dir, kind, rawText: raw_text });
    const reg = await getProjectRegistries(path.resolve(project_dir));
    const overview = await buildProjectOverview(path.resolve(project_dir));
    return {
      content: [{ type: 'text', text: `批量导入完成：新增 ${res.addedCount} 条，跳过重复 ${res.skippedDuplicates} 条` }],
      structuredContent: { importResult: res, registries: reg, activeProject: overview },
    };
  },
);

server.registerTool(
  'clone_project_config',
  {
    title: '从已有书籍项目复用词表与主题设定',
    description: '仅供 UI 调用：合并导入源项目的词表文件，并可选同步 visualTheme 与字数目标配置',
    inputSchema: {
      target_project_dir: z.string(),
      source_project_dir: z.string(),
      include_wordlists: z.array(z.enum(['terms', 'banned', 'required', 'ai_flavor', 'jargon'])),
      include_meta: z.boolean().default(true),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ target_project_dir, source_project_dir, include_wordlists, include_meta }) => {
    const res = await cloneProjectConfig({
      targetProjectDir: target_project_dir,
      sourceProjectDir: source_project_dir,
      includeWordlists: include_wordlists,
      includeMeta: include_meta,
    });
    const reg = await getProjectRegistries(path.resolve(target_project_dir));
    const overview = await buildProjectOverview(path.resolve(target_project_dir));
    return {
      content: [{ type: 'text', text: `已复用配置：${res.copiedFiles.join('、') || '仅主题配置'}` }],
      structuredContent: { cloneResult: res, registries: reg, activeProject: overview },
    };
  },
);

server.registerTool(
  'generate_promo_kit',
  {
    title: '生成新书宣发物料套件 (promo-kit.md)',
    description: '仅供 UI 调用：汇总 blurb.md、章节目录与书名元数据生成腰封/详情页/朋友圈/口播开场白物料',
    inputSchema: { project_dir: z.string() },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ project_dir }) => {
    const res = await generatePromoKit(project_dir);
    return {
      content: [{ type: 'text', text: `已生成宣发物料套件：${res.fileName}` }],
      structuredContent: { promoKit: res },
    };
  },
);

server.registerTool(
  'render_quote_card',
  {
    title: '本地渲染出版风 PNG 金句分享卡片',
    description: '仅供 UI 调用：使用 Pillow 与出版字体生成 1080x1440 高清主题书摘分享卡片至 exports/promo/',
    inputSchema: {
      project_dir: z.string(),
      quote_text: z.string().min(1),
      author_note: z.string().optional(),
      visual_theme: z.enum(['copper', 'business', 'warm', 'magazine']).optional(),
      include_flyleaf_qr: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args) => {
    const res = await renderQuoteCard({
      projectDir: args.project_dir,
      quoteText: args.quote_text,
      authorNote: args.author_note,
      visualTheme: args.visual_theme,
      includeFlyleafQr: args.include_flyleaf_qr,
    });
    return {
      content: [{ type: 'text', text: `已生成金句卡片：${res.fileName}` }],
      structuredContent: { quoteCard: res },
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error in bestseller-book studio server:', err);
  process.exit(1);
});
