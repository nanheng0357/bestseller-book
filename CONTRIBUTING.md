# 贡献指南（Contributing Guide）

欢迎任何开发者与创作者为 **非虚构畅销书创作工坊（`bestseller-book`）** 提出 Issue、提交优化建议或发起 Pull Request（PR）！

---

## 一、提交 PR 的标准流程

1. **Fork 本仓库** 到你的 GitHub 账号下并克隆到本地。
2. 基于 `main` 创建语义化分支：
   - 新功能：`feat/<简短描述>`（如 `feat/chapter-wordcount-export`）
   - 问题修复：`fix/<简短描述>`（如 `fix/outline-part-matching`）
   - 文档或测试补充：`docs/<描述>` / `test/<描述>`
3. 在本地完成开发、构建与全部回归验证后提交 Commit，并推送至你的 Fork 分支。
4. 向本仓库 `main` 分支发起 **Pull Request**，请在描述中说明：
   - 改动动机与解决的问题；
   - 涉及的主要文件；
   - 本地跑过的测试结果。

---

## 二、本地开发与结构约定

- **共享 Python 核心脚本（`shared/bin/`）**：
  - V1（`skills/local-bestseller-book/bin/`）与 V2（`skills/local-bestseller-book-v2/bin/`）通过薄包装入口复用 `shared/bin/` 下的 `blocks.py`、`check_common.py`、`verify_docx.py`、`verify_ebooks.py` 与 `make_*.py`。
  - 修改构建或校验逻辑时，请优先更新 `shared/bin/` 避免 V1 / V2 产生分叉。
- **可视化工作台（`studio-app/`）**：
  - 服务端按领域拆分为 `src/server/` 与 `src/server/tools/`；
  - 前端按标签页与弹窗模块拆分为 `src/ui/` 与 `src/ui/tabs/`；
  - 修改 `studio-app/src/` 后，请务必运行 `npm run build` 更新 `studio-app/dist/app.html` 与 `studio-app/dist/server.mjs` 并一并提交。
- **配套 PDF 排版说明**：
  - 铜金版式 PDF 构建对接同级插件 `book-pdf-style`（`skills/local-book-pdf-style/`）；未安装该同级目录时，跨插件联调测试会自动跳过，不影响其它测试运行。

---

## 三、提交前必跑检查

发起 PR 前，请确保以下命令全部通过：

```bash
# 1. Python 共享构建、校验与跨插件测试（仓库根目录运行）
python -m unittest discover -s tests -v

# 2. 工作台 TypeScript 类型检查、打包构建、MCP 后端测试与浏览器 CDP E2E 测试
cd studio-app
npm ci
npm run verify
```

---

## 四、注意事项

- 严禁在代码、测试或提交记录中硬编码 API Key、个人路径或敏感凭据。
- 请勿提交 `.studio-data/`、临时生成书籍产物或 `node_modules/`（已包含在 `.gitignore` 中）。
- 本项目采用 [MIT License](LICENSE) 开源，提交 PR 即视为同意你的贡献按 MIT 协议授权发布。
