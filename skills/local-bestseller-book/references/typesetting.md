# DOCX 排版规范（中文图书）

用标准脚本生成（代替每次手写排版代码）：
`python3 bin/make_docx.py --dir drafts/ --title "书名" --author "作者" --output 终稿.docx [--flyleaf-image 扉页图.png] [--flyleaf-caption "引导文案"]`
终稿交付加 `--strip-cites` 清除 `【S001】`/`【S-new-N】` 编辑标记。
以下为样式规范（脚本已按此实现，手工调整时对照）：

## 正文样式
```python
from docx import Document
from docx.shared import Pt, Cm
from docx.oxml.ns import qn

doc = Document()
normal = doc.styles['Normal']
normal.font.name = 'Times New Roman'          # 西文
normal.element.rPr.rFonts.set(qn('w:eastAsia'), '宋体')  # 中文
normal.font.size = Pt(12)                     # 小四
pf = normal.paragraph_format
pf.first_line_indent = Pt(24)                 # 首行缩进两个字符（12pt × 2）
pf.line_spacing = 1.75                        # 舒适书稿行距（与四端对齐）
pf.space_before = Pt(0)
pf.space_after = Pt(6)
```

## 标题样式
- 一级标题（章）：黑体、三号（16pt）、居中，段前段后各 1 行，单独成页起始可另起页。
- 二级标题（节）：黑体、四号（14pt）、左对齐。
- 三级标题：黑体、小四（12pt）、左对齐。
- 设置标题样式的中文字体同样为黑体（`w:eastAsia`）。

## 特殊块样式（话术示例块 / 警示块）
稿件中 `> ` 开头的是话术/示例块，`!> ` 开头的是警示块（见 `references/block-convention.md`）。
```python
from docx.oxml import OxmlElement

def set_shading(paragraph, fill):
    pPr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:fill'), fill)
    pPr.append(shd)

def set_para_border(paragraph, color='B8682F', sides=('left',), sz='18'):
    pPr = paragraph._p.get_or_add_pPr()
    pBdr = OxmlElement('w:pBdr')
    for side in sides:
        el = OxmlElement(f'w:{side}')
        el.set(qn('w:val'), 'single')
        el.set(qn('w:sz'), sz)
        el.set(qn('w:color'), color)
        el.set(qn('w:space'), '8')
        pBdr.append(el)
    pPr.append(pBdr)

# 话术/示例块：浅底 F7F2E8 + 左侧金线，首行缩进 2em（24pt），行距 1.65
p = doc.add_paragraph('推荐说法（先陈述事实，再给出动作）："先把桌面资料归位，再开始下一项。"')
p.paragraph_format.first_line_indent = Pt(24)
p.paragraph_format.line_spacing = 1.65
set_shading(p, 'F7F2E8')
set_para_border(p, sides=('left',))

# 警示块：浅底 FDF8EE + 四边框，段首加"⚠ "，首行不缩进
p = doc.add_paragraph('⚠ 若长期出现严重失眠或持续情绪低落，请及时咨询专业医疗机构人员。')
p.paragraph_format.first_line_indent = Pt(0)
set_shading(p, 'FDF8EE')
set_para_border(p, sides=('top', 'left', 'bottom', 'right'))
```
注意：同一块内的连续行各自成段、样式相同，不要合并成一段。

## 页面
- 页边距：上下 2.54cm，左右 3.18cm（Word 默认）。
- 页眉：书名；页脚：页码居中（封面、说明页、目录页不编页码或用罗马数字，正文另起）。

## 文档结构顺序
1. 封面页：书名（大字居中）、作者署名、日期。
2. 说明页：内容说明 / 审读说明（如有）。
3. 目录页：用 Word 自动目录域（`bin/make_docx.py` 已内置），在 Word 中右键"更新域"生成；
   手工排版时：引用→目录→自动目录，标题必须用标题样式（Heading 1/2），不得手打页码。
4. 正文：按大纲章节顺序。

## 标点硬性规则
- 全角标点；中英标点不混用。
- 多个连续双引号包裹的并列内容之间加顿号，如（"A"、"B"、"C"），不直接并列。
- 数字、单位、百分比格式全文统一。

