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

> 状态：M3 核心已落地。detect / collect / rules / report / review / revise 模块均已实现并实测：
> T1 冒烟、T2 真实夹具审查、T3 增量改版闭环全部通过。主入口 `scripts/review.mjs`。

## 硬性规则

1. 一切 CLI 命令与 API 以本机 `--help` / `doc api` 输出为准，不凭记忆。
2. 每次调用检查顶层 `ok`；`invoke` 还要检查 `value` 业务结果。
3. Source 写后按依赖等待屏障：落盘 `waitForPersistReady`，画布/网表/DRC `waitForAllDocsConsistent`。
4. **写操作必须先向用户展示变更计划并获得确认**；写前导出备份。
5. 只写入 `SYS_FileSystem.getProjectsPaths()` 允许的根目录。
6. 结束时关闭自己创建的会话（`session close --session <id> --destroy`）；不动 origin:user 会话。
7. Windows：调用 CLI 前清除 `ELECTRON_RUN_AS_NODE`（封装层已处理）；路径一律正斜杠。
8. **画布读模型渲染等待**：`open --path` 后工程异步加载，须轮询 `getCurrentProjectInfo` 至拿到 uuid；
   `openDocument`+`waitForDocumentReady` 后读模型仍异步构建，须显式延时 ~3s 再读网表/ERC，否则读到空（详见 docs/api-notes.md）。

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

### 第 2 步 · 数据采集（collect，已实现 src/collect.js）
`collectSnapshot(exe, sessionId)` 产出归一化 ProjectSnapshot（src/schema.js）：
- 工程/图页：轮询 `getCurrentProjectInfo` 至就绪 → `getAllSchematicsInfo`
- 多原理图迭代：逐图 `openDocument`+`waitForDocumentReady`+渲染等待(~3s) → `getNetlist('JLCEDA')` + `sch_Drc.check`，合并（元件按位号去重、网络按名合并）
- BOM：`getBomFile('csv')`（TSV、位号分组）补充属性
- DRC：激活 PCB 画布后 `pcb_Drc.check`（空板/无PCB跳过）
每步失败显式记录到 errors，不静默补空（规则引擎会报 data/no-components）。
离线复现路径：`snapshotFromCaptured({netlistText,bomText,ercItems})`（无需客户端）。

### 第 3 步 · 确定性规则检查
```bash
node -e "…runRules(snapshot)…"   # src/rules/index.js
```
输出 Finding[]，按 severity 排序。此层零模型依赖，结果可单测复现。

### 第 4 步 · AI 解读（review，已实现 src/review.js）
- 用 `buildReviewPrompt(report)` 生成提示词，交给当前宿主模型（或用户指定的厂商 API）。
- `parseModelJson` + `validateAiReview` 校验输出；校验失败最多重试 2 次，仍失败则降级为"仅确定性报告"，并如实注明。
- AI 只解读与建议，不裁决；不得虚构报告外缺陷。

### 第 5 步 · 增量改版（revise，已实现 src/revise.js，需用户确认）
1. 把用户变更请求 + AI fixPlan 转成 RevisionPlan（ops + lockedConstraints），schema 见 REVISION_PLAN_SCHEMA_DOC；
2. `validateRevisionPlan(plan, beforeSnapshot)` 确定性校验（目标存在性、锁定约束拦截）；
3. 向用户展示计划，获得明确确认；导出改前备份；
4. `applyRevisionPlan(exe, sessionId, plan, identity, beforeSnapshot)`：Source API 执行（get→剔除保留键→update 整表 / add / remove），逐项检查内层 ok → `waitForPersistReady`；
5. 自动复检采集 → `diffSnapshots` → `verifyDiffAgainstPlan`（核验无多余变更、锁定项保留）；
6. 任何一步失败：停止、报告、不继续后续写操作。
身份三元组 identity={projectId,schematicName,pageName}：按目标位号在各原理图 Source get 探测定位。

### 第 6 步 · 报告与清理
- `buildReport` + `renderMarkdown` 输出 Markdown/JSON 到工程目录（允许根内）。
- `session close --session <id> --destroy`。
- 向用户汇报：版本、发现项统计、结论、产物路径、失败步骤（如有）。

## 一键审查（主入口）

```bash
node scripts/review.mjs --path "<工程.eprj3>" [--out 目录] [--visible]
# 产出 report.md / report.json / ai-prompt.txt / collect-raw.json；有 error 退出码 1
```

## 测试

```bash
npm test            # 全部单测 + T2 离线真实夹具审查（无需客户端）
npm run test:local  # 受限沙箱（单进程）
npm run test:t1     # T1 冒烟（需客户端）
npm run test:t3     # T3 增量改版闭环（需客户端 + 夹具工程）
```