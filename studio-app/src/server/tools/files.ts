import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { createChapterScaffold, renameChapterFile, searchProjectText } from '../p4tools.js';
import { listDraftSnapshots, reorderChapters, restoreDraftSnapshot, saveDraftSnapshot } from '../p5tools.js';
import { buildProjectOverview } from '../scanner.js';
import { assertInsideProject, exists } from '../utils.js';

export function registerFileTools(server: McpServer) {
  server.registerTool(
    'read_project_file',
    {
      title: '读取项目文本文件',
      description: '仅供 UI 调用：读取当前书籍项目内指定文本文件用于内嵌预览或编辑',
      inputSchema: { project_dir: z.string(), file_path: z.string() },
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
      inputSchema: { project_dir: z.string(), file_path: z.string(), content: z.string() },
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
    'reorder_chapters',
    {
      title: '安全调序并重编号章节文件',
      description: '仅供 UI 调用：按新顺序两阶段重命名 drafts/ 与 briefs/，并同步更新 book-meta.json 的 parts 分编',
      inputSchema: { project_dir: z.string(), ordered_files: z.array(z.string()) },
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
    'save_draft_snapshot',
    {
      title: '保存全书或单章草稿快照',
      description: '仅供 UI 调用：将 drafts/ 内容备份至持久化快照区，支持备注与回滚',
      inputSchema: { project_dir: z.string(), note: z.string().optional(), target_file: z.string().optional() },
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
      inputSchema: { project_dir: z.string(), snapshot_id: z.string() },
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
}