## 生成后必查
- 目录标题与正文标题逐字一致。
- 正文段落首行缩进抽查 10 处以上，无漏缩进。
- 无孤行（段首单独一字被挤到行末等明显版式问题顺手修掉）。

## AI 配图与信息图双引擎联动规范（SVG Retina 2x + Nano Banana 3）
- **触发时机**：Stage 6 第 0 步用户确认启用配图时，先统一定调全书视觉主题（`copper` / `business` / `warm` / `magazine`），按图谱类型分流双引擎生成并保存到 `drafts/figs/`：
  1. **出版级精装成品封面（`figs/cover_full.png` — 引擎 B：Nano Banana 3）**：由 AI 通读本书《选题立项书》《大纲》与书名定调，自主决定最贴合本书内容与读者心智的装帧流派、色彩企划与视觉隐喻，以**一线书籍装帧艺术总监**视角主导 `3:4` 竖版成品封面设计，由 **Nano Banana 3（`image-generator`）一次性生成包含完整中文文字排版的精装封面**，不锁死固定模板，同时严格遵循出版级质量底线：
     - **构图与呼吸留白**：整幅保留 **40% 以上干净留白区**（如非对称三分构图、大图小文留白或居中碑铭式）；四周严格预留 **≥ 8%–10% 出血安全边距**，禁止任何文字或主视觉元素贴边被裁切。
     - **四级字体层级秩序**：
       1. **L1 主标题**（占视觉权重 60%）：厚重端正的中文高定宋体/现代黑体，字号醒目克制，禁止花哨变形艺术字；主标题内核心点睛词可用金属箔色或主点缀色作唯一高亮焦点。
       2. **L2 副标题**（占权重 20%）：字号约为主标题的 35%–45%，字距舒朗，安静承托书名主旨。
       3. **L3 核心卖点 / 腰封区**（占权重 12%）：最多 2 句精炼卖点文案，置于极细分隔线或腰封区块内。
       4. **L4 作者署名与眉标**（占权重 8%）：`作者 · 著` 克制落款于版面下方或角落，不喧宾夺主。
     - **色彩克制与物理材质**：全封面建议控制在 **1 主色 + 1 辅色 + 1 点睛色（≤ 3 色）**，呈现特种艺术纸纤维、压凹、烫哑金或布纹/宣纸肌理等真实书籍装帧触感，**严禁廉价网图海报感、多巴胺彩虹渐变与炫光特效**。
     - **单一核心意象隐喻**：只用 1 个精准克制的主视觉隐喻（禁止堆砌杂乱图标），支持基于原封面参考按用户修改意见迭代微调重绘或推翻重做。
     - **交付绑定**：通过 `make_pdf_md.py --cover drafts/figs/cover_full.png`（或前置 YAML `cover:`）全幅满铺写入 PDF，并同步传入 `make_epub.py --cover` 与 `make_docx.py --cover`。
  2. **章节双引擎配图与按章自动规划（`figs/chXX-*.png`）**：先通读章节正文，按表达需要自动匹配最合适的引擎：
     - **引擎 A（矢量 SVG + Retina 2x 渲染）**：逻辑架构、双栏对照、多步接力流程、象限矩阵与坐标趋势图等**需要清晰中文标签的信息图**，禁止交由扩散模型硬画文字，统一由 AI 编写严谨网格规范的 `SVG` 源码（`viewBox="0 0 1600 1200"`，纯白无框融纸 `#FFFFFF`，左上 `FIG. XX` 英文眉标 + 粗体主观点标题 + 底部文献出处注脚 + 匹配 `visualTheme` 色板），调用工作台 MCP 工具 `render_svg_figure` 保存 `.svg` 源稿并光栅化输出 `1600×1200` 高清 PNG。
     - **引擎 B（Nano Banana 3 艺术隐喻插画与非文字性各类图案绘制）**：专用于**无需密集汉字的纯隐喻场景、抽象概念图形、视觉符号图腾及各类非文字性图案绘制**，调用 `image-generator` 生成 `4:3` 纯白底 `#FFFFFF` 融纸插画；支持依据单张修改意见对 `.svg` 源稿或位图参考重绘迭代。在正文对应段落下方独立成行写入 `![图注说明](figs/chXX-*.png)`。
  3. **全书配图总览核验与精密表格**：全部章节插图生成后，调用 `compose_figures_overview` 合成总览对比网格图并用 `read_file` 横向检视风格统一性；多列数值对比仍优先使用 Markdown 表格（自动渲染为铜金三线表）。
