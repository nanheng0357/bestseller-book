# 非虚构畅销书创作工坊（Antigravity 插件）

本插件由原 Muse 平台《畅销书创作技能》完整迁移并适配为 **Antigravity 原生插件**，提供双版本技能规范（V1 / V2）与 **MCP App 可视化创作工作台（`bestseller-book_studio`）**。

## 界面预览（Showcase）

### 1. 创作控制台概览与数据图表
> 固定柔雾鼠尾草绿侧栏 + Stage 0–6 门禁流水线 + 分章字数分布柱状图 + 项目成熟度五维雷达图 + 后台自动静默刷新

![创作控制台概览与进度图表](docs/screenshots/01-overview-dashboard.png)

### 2. 阶段产物右侧内嵌阅览与 AI 修改建议闭环
> 点击任意阶段直接展开 Markdown 产物排版预览，底部填写修改意见可直发 AI 修订落盘，审阅无误后一键推进下一阶段

![阶段产物内嵌阅览与AI修改建议](docs/screenshots/02-stage-artifact-review.png)

### 3. 自由装帧封面工作台与双引擎插图画廊
> AI 读稿自主设计 3:4 精装成品封面（支持换版重生成与意见微调重绘）+ 引擎 A（SVG 矢量 2x 信息图）& 引擎 B（Nano Banana 3 艺术隐喻/非文字图案）

![自由装帧封面与双引擎配图画廊](docs/screenshots/03-visuals-cover-studio.png)

### 4. 脚本审稿分级过滤与 6 维去 AI 味诊断矩阵
> 高优问题/ERROR/AI味/钩子/术语分类筛选 + 翻案腔/顿号密度/长定语/句长 CV 阅读节奏曲线与分章热力矩阵

![脚本审稿与6维去AI味诊断](docs/screenshots/04-check-and-tone.png)

### 5. Stage 6 四端统一交付与版权扉页实时预览
> 运行环境自检 + 版权扉页二维码与文案实时预览 + DOCX / EPUB / 精装 HTML / 铜金 PDF / 交付说明 / ZIP 归档 6 步一键终极发布

![Stage 6 五件套交付中心](docs/screenshots/05-deliver-center.png)

## 核心能力体系

* **`local-bestseller-book`（V1 主入口）**：触发「版本选择门」（新书先选定 V1 或 V2 并在全程锁定），支持按 V1 规则执行 Stage 0–6 全流程。
* **`local-bestseller-book-v2`（V2 四源融合变体）**：含 31 点全量去 AI 味、结构级 `check.py --tone-json`、叙事结构单、终稿润色规范及 Operating Rule 11（严禁自加求助提示）。
* **默认创作铁律（V1 & V2 通用）**：默认严禁虚拟人物与虚拟场景；Stage 6 支持调用 Nano Banana 3（`image-generator`）直接生成含完整文字排版的 3:4 精装成品封面与纯白底章节插图。
* **可视化创作工作台（`studio-app/`）**：
  * **概览与进度图表**：Stage 0–6 门禁流水线、章节字数柱状/累积曲线、目标篇幅预警、`STATUS.md` 状态可视更新、项目一键初始化。
  * **章节、大纲与脚手架**：章节生产矩阵、按 `@part` 分编编排、大纲进度对照与缺失骨架一键批量生成、章节新建/改名/安全调序重编号、双栏沉浸式 Markdown 编辑与主题排版实时预览、全书草稿快照备份与回滚、全书全文检索（`Ctrl+K`）。
  * **脚本审稿与深度体检**：一键运行 V1/V2 `check.py` 与错误行定位跳改、V2 6 维去 AI 味图表与润色前后基线对比、Stage 5 十二项人工审稿门禁清单、`claims.txt` 核心论点管理、引文 `【Sxxx】` 双向交叉体检、跨章重复段落指纹查重与全书口头禅挖掘。
  * **五张登记簿与七大词库闭环**：完整增删改 `sources.txt` / `roster.txt` / `terms.txt` / `banned.txt` / `required.txt` / `ai_flavor.txt` / `jargon.txt`，支持 `sources.txt` 全书引用反向索引跳改与未引用条目安全清理、批量粘贴导入、跨书复用、规则与正则即时沙盒试跑，以及基于术语表的全书纠偏/正则替换与一键撤回。
  * **四端统一交付与衍生资产中枢**：内置 Stage 6 上线前 7 项「起飞前体检 (Preflight)」及「一键终极发布流水线」（体检 → 四端构建与 DOCX/EPUB/HTML/PDF 自动质检 → 更新交付说明 → ZIP 归档）；支持 DOCX (`verify_docx.py`) 与 EPUB/HTML (`verify_ebooks.py`) 全覆盖质检、390px 手机 HTML 试读器、PDF 书签/原生预览体检与 EPUB3 Spine/Nav 体检；支持按 `##` 小节精准插图、编辑框出版块快插；集中管理 `exports/oral-scripts/` 口播配音稿与 `exports/promo/` 金句卡片，自动生成 `blurb.md`、`promo-kit.md` 及《交付说明.md》。

## 目录结构

```text
bestseller-book/
├── plugin.json
├── mcp_config.json
├── README.md
├── assets/logo.svg
├── shared/bin/                      # 单一源脚本：blocks.py, check_common.py, verify_docx.py, verify_ebooks.py, make_*.py
├── skills/
│   ├── local-bestseller-book/       # V1 主技能（bin/ 为 shared/bin 薄包装）
│   └── local-bestseller-book-v2/    # V2 变体技能（含 31 点去 AI 味、check.py 等）
├── studio-app/                      # MCP App 可视化工作台（TypeScript + esbuild）
│   ├── src/server.ts & src/server/  # MCP 入口与按领域拆分的 tools/ 后端服务模块
│   ├── src/ui.ts, ui.html, styles.css & src/ui/ # 软陶风格样式、编辑器/向导与交互模块
│   └── tests/                                   # studio.test.mjs (MCP E2E) + ui-e2e.test.mjs (Chromium CDP 真实 UI E2E)
└── tests/test_shared_bin.py                     # Python 共享构建与校验脚本测试
```

## 运行环境依赖

* **Node.js 18+**（建议 **Node 22+**；运行工作台服务及内置浏览器 CDP 自动化测试需 Node 22+/24 原生 `WebSocket`）
* **Python 3.10+**（适配 `python` 命令与 UTF-8 读写）
* Python 依赖库：`python-docx`、`pillow`、`reportlab`、`pypdf`（工作台「运行环境自检」可一键检测）
* 系统 `zip`（Info-ZIP，`make_epub.py` 打包 EPUB3 需要）
* **外部联动**：铜金版式 PDF 对接同级插件 `book-pdf-style`（位于 `~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/`）。

## 开发与验证命令

```bash
# 1. 运行 Python 共享构建脚本测试
python -m unittest discover -s tests -v

# 2. 运行工作台 TypeScript 类型检查、构建打包、MCP 后端 E2E 与真实浏览器 UI E2E 回归测试
cd studio-app
npm run verify
```
