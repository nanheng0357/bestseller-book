## 2026-11-27：最终交付新增精装 HTML 电子书（用户指令）
- 用户指令：畅销书最终产物还应加一本 HTML 书籍，并给出定版提示词及样式（宋韵宣纸朱砂风、三套纸色、精装书封、杂志风目录、手写练习表、品牌弹窗等）。
- 新增 `references/html-ebook.md`：完整收录该规范（配置区、工程红线、视觉系统、页面结构、数据结构、执行与验收），Stage 6 照此执行。
- 新增 `bin/make_html.py`：从 `drafts/` 程序化组装 `const CH=[{t,g,h}]` 的单文件零外链 HTML（与 EPUB/PDF 共用 `blocks.py` 解析）；三套纸色（宣纸/竹青/松烟）+4 档字号+3 档行距、精装书封、分组目录（徽章/字数/分钟/状态/微进度）、续读与 ≥92% 自动已读、短引用 `.sutra-callout` 金句卡、表格空白格自动 `contenteditable` 手写（保存/清空）、`--brand-image` 才启用品牌弹窗、独立键 `ebook-<slug>-v1`；自检含外链 0、字数逐字比对、node --check JS 语法。
- 实测（2026-11-27，/tmp/htmltest 5 篇样本书，含编首语/练习表/金句）：V1 与 V2 脚本均构建成功，自检通过；解析核验——分编归属正确、可填写格 3 个（与空白单元格数一致）、金句卡/卡片标题/列表卡/加粗均命中、无品牌图时弹窗隐藏、带品牌图时 Base64 内嵌且弹窗文案齐全、外链 0、书名数字 365 被强调色突出。
- 接线：SKILL.md 的 Purpose、Stage 6（新增第 9 步）与 Output Contract 改为五件套（DOCX+排版PDF+EPUB+精装HTML+交付说明，缺一不可）；`references/typesetting.md` 新增 HTML 一节；`references/delivery-note-template.md` 交付清单与新增 HTML 条目同步；skill.yaml 描述同步。独立技能 `local_mobile_html_ebook` 同步升级为精装口径并指向本规范，不再交付简版。

## 更正（2026-11-08）：EPUB 虚拟环境注是错的
- 上一条把 Stage 6 EPUB 行写成"须用 `.venv/bin/python`（系统 python3 没有 ebooklib）"，实测错误：`make_epub.py` 自 2026-10-03 起已改用标准库 + 系统 zip 命令，不再依赖 ebooklib，系统 python3 直接运行且端到端建 EPUB 通过（mimetype 首条不压缩，自检通过）。已把该行改为"标准库 + 系统 zip 命令，系统 python3 直接运行，无需 ebooklib/虚拟环境"。
- 附带结论：本技能全部脚本均可用系统 python3 直接运行（`make_docx.py` 只需 python-docx，系统已有；`check.py`、`make_pdf_md.py` 纯标准库）。`.venv` 是历史遗留环境（2026-11-08 刚重建过 python 软链，本身完好），非必需，保留备查。

## 2026-11-08（V1/V2 可切换）
- 用户指令：创作畅销书之前先问用户用 V1 还是 V2。实现：V2 由 v2.0 备份全量恢复为独立技能 `local-bestseller-book-v2/`（与本技能并存，skill.yaml 已改名、include_in_prompt 关）；本技能 Stage 0 之前新增"版本选择门"，每次新书必问、点选，不默认；选 V2 则改读 V2 技能全程执行，中途不切换。
- 顺带修：两处 .venv 的 python 软链重建（虚拟机更换后丢失，site-packages 完好），根 .venv 验证 docx+ebooklib+lxml 通过；Stage 6 EPUB 行补虚拟环境注（须用 `.venv/bin/python`）。

