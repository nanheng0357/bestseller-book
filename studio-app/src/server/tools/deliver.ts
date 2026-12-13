import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { compareChapterNames, loadBookMeta } from '../metadata.js';
import { exportProjectArchive, readBlurbPackage, readHtmlPreview, saveBlurbPackage } from '../p3tools.js';
import { exportMergedMarkdown, exportSampleBundle } from '../p4tools.js';
import { inspectEpubDeliverable, inspectPdfDeliverable } from '../p5tools.js';
import { generatePromoKit } from '../p6tools.js';
import { runDeliveryPreflight, verifyDocxDeliverable } from '../p7tools.js';
import { scanDerivativeAssets, verifyEbookDeliverable } from '../p8tools.js';
import { buildDeliverable } from '../runner.js';
import { buildProjectOverview, getProjectRegistries } from '../scanner.js';
import { checkRuntimeEnvironment, exists, isDir } from '../utils.js';

export function registerDeliverTools(server: McpServer) {
  server.registerTool(
    'check_environment',
    {
      title: '检测 Stage 6 运行环境依赖',
      description: '仅供 UI 调用：检查 Python、python-docx、Pillow、reportlab、pypdf 与 book-pdf-style 是否就绪',
      inputSchema: { force: z.boolean().optional() },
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
      _meta: { ui: { visibility: ['app'] } },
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
        content: [{ type: 'text', text: `构建完成 (${args.target})：${okCount}/${result.steps.length} 步成功` }],
        structuredContent: { buildResult: result },
      };
    },
  );

  server.registerTool(
    'run_delivery_preflight',
    {
      title: '执行 Stage 6 发布前起飞体检',
      description: '仅供 UI 调用：检查临时标记零残留、信源闭环、配图物理存在、分编对齐与人工复核进度',
      inputSchema: { project_dir: z.string() },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir }) => {
      const preflight = await runDeliveryPreflight(project_dir);
      return {
        content: [
          {
            type: 'text',
            text: preflight.passed
              ? `发布前体检通过（警告 ${preflight.warnCount} 项）`
              : `发布前体检发现 ${preflight.failCount} 项红线阻断，${preflight.warnCount} 项警告`,
          },
        ],
        structuredContent: { preflight },
      };
    },
  );

  server.registerTool(
    'verify_docx_deliverable',
    {
      title: '检视与验收终稿 DOCX 文档',
      description: '仅供 UI 调用：校验 DOCX 章节标题对齐、引用标签清除、表格与嵌入式插图数量',
      inputSchema: {
        project_dir: z.string(),
        file_path: z.string(),
        expect_stripped: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, file_path, expect_stripped }) => {
      const docxInfo = await verifyDocxDeliverable(project_dir, file_path, expect_stripped ?? true);
      return {
        content: [{ type: 'text', text: `DOCX 验收${docxInfo.ok ? '通过' : '未通过'}：${docxInfo.fileName}` }],
        structuredContent: { docxInfo },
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

      const todoDetails: string[] = [];
      let partCount = 0;
      const draftsDir = path.join(resolved, 'drafts');
      if (await isDir(draftsDir)) {
        const files = (await fs.readdir(draftsDir)).filter((f) => /\.(md|txt)$/i.test(f)).sort(compareChapterNames);
        for (const f of files) {
          const txt = await fs.readFile(path.join(draftsDir, f), 'utf8').catch(() => '');
          const firstLine = txt.split(/\r?\n/).find((l) => l.trim()) || '';
          if (/^#*\s*第[一二三四五六七八九十0-9]+编/.test(firstLine.trim())) partCount++;
          txt.split(/\r?\n/).forEach((ln, idx) => {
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

      const cnNotePath = path.join(resolved, '交付说明.md');
      const enNotePath = path.join(resolved, 'delivery-note.md');
      const notePath = (await exists(enNotePath)) && !(await exists(cnNotePath)) ? enNotePath : cnNotePath;
      const noteDisplayName = path.basename(notePath);
      const prevFields: Record<string, string> = {};
      if (await exists(notePath)) {
        const oldRaw = await fs.readFile(notePath, 'utf8');
        for (const line of oldRaw.split(/\r?\n/)) {
          const m = line.match(/^[-*]\s*(?:\*\*|)?(出版配套包|审稿结论|变更日志|建议)(?:\*\*|)?[：:]\s*(.+)$/);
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
        `- 交付文件：${delivParts.length > 0 ? delivParts.join('、') + ` + 本说明（\`${noteDisplayName}\`）` : '尚未检测到已构建交付产物，请先在 Stage 6 构建后刷新'}`,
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
        content: [{ type: 'text', text: `已生成并保存《${noteDisplayName}》` }],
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
    'read_html_preview',
    {
      title: '读取精装 HTML 电子书用于试读器预览',
      description: '仅供 UI 调用：读取 Stage 6 生成的精装 HTML 电子书文件内容（上限 25 MB）',
      inputSchema: { project_dir: z.string(), file_path: z.string() },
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
      inputSchema: { project_dir: z.string(), file_prefix: z.string().optional() },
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
    'inspect_pdf_deliverable',
    {
      title: '检视与预览 Stage 6 PDF 交付物',
      description: '仅供 UI 调用：解析 PDF 页数、开本、目录大纲、跳转链接、内嵌字体并返回预览 Data URL',
      inputSchema: { project_dir: z.string(), file_path: z.string() },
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
      inputSchema: { project_dir: z.string(), file_path: z.string() },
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
    'scan_derivative_assets',
    {
      title: '扫描口播逐字稿与宣发衍生资产',
      description: '仅供 UI 调用：统计 exports/oral-scripts/*.md 预估配音时长、exports/promo/*.png 卡片与 promo-kit.md',
      inputSchema: { project_dir: z.string() },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir }) => {
      const assets = await scanDerivativeAssets(project_dir);
      return {
        content: [
          {
            type: 'text',
            text: `衍生资产扫描完成：口播逐字稿 ${assets.oralScripts.length} 篇，金句卡片 ${assets.promoCards.length} 张`,
          },
        ],
        structuredContent: { assets },
      };
    },
  );

  server.registerTool(
    'verify_ebook_deliverable',
    {
      title: '检视与验收 EPUB / 精装 HTML 电子书',
      description: '仅供 UI 调用：校验 EPUB3/HTML 章节数对齐、离线完整性与零内部引用标签泄露',
      inputSchema: {
        project_dir: z.string(),
        file_path: z.string(),
        expect_stripped: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, file_path, expect_stripped }) => {
      const ebookInfo = await verifyEbookDeliverable(project_dir, file_path, expect_stripped ?? true);
      return {
        content: [{ type: 'text', text: `电子书验收${ebookInfo.ok ? '通过' : '未通过'}：${ebookInfo.fileName}` }],
        structuredContent: { ebookInfo },
      };
    },
  );
}
