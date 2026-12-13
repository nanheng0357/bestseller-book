---
name: local-bestseller-book
description: 创作非虚构图书的完整执行指令：从版本选择门（V1/V2）、选题立项、书名命名、大纲、样章、写作简报、全稿、审稿到书稿交付（DOCX+EPUB+精装HTML电子书+PDF排版源文件/排版PDF+交付说明）。当用户说“写一本书”、“启动畅销书创作”或给出选题要求写书时使用。
---

# 畅销书创作指令（非虚构｜V1）

## Purpose
为用户创作非虚构图书的完整作业指令。用户只给一个选题，Agent 自动走完：选题立项 → 书名命名 → 大纲 → 样章 → 章节简报 → 全稿 → 审稿 → 书稿交付。范围止于书稿交付（含出版配套包：内容简介、作者简介；交付物含单文件精装 HTML 电子书，规范见 `references/html-ebook.md`），不做外部验证（试点内容、短视频测试）与分发（腰封、推荐语、营销推广）。版本选择：每次新书创作开始前，先按「版本选择门」问用户本次用 V1 还是 V2（见 Workflow 开头的版本选择门）。

## Workflow

### 版本选择门（每次新书必问）
每次新书创作开始前（Stage 0 之前），先通过 `ask_question` 问用户本次用 V1 还是 V2，给两个选项让用户点选，不默认、不猜：
- V1：本技能当前版本（2026-11-03 状态；去 AI 味 20 组旧版、`ai_flavor.txt` 57 行、`check.py` 无结构检测与 `--tone-json`）。
- V2：同插件下的变体技能 `../local-bestseller-book-v2/`（2026-11-07 四源融合版；去 AI 味 31 点全量、`ai_flavor.txt` 99 行、`check.py` 带结构检测与 `--tone-json`，另有 `ai-tone-triage.md`、`narrative-structure.md`、`final-polish.md` 与 Operating Rule 11 求助提示禁令）。
用户选 V1：按本技能继续。用户选 V2：改读同插件目录 `../local-bestseller-book-v2/SKILL.md`，全程按 V2 执行，本技能其余内容不再适用；该书的 Stage 0–6 与交付全部走 V2。版本一经选定，中途不切换；换版本等于重开一本书。

### Stage 0 选题立项
输入：用户给出的选题（一句话或一段描述）。
1. 画读者画像：具体到可描述的人群（身份、年龄、场景、痛点），越具体越好。
2. 选题三问自检：谁会买？他们现在为什么买不到满意的？市面上已有书为什么没解决？答不上来则打回（见 Operating Rules 第 7 条）。
3. 对标分析：按 `references/topic-brief-template.md` 中的方法，找 3–5 本同类书拆解结构、篇幅、定价；重点看差评区——读者抱怨没讲透的地方就是差异化机会。
4. 题材风险识别：按 `references/redlines.md` 判定题材风险等级（健康/医疗、法律、财经/投资、灵修/玄学、儿童/心理等），红线要求写入《选题立项书》；高风险题材在立项书中明确"正式出版前须请对应领域专家审读"。
5. 输出《选题立项书》（按 `references/topic-brief-template.md` 中的模板）。
门：用户确认立项书后进入 Stage 1。

### Stage 1 书名命名
1. 按 `references/naming.md` 的命名法，一次给出 3–5 个备选（主标题 + 副标题），每个附一句话卖点说明。
2. 备选书名去豆瓣读书 / 京东图书检索重名与撞车情况（使用 Antigravity 的 `search_web` 或 `browser` 子代理进行公开网页检索），报告结果。
3. 输出：《书名备选清单》。
门：用户拍板一个后进入 Stage 2。

