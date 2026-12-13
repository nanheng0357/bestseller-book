# 非虚构畅销书创作工坊（Antigravity 插件）

本插件由原 Muse 平台《畅销书创作技能》完整迁移并适配为 **Antigravity 原生插件**，提供双版本技能规范（V1 / V2）与 **MCP App 可视化创作工作台（`bestseller-book_studio`）**。

## 核心能力体系

* **`local-bestseller-book`（V1 主入口）**：触发「版本选择门」（新书先选定 V1 或 V2 并在全程锁定），支持按 V1 规则执行 Stage 0–6 全流程。
* **`local-bestseller-book-v2`（V2 四源融合变体）**：含 31 点全量去 AI 味、结构级 `check.py --tone-json`、叙事结构单、终稿润色规范及 Operating Rule 11（严禁自加求助提示）。
* **默认创作铁律（V1 & V2 通用）**：默认严禁虚拟人物与虚拟场景；Stage 6 支持调用 Nano Banana 3（`image-generator`）直接生成含完整文字排版的 3:4 精装成品封面与纯白底章节插图。
* **可视化创作工作台（`studio-app/`）**：
  * **概览与进度图表**：Stage 0–6 门禁流水线、章节字数柱状/累积曲线、目标篇幅预警、`STATUS.md` 状态可视更新、项目一键初始化。
  * **章节、大纲与脚手架**：章节生产矩阵、按 `@part` 分编编排、大纲进度对照与缺失骨架一键批量生成、章节新建/改名/安全调序重编号、双栏沉浸式 Markdown 编辑与主题排版实时预览、全书草稿快照备份与回滚、全书全文检索（`Ctrl+K`）。
  * **脚本审稿与深度体检**：一键运行 V1/V2 `check.py` 与错误行定位跳改、V2 6 维去 AI 味图表与润色前后基线对比、Stage 5 十二项人工审稿门禁清单、`claims.txt` 核心论点管理、引文 `【Sxxx】` 双向交叉体检与章节结构块密度审计。
  * **五张登记簿与批量纠偏**：完整编辑 `sources.txt` / `roster.txt` / `terms.txt` / `banned.txt` / `required.txt`，支持基于术语表的全书别名纠偏、自定义/正则批量替换与一键撤回。
  * **四端统一交付与原位试读体检**：一键导出 DOCX、EPUB3、精装 HTML、铜金排版 PDF、合并纯文稿、前 N 章推广试读包及全书归档 `.zip`；四端统一视觉主题（`copper` / `business` / `warm` / `magazine`）与扉页二维码引导图预览；内置 390px 手机 HTML 试读器、PDF 书签/原生预览体检与 EPUB3 Spine/Nav 体检；自动生成 `blurb.md` 配套简介与《交付说明.md》。

## 目录结构

```text
bestseller-book/
├── plugin.json
├── mcp_config.json
├── README.md
├── assets/logo.svg
├── shared/bin/                      # 单一源脚本：blocks.py, make_docx/epub/html/pdf_md.py
├── skills/
│   ├── local-bestseller-book/       # V1 主技能（bin/ 为 shared/bin 薄包装）
│   └── local-bestseller-book-v2/    # V2 变体技能（含 31 点去 AI 味、check.py 等）
├── studio-app/                      # MCP App 可视化工作台（TypeScript + Vite/esbuild）
│   ├── src/server.ts & src/server/  # MCP 工具与后端服务模块
│   ├── src/ui.ts, ui.html & src/ui/ # 软陶风格 UI 与交互模块
│   └── tests/studio.test.mjs        # 端到端 MCP 回归测试
└── tests/test_shared_bin.py         # Python 共享构建脚本测试
```

## 运行环境依赖

* **Node.js 18+**（运行工作台服务与 `npm run verify` 构建测试）
* **Python 3.10+**（适配 `python` 命令与 UTF-8 读写）
* Python 依赖库：`python-docx`、`pillow`、`reportlab`、`pypdf`（工作台「运行环境自检」可一键检测）
* 系统 `zip`（Info-ZIP，`make_epub.py` 打包 EPUB3 需要）
* **外部联动**：铜金版式 PDF 对接同级插件 `book-pdf-style`（位于 `~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/`）。

## 开发与验证命令

```bash
# 1. 运行 Python 共享构建脚本测试
python -m unittest discover -s tests -v

# 2. 运行工作台 TypeScript 类型检查、构建打包及端到端回归测试
cd studio-app
npm run verify
```