## 回滚记录（2026-11-08，续：恢复到 v1）
- 用户指令：恢复到 5 天前（2026-11-03）的技能状态 = v1（v2.0 升级之前）。
- 操作：v1 备份 `~/workspace/custom-skills/.backup-bestseller-book-20261107-v1/` 全量恢复（rsync --delete，保留 .venv 与 CHANGELOG.md）；v2.0 状态已有备份 `.backup-bestseller-book-20261107-v2/`，v3.1 状态备份在 `.backup-bestseller-book-20261107-v3.1/`，两次回滚均可逆。
- 相对 v2.0 丢掉的：de-ai-guide 31 点全量退回 20 组（206 行 → 110 行）、ai_flavor.txt 99 行 → 57 行、check.py --tone-json 与全部结构检测、`references/ai-tone-triage.md`、`narrative-structure.md`、`final-polish.md` 三个文件、"赋能／闭环／抓手"移出报警项的修正。
- CHANGELOG.md 说明：v1 备份本身没有 CHANGELOG.md；本文件是 v2.0 之后版本的历史记录，予以保留并续记。
- 验证：恢复后与 v1 备份 diff 为空；de-ai-guide 110 行、ai_flavor.txt 57 行；check.py v1 在测试集上运行通过（WARNING 47，exit 0）；SKILL.md 内部引用无断链、无 v2.0 引用残留。

## 回滚记录（2026-11-08）
- 用户指令：回滚到 v2.0（v3.0 四源 human-writing／sepia／human-tone-writing／renwei-writing 升级之前的版本）。
- 操作：v2.0 备份 `~/workspace/custom-skills/.backup-bestseller-book-20261107-v2/` 全量恢复（rsync --delete，保留 .venv）；回滚前当前 v3.1 状态已完整备份到 `~/workspace/custom-skills/.backup-bestseller-book-20261107-v3.1/`，回滚可逆。
- 移除的 v3.0 内容：`references/human-voice.md`、`references/material-gate.md`、`references/human-revision.md`、de-ai-guide v3.0（翻案腔按动作禁、连词分流、借喻还原、第五铁律）、`assets/ai_flavor.txt` v3.0、check.py v3.0（变形翻案腔、等长连排、借喻候选、路标连词密度）、SKILL.md 接线、review-checklist 第 14 项。
- 移除的 v3.1 内容：`references/zhuque-calibration.md`（朱雀实测全记录）、de-ai-guide 朱雀实测补充、human-revision 节奏检查附节、SKILL.md 短篇接线。
- 连带 revert：附录支持（`bin/blocks.py`、`bin/make_pdf_md.py` 的 @appendix 规则，2026-11-07 为《未来》加的）；带附录的书再构建需重新加回。
- 不受影响：独立技能 local-deai-humanize（V5 配方与证据全在其中）、`~/workspace/opportunity-test/` 测试文章与 V5-新创作配方.md、MEMORY.md 记录。
- 验证：恢复后与 v2.0 备份 diff 为空；de-ai-guide 206 行、ai_flavor.txt 99 行；check.py v2.0 在测试集上运行通过（WARNING 45，exit 0）；tone-json 无 v3.0 字段。

# 畅销书创作技能变更日志

## v2.0 — 2026-11-07：去 AI 味深度优化（四源融合）
用户指令：按四个 GitHub 开源项目深度优化技能的去 AI 味能力。
回滚：v1 版备份在 `~/workspace/custom-skills/.backup-bestseller-book-20261107-v1/`（SKILL.md、assets、bin、references、skill.yaml 全量）。

### 来源（只借鉴方法与规则，不复制代码，不声称通过任何 AI 检测器）
- Humanizer-zh（op7418/Humanizer-zh，MIT，2026-09-23 修订版）：31 个检查点 A–F、约束优先级、保留边界。
- lieflat-less-ai-tone（larashero3-dotcom，CC BY-NC 4.0）：两轮实测（629 篇对照＋270 对配对复测，约 520 万字）、9 条第一层指标、X 级否决清单、A/B/C/H/X/F 分级工作流。
- sepia（Nanako0129/sepia，MIT，v0.13.0，基于 StoryScope arXiv:2604.03136）：三 pass 架构、校准到中间带、每篇只选 3–5 个动作、删除大于添加。
- shuorenhua（MrGeDiao/shuorenhua，MIT，v2.6.0）：保事实、保口气、三档编辑范围、只在用户说"别吹"时降宣传调、123 条正反测试。

