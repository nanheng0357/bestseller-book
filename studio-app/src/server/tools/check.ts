import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { auditProjectHealth, readClaimsAndReports, saveClaimsFile, saveReviewChecklist } from '../p4tools.js';
import { analyzeStyleDiagnostics } from '../p8tools.js';
import { runCheckScript } from '../runner.js';
import { buildProjectOverview } from '../scanner.js';
import { isDir } from '../utils.js';

export function registerCheckTools(server: McpServer) {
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
      _meta: { ui: { visibility: ['app'] } },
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
        structuredContent: { checkResult: result },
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
        structuredContent: { savedFile: fileName, toneSnapshots: overview.toneSnapshots },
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
    'analyze_style_diagnostics',
    {
      title: '全书跨章重复段落查重与口头禅透视',
      description: '仅供 UI 调用：检测 drafts/ 跨章与同章高相似段落对，并挖掘高频口头禅套话',
      inputSchema: { project_dir: z.string() },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir }) => {
      const diagnostics = await analyzeStyleDiagnostics(project_dir);
      return {
        content: [
          {
            type: 'text',
            text: `文风诊断完成：扫描 ${diagnostics.totalParagraphs} 个段落，检出高相似重复对 ${diagnostics.duplicatePairs.length} 组，高频套话 ${diagnostics.topPhrases.length} 个`,
          },
        ],
        structuredContent: { diagnostics },
      };
    },
  );
}