### Stage 2 大纲
1. 定全书结构（编/章两级或章级均可），每章写明：标题、一句话主旨、3–5 个要点、预计字数。
2. 单章体量按"读者能一次读完"控制；全书总字数与立项书一致。
3. 解释型题材（心理、教育、健康、商业等）同步输出《全书理论框架说明书》`references/framework.md`（核心主张＋理论基石＋关键概念定义＋阶段口径，Stage 3.5 冻结后只读不改）。
4. 输出：完整目录 + 章节大纲（＋ framework.md，如有）。
门：用户确认后进入 Stage 3。

### Stage 3 样章试写
1. 从 `references/chapter-templates.md` 选一种章节体例（可微调），写第 1 章 + 另选 1 章，完整成稿。
2. 确立并写入《写作规范卡》：口吻（对谁说话、什么语气）、所选体例、术语口径表（含每个术语首次出现时的白话定义）、禁用词表、AI 味表达表、题材红线（按 `references/redlines.md`）。
3. 术语口径表、禁用词表、AI 味表达表同时存为文本文件（`terms.txt` / `banned.txt` / `ai_flavor.txt`），供 Stage 5 脚本检查使用。`terms.txt` 格式：每行 `标准词=别名1,别名2`（无别名可只写标准词）；`banned.txt` 格式：每行一个禁用词（`re:`开头为正则）；`ai_flavor.txt` 从 `assets/ai_flavor.txt` 起步，写作中发现新表达随时追加（格式见该文件头注释）。另建《人物/案例登记表》`roster.txt`（格式：每行 `名字 | 首次出现章节 | 脱敏状态 | 备注`，脱敏状态默认只取 `已脱敏`/`公开案例`，严禁自编虚构人物，`#` 开头为注释），Stage 4 写作时持续登记，供 Stage 5 重名与虚构检查使用。另建《来源登记表》`sources.txt`（格式见 `references/sources-guide.md`），Stage 4 写作时持续登记，供 Stage 5 核实闭环使用。另建《必备内容检查表》`required.txt`（格式见 `assets/required-starter.txt`），含红线触发内容的章节必须配齐必备内容，供 Stage 5 自动检查。
4. 输出：2 章样章 +《写作规范卡》。
门：用户确认口吻体例后，进入 Stage 3.5。

### Stage 3.5 章节写作简报
1. 主代理按 `references/chapter-brief-template.md` 为每章输出一页写作简报（本章钩子、核心论点、案例/数据清单、与上下章的衔接句、预计字数），存于 `briefs/`。
2. 简报是 Stage 4 写作的施工图：子代理写作以简报为准，不得偏离简报中的核心论点与案例清单；简报中已知的数据/引文来源先登记入 `sources.txt`，写作中新增的来源按 `references/sources-guide.md` 补充登记（大体量项目由主代理统一编号）。
3. 输出：全书《章节写作简报》（每章一页）。
门：用户抽查 2–3 章确认后冻结，进入 Stage 4；冻结后修改简报需用户明确指令。

### Stage 4 全稿写作
1. 大体量判定：预计总字数 > 10 万字或章节数 > 20 时，按 `references/large-scale.md` 组织子代理并行写作；以下为通用写作要求。
2. 按大纲逐章推进，定量（固定每天章节/字数）；先写完再改，写作中途不回头打磨。
3. 每章自检：紧扣本章主旨不跑题；案例、数据、引用按 `references/sources-guide.md` 做来源标记（`【S001】`）并登记入 `sources.txt`；不确定的事实标 `[待核实]`，绝不编造；本章使用的人物/案例名登记入 `roster.txt`；含红线触发内容（如自伤、抑郁）的章节必须配必备内容（求助热线等），登记入 `required.txt`（格式见 `assets/required-starter.txt`）。话术示例用 `> ` 块、警示用 `!> ` 块（见 `references/block-convention.md`）。
4. 输出：全稿初稿（每章一个文本文件，存于 `drafts/`；文件头规范：首个非空行为章节标题（`第X章 标题` 或 `# 标题`），其余按空行分段——`bin/make_epub.py` 与 `bin/make_pdf_md.py` 都依赖此约定）.
门：初稿完成后直接进入 Stage 5，写作中途不打扰用户；`STATUS.md` 须与 `drafts/` 实际进度一致。

