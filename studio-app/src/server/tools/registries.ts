import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { applyGlobalReplace, previewGlobalReplace, undoGlobalReplace } from '../p3tools.js';
import { batchImportWordlist, cloneProjectConfig } from '../p6tools.js';
import { testWordlistRules } from '../p7tools.js';
import { modifyRegistryRecord } from '../p8tools.js';
import { buildProjectOverview, getProjectRegistries } from '../scanner.js';
import { exists, resolvePythonCommand } from '../utils.js';

export function registerRegistryTools(server: McpServer) {
  server.registerTool(
    'get_registries',
    {
      title: '读取登记簿与交付物状态',
      description: '仅供 UI 调用：读取 sources.txt、roster.txt、全词库与 Stage 6 交付物清单',
      inputSchema: { project_dir: z.string().describe('书籍项目目录路径') },
      _meta: { ui: { visibility: ['app'] } },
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
        structuredContent: { registries },
      };
    },
  );

  server.registerTool(
    'update_registry_entry',
    {
      title: '更新、追加或清理登记簿条目',
      description: '仅供 UI 调用：安全增删改 sources.txt / roster.txt 记录或清理未引用来源并保留原有注释',
      inputSchema: {
        project_dir: z.string(),
        kind: z.enum(['sources', 'roster']),
        action: z.enum(['update', 'add', 'delete', 'clean_unused']),
        line_no: z.number().optional(),
        col1: z.string().optional(),
        col2: z.string().optional(),
        col3: z.string().optional(),
        col4: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, kind, action, line_no, col1, col2, col3, col4 }) => {
      const resolved = path.resolve(project_dir);
      const fileName = kind === 'sources' ? 'sources.txt' : 'roster.txt';

      if (action === 'delete' || action === 'clean_unused') {
        const modRes = await modifyRegistryRecord({
          projectDir: resolved,
          kind,
          action,
          lineNo: line_no,
        });
        const registries = await getProjectRegistries(resolved);
        const overview = await buildProjectOverview(resolved);
        return {
          content: [{ type: 'text', text: `已从 ${fileName} 移除 ${modRes.removedCount} 条记录` }],
          structuredContent: { registries, activeProject: overview, removed: modRes },
        };
      }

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
      const clean = (s?: string) => (s || '').replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();

      if (action === 'update') {
        if (!line_no || line_no < 1 || line_no > lines.length) {
          throw new Error(`无效行号: ${line_no}`);
        }
        lines[line_no - 1] = [clean(col1), clean(col2), clean(col3), clean(col4)].join(' | ');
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
        const newLine = [idOrName, clean(col2), clean(col3), clean(col4) || (kind === 'sources' ? '待核实' : '')].join(' | ');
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
      description: '仅供 UI 调用：安全增删改 terms / banned / required / ai_flavor / jargon 条目并保留注释行',
      inputSchema: {
        project_dir: z.string(),
        kind: z.enum(['terms', 'banned', 'required', 'ai_flavor', 'jargon']),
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
      const fileMap: Record<
        'terms' | 'banned' | 'required' | 'ai_flavor' | 'jargon',
        { file: string; header: string }
      > = {
        terms: { file: 'terms.txt', header: '# 术语口径表（格式：标准词=别名1,别名2）\n' },
        banned: { file: 'banned.txt', header: '# 禁用词表（每行一个，re: 开头为正则）\n' },
        required: { file: 'required.txt', header: '# 必备内容表（格式：触发 | 必备1,必备2；触发可用 re: 开头正则）\n' },
        ai_flavor: { file: 'ai_flavor.txt', header: '# AI 味禁用表达表（每行一个，re: 开头为正则）\n' },
        jargon: { file: 'jargon.txt', header: '# 行业黑话表（每行一个，re: 开头为正则）\n' },
      };
      const meta = fileMap[kind];
      const target = path.join(resolved, meta.file);
      const raw = (await exists(target)) ? await fs.readFile(target, 'utf8') : meta.header;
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
        const c1 = cleanSingle(col1);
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
        } else if (kind === 'banned' || kind === 'ai_flavor' || kind === 'jargon') {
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
    'batch_import_wordlist',
    {
      title: '批量粘贴导入词表与登记簿',
      description: '仅供 UI 调用：按行解析、正则预检并去重导入至 sources/roster/terms/banned/required/ai_flavor/jargon',
      inputSchema: {
        project_dir: z.string(),
        kind: z.enum(['sources', 'roster', 'terms', 'banned', 'required', 'ai_flavor', 'jargon']),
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
    'test_wordlist_rules',
    {
      title: '即时沙盒测试词库与正则规则',
      description: '仅供 UI 调用：使用项目内 terms/banned/required/ai_flavor/jargon 规则试跑样稿文本并返回命中与警告',
      inputSchema: {
        project_dir: z.string(),
        sample_text: z.string(),
        kinds: z.array(z.enum(['terms', 'banned', 'required', 'ai_flavor', 'jargon'])).optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, sample_text, kinds }) => {
      const res = await testWordlistRules({ projectDir: project_dir, sampleText: sample_text, kinds });
      return {
        content: [{ type: 'text', text: `规则沙盒试跑完成：共命中 ${res.matches.length} 处，必备预警 ${res.requiredWarnings.length} 项` }],
        structuredContent: { sandboxResult: res },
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
      inputSchema: { project_dir: z.string() },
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
}