### 改动清单
- `references/de-ai-guide.md` v2.0（110 行 → 206 行）：Humanizer-zh 31 点全量（旧版只有 20 组，且缺单句碎片、格言伪深度、句式复读、破折号、生造复合词、模糊关联、宣传语、借权威、回避"是/有"、粗体装饰、装饰标题、客服腔、免责填充、首句复读、谈论上一稿）；新增约束优先级（信息守恒 ＞ 范围文体 ＞ 作者声音 ＞ 表达问题）；新增第四铁律"校准到中间带"；新增 lieflat 9 条第一层指标与 X 级清单。
- `references/ai-tone-triage.md`（新增）：A/B/C/H/X/F 分级定义、X 级清单对照表、9 条第一层指标表、Stage 5 四步工作流（脚本检测 → 语义判读 → 先交检测报告等用户回复 → 改写复测对比）、"保留须举证""命中清单不可静默删项"。
- `references/narrative-structure.md`（新增）：sepia 三 pass 改编为非虚构章节——章节架构单（8 项决策）、QUD 检查、中段塌点、结构位置表、开篇写法、每章只选 3–5 个动作。
- `references/final-polish.md`（新增）：shuorenhua 终稿最后一遍——保住清单、三档范围（书稿默认 bounded）、只在用户说"别吹"时降调、删除测试与还原测试、正反自测方法。
- `assets/ai_flavor.txt` v2.0（57 行 → 99 行）：新增 A 级翻案腔（不是 A 而是 B 等 7 条正则）、结论提示冒号与起手式、翻译腔与"进行＋动词"；**实质修正：按 lieflat 配对复测把"赋能/闭环/无缝/抓手"移出报警项**（δ+0.10，不显著），只留 X 级注释防误改；同时注明"首先/其次/总之""这意味着""其"等永不入表。
- `bin/check.py` v2.0：新增结构级检测（翻案腔、结论提示冒号、顿号过密句、前置定语长句、破折号密度、衔接连环、同义重命名候选）与 C 级只报告指标（句长 CV、小标题密度）；新增 `--tone-json`（改前改后对比存档）；旧检查（禁用词、[待核实]、断号、来源、长句）行为不变，退出码规则不变。
- `SKILL.md`：Stage 3（规范卡分级＋de-ai-guide v2.0）、Stage 3.5（简报加架构单＋QUD＋3–5 个动作）、Stage 4（先架构后文字）、Stage 5（四步分级审稿＋终稿润色步骤）、Operating Rule 8（三条红线：X 级永不改、每章 3–5 个动作、先报告后改写）。
- `references/review-checklist.md`：第 11 项改为 11a/11b/11c 分级审稿＋架构先审；新增第 13 项终稿润色。
- `references/chapter-brief-template.md`：新增架构单、QUD 清单、中段事件、本章去 AI 动作四栏。
- `references/chapter-templates.md`：新增通用禁区与五种体例各自的结构风险提示。

### 实测证据（2026-11-07，/tmp/tone-test）
- 正样本（AI 味重）：翻案腔 2、结论冒号 2、顿号过密 2 句、前置定语 1 句、衔接连环 8 段、同义重命名候选 1 段、破折号 11.57 次/千字，全部命中。
- 改后复测：上述指标除 1 处有意保留的翻案腔（"你缺的不是时间，而是方法"，纠正真实误解，按规则 1 保留）外全部清零；AI 味命中 14 处 → 2 处。
- 反样本（干净文本，含"这意味着、首先、赋能、闭环"）：X 级表达零报警；唯一命中是 A 级"说到底"，属正确报警。
- 回归：禁用词、[待核实]残留、章节断号仍报 ERROR、退出码 1；无 `--tone-json` 也能正常运行。
- 调试记录：破折号曾因"——"与"—"重复计数虚高（34.72 次/千字），已修为去重计数（11.57）；前置定语曾因整句跨度误判干净长句，已改为按分句算跨度。

### 注意事项
- sepia 的小说叙事结论已按非虚构转译，证据强度低于原文研究，不要当成作者身份检测标准。
- lieflat 语料因版权不入库，报告时说"研究语料中的统计显著"，不说"本文统计显著"，更不能据此断言作者是 AI。
- 本技能不保证通过任何 AI 检测器；朱雀等检测是概率判断，结果会波动（与用户已定口径一致）。
