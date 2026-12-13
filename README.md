# 非虚构畅销书创作工坊（Antigravity 插件）

本插件由原 Muse 平台《畅销书创作技能》完整迁移并适配为 **Antigravity 原生插件**，包含相互协同的双版本技能：

* **`local-bestseller-book`（V1 主入口）**：负责触发「版本选择门」（每次新书先让用户选择 V1 或 V2），并可按 V1 规则执行 Stage 0–6（含 Stage 5 全量引文逐条核对与精装 HTML 电子书）。
* **`local-bestseller-book-v2`（V2 四源融合变体）**：含 31 点全量去 AI 味、结构级 `check.py --tone-json`、叙事结构单、终稿润色规范及 Operating Rule 11（严禁自加心理热线/求助提示）。
* **默认创作铁律（V1 & V2 通用）**：默认严禁虚拟人物与虚拟场景（全书仅采用用户真实素材、可核实公开案例或纯客观机制与动作指引）；Stage 6 支持调用 Nano Banana 3（`image-generator`）直接生成含完整文字排版的 3:4 精装成品封面及纯白底章节概念信息图。

## 目录结构

```text
bestseller-book/
├── plugin.json
├── README.md
├── assets/logo.svg
└── skills/
    ├── local-bestseller-book/       # V1 主技能（含 bin/、references/、assets/）
    └── local-bestseller-book-v2/    # V2 变体技能（含 bin/、references/、assets/）
```

## 运行环境依赖

* Python 3.10+（本机已适配 `python` 命令与 UTF-8 读写）
* `python-docx>=0.8.11`（`bin/make_docx.py` 需要）
* 系统 `zip`（Info-ZIP，`bin/make_epub.py` 打包 EPUB3 需要）
* Node.js（可选，`bin/make_html.py` 构建后做 JS 语法自检）
* **外部可选联动**：Stage 6 生成铜金版式 PDF 对接独立插件 `book-pdf-style`（技能 `local-book-pdf-style`，位于 `~/.gemini/config/plugins/book-pdf-style/skills/local-book-pdf-style/`）。与本插件内置 `bin/make_pdf_md.py` 配合即可一键完成全套五件套交付。