- **质量门禁**：封面及每张插图生成后先用 `read_file` 读图目视核验（逐字检查零错字无乱码、留白与边距舒适、纯白融纸无灰底裁切），再运行 `build.py --asset-dir drafts/` 与 `bin/check.py` 验收。

## 排版 PDF（用「畅销书 PDF 排版技能」`local-book-pdf-style`）
- PDF 生成一律调用已安装的 `local-book-pdf-style`（位于 `~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/`），不用 soffice 直接转 DOCX（样式以该技能的铜金畅销书版式为准，默认 A4 开本，支持 `--page-size a4|16k|b5`）。
- 步骤：
  1. 用 `bin/make_pdf_md.py` 将 `drafts/` 转为该技能的 Markdown 稿件：
   `python <skill_dir>/bin/make_pdf_md.py --dir drafts/ --title "书名" --author "作者" --output 稿件.md [--flyleaf-image 扉页图.png] [--flyleaf-caption "引导文案"]`
   终稿交付构建必须加 `--strip-cites`（清除 `【S001】`/`【S-new-N】` 编辑标记，读者版不带审计标记；样张可不加）
   （自动处理 front matter＋`@chapter`/`@preface`/`@epilogue` 标记＋第X章前缀剥离；若同目录存在 `book-meta.json` 且其 `parts[]` 配置了 `lead` 编导语，将自动在 PDF `@part` 页、DOCX 分部扉页、EPUB 分部页及 HTML 编首卡四端同步渲染强钩子导语；手动加 `@part` 时紧随其后的首段正文即作为编导语）。格式细节见该技能 `SKILL.md`，示例见其 `examples/sample.md`。
  2. `python ~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/build.py 稿件.md -o 输出.pdf`（样张加 `--sample`）
  3. `python ~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/bin/check.py 输出.pdf`，全部通过才交付；未通过则修样式或构建脚本，不交付。
- 该技能自动处理：双栏目录 + 真实页码 + 全部内部跳转链接、页眉页脚、连续 `""` 自动修成 `"、"`（与本指令的标点铁律一致）、正文与引用块首行缩进 2em 及舒朗行距（正文 leading 22.8pt / 引用块 21.0pt）、版权页高辨识度扉页引导图（最大 `88mm×54mm` 居中展示）。
- PDF 为精美排版版：用于阅读、审阅、发给他人；需改内容时改文稿后重新构建。

## 排版样张（Stage 6 门禁）
- 全书构建前，先用"前言 + 1 章代表章节"生成排版样张 PDF，发用户确认样式（封面、版式、配色、字号、目录样式）。
- 样张确认通过后，才执行全书构建；样式分歧在样张阶段解决，不在全书建成后返工。
- 样张章节应覆盖本书用到的特殊块（`>` 话术示例块、`!> ` 警示块、表格、插图），
  否则用户确认样式时看不到这些块的排版效果；若代表章节没有，从其他章节拼一段进来。