### Stage 5 审稿
1. 先跑脚本（在书籍项目根目录执行，`bin/` 位于本技能目录下）：`python <skill_dir>/bin/check.py --dir drafts/`（terms.txt / banned.txt / roster.txt / sources.txt / required.txt / ai_flavor.txt / jargon.txt 存在即自动载入，无需逐个传参；心理/教育题材建议从 `assets/psych-jargon.txt` 起步建 `jargon.txt`），ERROR 级问题必须清零。
2. 全量核对引文标记：抽查不能代替逐条核对。把 `drafts/` 中全部 `【S...】` 标记逐个对到其登记来源的原文，核对标记前一句的引文、说法与出处是否与来源一致；未登记的引文、转述与表格同样逐条核对。并行写作的大体量项目先用脚本做全量比对，列出全部"标记前一句与来源对不上"的条目，再逐条人工裁定（改回来源原文、删改或确认转述有据），裁定结果写入《审稿报告》。第一轮审稿中发现任何一处伪引文、无据段落或出处安错，立即触发全量复核，不得以抽查通过收尾；复核的逐条裁定数与结论写入《审稿报告》。
3. 再按 `references/review-checklist.md` 做人工审稿，含题材红线专项复查（见 `references/redlines.md` 执行第 3 条）与第 10 项全书一致性通读。
4. 输出《审稿报告》（按 `references/review-report-template.md`；可选，大体量或高风险题材建议必出）。
输出：终稿（+ 审稿报告，如有）。

