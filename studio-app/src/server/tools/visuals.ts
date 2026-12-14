import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  compareChapterNames,
  extractFirstHeading,
  loadBookMeta,
  parseBookSourceFrontMatter,
  parseStatusMarkdown,
  saveBookMeta,
  toPortableBookSourcePath,
} from '../metadata.js';
import { cleanUnusedImages, composeFiguresOverview, optimizeProjectImages, renderQuoteCard, renderSvgFigure, uploadVisualImage } from '../p6tools.js';
import { getChapterSections, insertFigureToChapter } from '../p7tools.js';
import { buildProjectOverview } from '../scanner.js';
import { assertInsideProject, exists, generateThumbnailsBatch, isDir } from '../utils.js';

export function registerVisualTools(server: McpServer) {
  server.registerTool(
    'get_visual_assets',
    {
      title: '扫描封面与章节插图资产',
      description: '仅供 UI 调用：扫描 drafts/figs 与封面图、解析章图引用关系与成品封面参数',
      inputSchema: { project_dir: z.string() },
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
      const svgUrls: Record<string, string> = {};
      for (const item of foundImages) {
        if (!item.name.toLowerCase().endsWith('.svg')) continue;
        const svgRaw = await fs.readFile(item.path, 'utf8').catch(() => '');
        if (svgRaw.trim()) {
          svgUrls[item.path] = `data:image/svg+xml;base64,${Buffer.from(svgRaw, 'utf8').toString('base64')}`;
        }
      }

      const images = foundImages.map((img) => {
        const th = thumbs[img.path];
        return {
          ...img,
          width: th?.width,
          height: th?.height,
          thumbUrl: th?.dataUrl || svgUrls[img.path] || null,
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
              cover: frontMeta.cover || bookMeta.cover || '',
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
      inputSchema: { project_dir: z.string(), image_path: z.string() },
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
    'get_chapter_sections',
    {
      title: '读取章节二级小节目录',
      description: '仅供 UI 调用：解析指定章节内的 ## / ### 小节标题与行号，供精准插图定位使用',
      inputSchema: { project_dir: z.string(), chapter_path: z.string() },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, chapter_path }) => {
      const res = await getChapterSections(project_dir, chapter_path);
      return {
        content: [{ type: 'text', text: `已读取 ${res.fileName} 共 ${res.sections.length} 个小节标题` }],
        structuredContent: res,
      };
    },
  );

  server.registerTool(
    'insert_figure_to_chapter',
    {
      title: '将插图写入指定章节',
      description: '仅供 UI 调用：在指定章节文稿末尾或指定 ## 小节处精准插入 ![图注](figs/...) 块',
      inputSchema: {
        project_dir: z.string(),
        chapter_path: z.string(),
        image_rel_path: z.string(),
        caption: z.string().min(1),
        insert_mode: z.enum(['end', 'after_heading', 'after_first_para']).optional(),
        section_line_no: z.number().int().positive().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, chapter_path, image_rel_path, caption, insert_mode, section_line_no }) => {
      const res = await insertFigureToChapter({
        projectDir: project_dir,
        chapterPath: chapter_path,
        imageRelPath: image_rel_path,
        caption,
        insertMode: insert_mode,
        sectionLineNo: section_line_no,
      });
      return {
        content: [{ type: 'text', text: `已将插图写入 ${res.fileName}（${res.positionLabel}）` }],
        structuredContent: res,
      };
    },
  );

  server.registerTool(
    'update_cover_metadata',
    {
      title: '保存成品封面参数至 book_source.md',
      description: '仅供 UI 调用：更新 book_source.md 顶部 YAML Front Matter 的成品封面路径',
      inputSchema: { project_dir: z.string(), cover: z.string().optional() },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ project_dir, cover }) => {
      const resolved = path.resolve(project_dir);
      const cleanCover = cover?.trim() || '';
      const portableCover = cleanCover ? toPortableBookSourcePath(resolved, cleanCover) : '';
      await saveBookMeta(resolved, { cover: portableCover });

      const bookSourcePath = path.join(resolved, 'book_source.md');
      if (!(await exists(bookSourcePath))) {
        return {
          content: [{ type: 'text', text: '已保存封面配置至 book-meta.json（后续生成 book_source.md 时将自动同步）' }],
          structuredContent: { saved: true, savedToBookSource: false },
        };
      }

      const raw = await fs.readFile(bookSourcePath, 'utf8');
      const fmMatch = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
      if (!fmMatch) {
        return {
          content: [{ type: 'text', text: '已保存封面配置至 book-meta.json（book_source.md 缺少 YAML Front Matter，已跳过写回）' }],
          structuredContent: { saved: true, savedToBookSource: false },
        };
      }

      const lines = fmMatch[2].split(/\r?\n/).filter((l) => !/^(cover_art|cover_accent|selling_points|cover_layout)\s*:/.test(l));
      const idx = lines.findIndex((l) => /^cover\s*:/.test(l));
      if (portableCover) {
        const lineText = `cover: ${portableCover}`;
        if (idx >= 0) lines[idx] = lineText;
        else lines.push(lineText);
      } else if (idx >= 0) {
        lines.splice(idx, 1);
      }

      const nextContent = fmMatch[1] + lines.join('\n') + fmMatch[3] + raw.slice(fmMatch[0].length);
      await fs.writeFile(bookSourcePath, nextContent, 'utf8');
      return {
        content: [{ type: 'text', text: '已保存封面配置至 book-meta.json 与 book_source.md' }],
        structuredContent: { saved: true, savedToBookSource: true },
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
      inputSchema: { project_dir: z.string(), max_width: z.number().int().min(800).max(3000).optional() },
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
      inputSchema: { project_dir: z.string(), file_paths: z.array(z.string()) },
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

  server.registerTool(
    'render_svg_figure',
    {
      title: '矢量 SVG 转 Retina 2x 出版级信息图 PNG',
      description: '保存 SVG 矢量源码至 drafts/figs/，并调用本机 Chrome/Edge Headless 以 Retina 2x 分辨率渲染为纯白底 PNG 章节插图（零错字、样式绝对统一）。',
      inputSchema: {
        project_dir: z.string(),
        output_name: z.string().min(1).describe('输出文件名（不含或含扩展名均可，如 ch01-trap-concept）'),
        svg_code: z.string().optional().describe('完整 <svg ...>...</svg> 源码'),
        svg_path: z.string().optional().describe('已有本地 .svg 文件路径（如 drafts/figs/ch01.svg）'),
        width: z.number().int().min(600).max(3200).optional(),
        height: z.number().int().min(400).max(2400).optional(),
        dpr: z.number().int().min(1).max(3).optional(),
        force_white_bg: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ['app', 'model'] } },
    },
    async (args) => {
      const res = await renderSvgFigure({
        projectDir: args.project_dir,
        outputName: args.output_name,
        svgCode: args.svg_code,
        svgPath: args.svg_path,
        width: args.width,
        height: args.height,
        dpr: args.dpr,
        forceWhiteBg: args.force_white_bg,
      });
      return {
        content: [{ type: 'text', text: `SVG 矢量信息图已渲染输出至 ${res.relToDrafts}（${res.width}×${res.height} @${res.dpr}x，源稿 ${res.relSvgToDrafts}）` }],
        structuredContent: { svgRender: res },
      };
    },
  );

  server.registerTool(
    'compose_figures_overview',
    {
      title: '合成全书章节插图总览对比图',
      description: '将 drafts/figs/ 下的章节插图按序拼合为带编号与尺寸的高清网格总览图 overview_figs.png，供出版视觉一致性核验。',
      inputSchema: {
        project_dir: z.string(),
        file_paths: z.array(z.string()).optional(),
        output_path: z.string().optional(),
        cols: z.number().int().min(1).max(4).optional(),
      },
      _meta: { ui: { visibility: ['app', 'model'] } },
    },
    async (args) => {
      const res = await composeFiguresOverview({
        projectDir: args.project_dir,
        filePaths: args.file_paths,
        outputPath: args.output_path,
        cols: args.cols,
      });
      return {
        content: [{ type: 'text', text: `已合成全书 ${res.count} 张插图总览网格图：${res.relPath}（${res.width}×${res.height}）` }],
        structuredContent: { overview: res },
      };
    },
  );
}
