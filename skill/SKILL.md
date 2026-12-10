---
name: lceda-design-review
description: >-
  板鉴：嘉立创EDA 设计审查与增量改版 Agent。通过 lceda-pro CLI（V4.1.70+）
  对 .eprj3 工程执行数据采集 → 确定性规则检查（BOM/去耦/ERC/DRC/DFM）→
  AI 解读与修复建议 → 经确认的增量改版（Source API）→ 复检与差异报告。
  触发词："审查这个工程"、"检查这块板子"、"DFM 检查"、"BOM 检查"、
  "帮我改版"、"lceda-design-review"、"板鉴"。
  依赖：嘉立创EDA专业版桌面客户端 V4.1.70+（推荐 V4.1.118+）、Node.js ≥ 20。
---

# 板鉴 · 设计审查与增量改版工作流

> 状态：开发中（M1）。collect / revise 模块落地前，本 Skill 的对应步骤以
> 官方 easyeda-cli skill 的原始命令手工执行；规则/报告/AI 解读层已可用。

## 硬性规则

1. 一切 CLI 命令与 API 以本机 `--help` / `doc api` 输出为准，不凭记忆。
2. 每次调用检查顶层 `ok`；`invoke` 还要检查 `value` 业务结果。
3. Source 写后按依赖等待屏障：落盘 `waitForPersistReady`，画布/网表/DRC `waitForAllDocsConsistent`。
4. **写操作必须先向用户展示变更计划并获得确认**；写前导出备份。
5. 只写入 `SYS_FileSystem.getProjectsPaths()` 允许的根目录。
6. 结束时关闭自己创建的会话（`session close --session <id> --destroy`）；不动 origin:user 会话。
7. Windows：调用 CLI 前清除 `ELECTRON_RUN_AS_NODE`（封装层已处理）；路径一律正斜杠。

## 工作流

### 第 0 步 · 探测与门槛
```bash
node -e "import('./src/detect.js').then(async m => console.log(JSON.stringify(await m.detect(), null, 2)))"
```
- `evaluation.status` 非 `ok` → 按 problems 提示用户（安装/升级/选择版本），停止。
- 记录 executable 与 version；后续结论仅适用于该版本。

### 第 1 步 · 打开工程会话
```bash
"<executable>" doctor
"<executable>" open --path "<工程.eprj3>" [--headless true]
```
记录 sessionId。工程路径必须由用户提供，不得虚构。

### 第 2 步 · 数据采集（collect，开发中）
目标：产出归一化 ProjectSnapshot（src/schema.js）：
- 工程/图页结构：`dmt_Project.getCurrentProjectInfo`、`dmt_Schematic.getAllSchematicsInfo`
- 元件/BOM：Source get / 导出 BOM
- 网表：导出 netlist（先 `waitForAllDocsConsistent`）
- ERC/DRC：客户端检查结果读取
- 板级参数：层数/尺寸/板框
每项采集失败要显式记录，不得静默补空（规则引擎会报 data/no-components）。

### 第 3 步 · 确定性规则检查
```bash
node -e "…runRules(snapshot)…"   # src/rules/index.js
```
输出 Finding[]，按 severity 排序。此层零模型依赖，结果可单测复现。

### 第 4 步 · AI 解读（review）
- 用 `buildReviewPrompt(report)` 生成提示词，交给当前宿主模型（或用户指定的厂商 API）。
- `parseModelJson` + `validateAiReview` 校验输出；校验失败最多重试 2 次，仍失败则降级为"仅确定性报告"，并如实注明。
- AI 只解读与建议，不裁决；不得虚构报告外缺陷。

### 第 5 步 · 增量改版（revise，开发中，需用户确认）
1. 把用户变更请求 + AI fixPlan 转成 RevisionPlan（操作列表 + 锁定约束清单）；
2. 向用户展示计划，获得明确确认；
3. 导出改前备份（网表/BOM/截图）；
4. Source API 执行（update/updateAttribute/add…），逐项检查内层 ok；
5. 等待屏障 → 复检（回到第 2–3 步）→ 生成差异报告（变更前后对比）；
6. 任何一步失败：停止、报告、不继续后续写操作。

### 第 6 步 · 报告与清理
- `buildReport` + `renderMarkdown` 输出 Markdown/JSON 到工程目录（允许根内）。
- `session close --session <id> --destroy`。
- 向用户汇报：版本、发现项统计、结论、产物路径、失败步骤（如有）。

## 测试

```bash
npm test            # 常规环境
npm run test:local  # 受限沙箱（单进程）
```