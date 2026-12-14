import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  APP_URI,
  PLUGIN_ROOT,
  loadRecentState,
  resetStudioPersistedState,
  savePreferredVersion,
  saveRecentProject,
} from '../context.js';
import {
  loadBookMeta,
  normalizePartLead,
  resolveOrSaveFlyleafImage,
  saveBookMeta,
  syncBookSourceFrontMatter,
} from '../metadata.js';
import { advanceStageGate, updateProjectStatus } from '../p4tools.js';
import { buildProjectOverview, extractPartsFromOutline, scanProjects } from '../scanner.js';
import { exists, isBookProjectDir, isDir, listDirInfo } from '../utils.js';

export function registerProjectTools(server: McpServer) {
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
        ui: { resourceUri: APP_URI },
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
        structuredContent: { projects },
      };
    },
  );

  server.registerTool(
    'set_preferred_version',
    {
      title: '保存偏好创作版本',
      description: '仅供 UI 调用：持久化用户切换的 V1/V2 技能版本偏好',
      inputSchema: { version: z.enum(['v1', 'v2']) },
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
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, version }) => {
      const overview = await buildProjectOverview(project_dir);
      await saveRecentProject(project_dir, version);
      return {
        content: [{ type: 'text', text: `已加载《${overview.projectName}》` }],
        structuredContent: { activeProject: overview },
      };
    },
  );

  server.registerTool(
    'browse_dirs',
    {
      title: '浏览本地子目录',
      description: '仅供 UI 调用：列举盘符或指定目录下的直属子文件夹，用于选择新书存放目录',
      inputSchema: { target_dir: z.string().optional() },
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
      inputSchema: { parent_dir: z.string().min(1), folder_name: z.string().min(1) },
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
        structuredContent: { createdDir: targetPath, ...info },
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
      if ((await exists(path.join(resolved, 'STATUS.md'))) || (await exists(path.join(resolved, 'drafts')))) {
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
      const statusLines = [`# 项目状态（STATUS.md）`, ``, `- 项目：${inferredTitle}`];
      if (authorClean) statusLines.push(`- 作者：${authorClean}`);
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
      topicLines.push(`- 用户原始需求与核心设定：`, ``, briefClean, ``);

      await fs.writeFile(path.join(resolved, 'STATUS.md'), statusLines.join('\n'), 'utf8');
      await fs.writeFile(path.join(resolved, 'topic-brief.md'), topicLines.join('\n'), 'utf8');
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
            lead: z.union([z.string(), z.array(z.string())]).optional(),
          }),
        ),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, parts }) => {
      const resolved = path.resolve(project_dir);
      if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
      const cleanParts = parts
        .map((p) => {
          const lead = normalizePartLead(p.lead);
          return {
            title: p.title.trim(),
            chapters: p.chapters.map((c) => c.trim()).filter(Boolean),
            ...(lead ? { lead } : {}),
          };
        })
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
        if (!touchedProj) lines.splice(1, 0, `- 项目：${fullName}`);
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
    'extract_parts_from_outline',
    {
      title: '从大纲自动识别分编与归属章节',
      description: '仅供 UI 调用：解析 outline.md 中的编/部结构并匹配 drafts/ 章节，同时保留已有编导语 lead；可选自动保存至 book-meta.json',
      inputSchema: {
        project_dir: z.string(),
        save: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, save }) => {
      const resolved = path.resolve(project_dir);
      if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
      const extracted = await extractPartsFromOutline(resolved);
      const shouldSave = save !== false && extracted.parts.length > 0;
      if (shouldSave) {
        const cleanParts = extracted.parts.map((pt) => {
          const lead = normalizePartLead(pt.lead);
          return lead && lead.length > 0
            ? { title: pt.title.trim(), chapters: pt.chapters, lead }
            : { title: pt.title.trim(), chapters: pt.chapters };
        });
        await saveBookMeta(resolved, { parts: cleanParts });
      }
      const overview = await buildProjectOverview(resolved);
      return {
        content: [
          {
            type: 'text',
            text: extracted.hasOutline
              ? `已从大纲识别 ${extracted.totalParts} 个分编（匹配 ${extracted.matchedChapters}/${extracted.totalPlannedInParts} 章节）${shouldSave ? '并已保存' : ''}`
              : '未在项目根目录发现有效的大纲文件（outline.md）',
          },
        ],
        structuredContent: {
          extracted,
          parts: extracted.parts,
          saved: shouldSave,
          activeProject: overview,
        },
      };
    },
  );

  server.registerTool(
    'advance_stage_gate',
    {
      title: '确认阶段门禁并推进至下一阶段',
      description: '仅供 UI 调用：直接更新 STATUS.md 当前阶段与下一步至下一阶段门禁',
      inputSchema: {
        project_dir: z.string(),
        current_stage_id: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, current_stage_id }) => {
      const resolved = path.resolve(project_dir);
      if (!(await isDir(resolved))) throw new Error(`项目目录不存在: ${resolved}`);
      const gateResult = await advanceStageGate({
        projectDir: resolved,
        currentStageId: current_stage_id,
      });
      const overview = await buildProjectOverview(resolved);
      return {
        content: [
          {
            type: 'text',
            text: gateResult.alreadyFinal
              ? `项目已处于 ${gateResult.stageLabel}`
              : `门禁通过：Stage ${gateResult.fromStage} → ${gateResult.stageLabel}`,
          },
        ],
        structuredContent: { gateResult, activeProject: overview },
      };
    },
  );
}