### Stage 6 交付
0. 封面与配图确认：向用户确认封面与章节配图方案——（A）用户已有图片；（B）双引擎出版级自动配图（`3:4` 精装成品封面与纯艺术意象走内置 `image-generator` / Nano Banana 3；章节逻辑图、对比架构、流程与坐标信息图一律走**矢量 SVG 源码 + 工作台 `render_svg_figure` Retina 2x 渲染 + `compose_figures_overview` 总览验收**，全书统一 `1600×1200` `#FFFFFF` 纯白融纸，存至 `drafts/figs/`，规范见 `references/typesetting.md`）；（C）纯文字极简铜金封面，确认后再开始构建。
1. 按 `references/typesetting.md` 生成终稿 DOCX：封面、说明页、目录、正文；交付前清除编辑标记（`【S001】`/`【S-new-N】`，用 `bin/make_docx.py --strip-cites` 或 typesetting.md 中的清除步骤）。
2. 排版样张确认：先用"前言 + 1 章代表章节"生成排版样张 PDF，用户确认样式后再全书构建（见 `references/typesetting.md` 中的排版样张一节）；样式分歧在样张阶段解决，不在全书建成后返工。
3. 用已安装的「畅销书 PDF 排版技能」`local-book-pdf-style`（位于 `~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/`）生成铜金版式排版 PDF（默认 A4 开本，方法见 `references/typesetting.md` 中的 PDF 一节：先跑 `bin/make_pdf_md.py --strip-cites` 生成排版源 Markdown，再执行 `build.py 稿件.md -o 输出.pdf` 与 `bin/check.py 输出.pdf`），验收不通过不交付。
4. 输出：终稿 DOCX + 排版 PDF + EPUB + 精装 HTML 电子书 +《交付说明》（按 `references/delivery-note-template.md`）；《审稿报告》如有，一并交付。
5. 交付物放在当前激活工作区 `books/<书名slug>/`（若无激活工作区，存放于 `C:\Users\Lenovo\.gemini\antigravity\scratch\<书名slug>\`）；过程稿（md/txt）放同目录 `drafts/`，不作为交付物，保留备查。
6. EPUB 用 `<skill_dir>/bin/make_epub.py --strip-cites` 从 `drafts/` 生成，方法见 `references/typesetting.md` 中的 EPUB 一节（标准库 + 系统 zip 命令，可用 `python` 直接运行，无需 ebooklib/虚拟环境）。
7. 版本与返工备份：终稿打版本号（v1.0 起），版本号与《变更日志》（审稿/返工阶段的实质修改逐条列出）写入《交付说明》；Stage 5 返工前先将 `drafts/` 备份为 `drafts-v1/`、`drafts-v2/`…再改，不直接覆盖。
8. 出版配套包（可选）：按 `references/blurb-template.md` 输出内容简介（200 字版 + 50 字版）与作者简介，一并交付；腰封文案、推荐语、营销话术不在本技能范围内，不做。
9. 精装 HTML 电子书（必交）：按 `references/html-ebook.md` 用 `bin/make_html.py` 从定版 `drafts/` 程序化组装 `<书名>-手机精装版.html`（终稿加 `--strip-cites`），方法见 `references/typesetting.md` 中的 HTML 一节。红线：100% 原文零删减、单文件零外链、独立 `localStorage` 键、三套纸色（宣纸/竹青/松烟）；品牌弹窗仅当用户上传品牌图/二维码图时才用 `--brand-image` 启用，未上传不生成弹窗。脚本自检（外链 0、章节数、字数比对、JS 语法）不通过不交付；交付说明中写明章节解析统计与本书专属视觉增强点。

## Output Contract
- Stage 0/1/2/3/3.5 结束必须经用户确认再进入下一阶段；Stage 4 写作中途不打扰；Stage 6 排版样张须经用户确认后再全书构建。
- 最终交付 = 终稿 DOCX + 排版 PDF + EPUB + 精装 HTML 电子书（`<书名>-手机精装版.html`） + 交付说明，缺一不可。
- 所有未核实的事实必须在交付说明的"待确认事项"中列出，不得隐瞒。

## Operating Rules
1. 全程中文；先给结论，不确定的信息明确标出并附来源。
2. 零虚拟人物与零虚拟场景铁律（默认生效）：全书默认严禁编造任何虚拟人物（如化名“小李”“张女士”“某来访者/宝妈/高管”等）及任何虚拟故事场景（如杜撰“深夜十一点某人在桌前……”），亦不为真实人物虚构职务、履历或细节。除用户本人明确授权或主动提供素材外，所有案例、对话与情节只能源于真实一手事实、公开可查资料（登记入 `sources.txt`），或改用纯客观机制拆解与通用动作指导，不得自行杜撰替代。
3. 中文排版硬性规则：正文段落首行缩进两个字符；多个连续双引号包裹的并列内容之间加顿号。
4. 对外发送、发布、上线前，必须先给用户看并等用户明确同意。
5. 不确定的事实标 `[待核实]`，绝不编造数据、案例、引文。
6. 用户已决定砍掉的项目是最终决定：不复活，不拿旧项目内容做新书素材。
7. 门禁回退：Stage 0 三问答不上来时，一次只向用户追问一个最关键的信息点；任何阶段门未通过，最多返工 2 轮，两轮后仍未通过则暂停，请用户明确决策（换方向 / 换选题 / 终止），不无限循环。
8. 去 AI 味是硬性要求：`ai_flavor.txt` 中的表达出现在稿件中即视为缺陷候选（脚本 `--aiflavor` 报 WARNING，人工审稿必须逐条处理：改写，或确认保留并注明理由）；详见 `references/de-ai-guide.md`。
9. 通俗易懂是硬性要求：读者按"高中生能读懂"设定——术语首次出现必须先给白话解释再点名；正文单句超过 40 字报 WARNING（`--max-sentence` 可调），人工拆分或确认保留；抽象概念配生活例子。检验标准：随机抽一段默读一遍，无需停顿思考。
10. 进度状态纪律：项目根目录维护 `STATUS.md`（格式见 `references/status-template.md`），每完成一章/一编更新一次；中断恢复时先读 `STATUS.md` 再动手，不凭记忆续写。