## EPUB（默认交付）
- 定位：上架电子书平台（微信读书、豆瓣阅读等）用的格式；默认包含在交付中，与 DOCX/PDF 一起生成。
- 命令：`bin/make_epub.py --dir drafts/ --title "书名" --author "作者" --output <书名slug>.epub [--cover 封面.jpg] [--flyleaf-image 扉页图.png] [--flyleaf-caption "引导文案"]`；终稿加 `--strip-cites` 清除编辑标记
- 实现：手写 EPUB3 模板＋Python 标准库 `zipfile` 打包，**不依赖 ebooklib 与外部 `zip` 工具**（2026-10-03 起改用自研模板）。只需系统 `python3`，无额外 venv/CLI 依赖。
- 输入约定：`drafts/` 下每章一个 .txt/.md 文件，文件名排序即章节顺序；每文件首个非空行为章节标题，其余按空行分段。
- 中文排版：CSS `p { text-indent: 2em; }`（首行缩进两个字符），`lang="zh"`，自动生成标题页，目录（NCX/Nav）自动生成；封面图片可选；正文插图（`figure` 块）自动收进 `EPUB/images/`。
- 硬规则（2026-10-03 真机事故换来的，勿删）：
  1. 包内一切文件名必须 ASCII——封面无论原名叫什么，强制改名为 `cover.png`（中文文件名会导致部分电脑/手机阅读器直接拒开）；
  2. `mimetype` 必须是 zip 首个条目且不压缩；
  3. 目录双保险：EPUB3 `nav`（`xmlns:epub` 声明必须在 `<html>` 根元素上）＋ EPUB2 `ncx`；`ncx` 的 `dtb:uid` 必须与 OPF 的 `dc:identifier` 一致；目录页必须 linear 进 spine，顺序为封面→扉页→目录→正文；
  4. 构建后自动跑全量自检（mimetype/ASCII 文件名/manifest-spine-nav-ncx 互查/目录条目数），不通过则非零退出，**不许带病交付**。

## 精装 HTML 电子书（默认交付，2026-11-27 起）
- 定位：手机/微信内离线阅读的单文件精装版，与 DOCX/PDF/EPUB 并列必交；完整规范（用户 2026-11-27 定版提示词）见 `references/html-ebook.md`，本节只记构建方法。
- 命令：`bin/make_html.py --dir drafts/ --title "书名" --subtitle "副标题" --author "作者" --slug <book-slug> --output "<书名>-手机精装版.html"`；终稿交付加 `--strip-cites` 清除编辑标记。可选 `--kicker`（英文眉标）、`--brand`（品牌名，缺省随作者署名）、`--preset song|magazine|business|warm`（默认 song 宋韵宣纸朱砂风）、`--brand-image 品牌图`（仅用户上传品牌图/二维码图时启用开屏弹窗，未上传不生成）、`--brand-guide "引导文案"`（支持回车或 `|` 分行，留空则不渲染文字）、`--sutra-chapters 附录,原文`（整章经卷装裱的章题关键词）、`--version v1.0`。
- 输入约定与三端共用：`drafts/` 每章一个 .txt/.md，首个非空行为标题，排序用 `blocks.chapter_sort_key`；「第X编 …」文件为编标记（设其后章节的分编 `g`，有正文则本身作为编首语入册）；正文块解析共用 `bin/blocks.py`，与 EPUB/PDF 口径一致。
- 实现要点（脚本已内置，勿手写 HTML 逐章拼贴）：`const CH=[{t,g,h}]` 程序化组装、原文零删减；CSS/JS/噪点纹理/SVG 饰角全内嵌，品牌图与正文插图 Base64 内嵌，外链为零；`localStorage` 键 `ebook-<slug>-v1` 存 `{read,pos,notes,last,theme,font,lh}`；三套纸色（宣纸 `#f4efe6`/竹青 `#e6ede1`/松烟 `#111317`）+ 4 档字号 + 3 档行距；首页精装书封 + 杂志风分编目录（徽章/字数/预计分钟/已阅状态/微进度条）+ 进度与续读；阅读页毛玻璃栏 + 实时进度线 + 章头 + 自动装裱（短引用→ `.sutra-callout` 卷轴金句卡、练习类 h2→卡片标题、列表→卡片、表格→ `.tbl` 横滑卡）；表格空白单元格自动升级 `contenteditable` 手写格（提示栏 + 清空本表 + 自动保存）；读至 ≥92% 自动标记已读；悬浮双钮（小节导航/回顶）+ 排版抽屉 + Toast。
- 构建后自检（脚本自动跑，不过不交付）：外链 0、模板占位符清零、源正文字数与渲染字数逐字比对一致、有 node 时内嵌 JS 过 `node --check`。交付前再人工抽查：手机宽度目检首页与一章、点开一章验证续读恢复与手写格保存。
