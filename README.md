# 板鉴 · lceda-design-review-agent

> 嘉立创EDA 设计审查与增量改版 Agent —— 基于 DSH + 嘉立创EDA CLI 的 AI 硬件设计质量助手

#嘉立创EDA AI生态热身赛

## 项目简介

**板鉴**（lceda-design-review-agent）是一个运行在 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai) 等 SKILL.md 兼容 Agent 宿主上的 **AI Agent Skill + Workflow**，通过嘉立创EDA专业版内置 CLI（`lceda-pro`，V4.1.70+）驱动编辑器，对 `.eprj3` 工程执行：

1. **工程数据采集**：原理图 / PCB / BOM / 网表 / ERC / DRC / 板级参数；
2. **确定性规则检查**：BOM 完整性、去耦电容配置、电源网络、ERC/DRC 汇总、DFM 启发式检查；
3. **AI 审查解读**：大模型对检查结果做优先级排序、根因分析与修复建议（结构化输出）；
4. **增量改版**：自然语言变更请求 → Source API 精准补丁 → 落盘/画布屏障等待 → 复检 → 差异报告；
5. **报告输出**：Markdown + JSON 审查报告与目标验收表。

参赛赛道：**AI Agent 赛道**（Agent Skill / Workflow）。

## 目标用户与使用场景

- **目标用户**：使用嘉立创EDA专业版的硬件工程师、开源硬件作者、高校电赛学生。
- **解决的问题**：
  - 出图前人工检查 BOM/ERC/DRC/DFM 繁琐且易漏项；
  - AI 直接生成电路后缺少可验证的质量闭环；
  - 需求变更后的增量改版容易破坏已锁定约束，缺少"改前检查 → 精准修改 → 改后复检"的闭环工具。

## 环境要求

| 项目 | 要求 |
| --- | --- |
| 嘉立创EDA专业版桌面客户端 | V4.1.70+（推荐 V4.1.118+，本项目在 V4.1.128 上验证） |
| Agent 宿主 | DSH（已验证）；其他 SKILL.md 兼容宿主适配中 |
| Node.js | ≥ 20（运行检查引擎与测试） |
| 操作系统 | Windows（已验证）；macOS / Linux 适配中 |

## 安装与运行

```bash
git clone https://github.com/Just4Chen/lceda-design-review-agent.git
cd lceda-design-review-agent
npm test          # 全部单元测试 + T2 离线真实夹具审查（无需客户端）
npm run test:t1   # T1 冒烟（需本机 V4.1.70+ 客户端）
```

### 在线审查一个工程（主入口）

```bash
node scripts/review.mjs --path "C:/Users/<you>/Documents/LCEDA-Pro/projects/<工程>/<工程>.eprj3"
# 可选：--out <报告目录>  --visible（可见窗口）  
# 产出：report.md / report.json / ai-prompt.txt / collect-raw.json
# 退出码：有 error → 1（便于 CI 门禁），否则 0
```

AI 解读层：把产出的 `ai-prompt.txt` 交给宿主模型（DSH 等），输出经 `src/review.js` 的
`parseModelJson` + `validateAiReview` 校验后并入报告。详见 [skill/SKILL.md](skill/SKILL.md)。

## 测试案例（≥3，可运行，均已实测通过）

| 案例 | 命令 | 内容 | 预期结果 | 依赖 |
| --- | --- | --- | --- | --- |
| T1 冒烟 | `npm run test:t1` | 客户端探测 + doctor + 会话开闭 | 3/3：检测到 V4.1.70+，会话创建/销毁正常 | 需客户端 |
| T2 缺陷审查 | `npm run test:t2` | 真实夹具完整审查流水线 | 5/5：命中 R2 缺值/3V3去耦/18ERC，关键项无误报 | 离线（真实样本） |
| T3 增量改版 | `npm run test:t3` | 修复 R2 缺值→复检消失→还原 | 6/6：差异仅1项、锁定U1保留、复检缺陷消失 | 需客户端+夹具 |

```bash
npm test          # 默认：56 单测 + T2 离线审查（无需客户端，评委可直接复现）
npm run test:live # T1 + T3 在线测试（需 V4.1.70+ 客户端）
```

运行方式与预期输出详见 [docs/验收表.md](docs/验收表.md)；夹具生成见 [tests/fixtures/README.md](tests/fixtures/README.md)。

## 仓库结构

```
├── skill/SKILL.md        # DSH / SKILL.md 兼容宿主的技能入口
├── src/
│   ├── cli.js            # lceda-pro CLI 封装（JSON envelope / ok 校验 / 环境污染清理）
│   ├── detect.js         # 客户端探测 + 版本门槛
│   ├── schema.js         # 归一化数据模型（ProjectSnapshot / Finding）
│   ├── collect.js        # 工程数据采集（多原理图迭代 + 渲染等待 + 离线组装）
│   ├── rules/index.js    # 确定性规则引擎（BOM/去耦/ERC/DRC/DFM）
│   ├── review.js         # AI 审查层（模型无关提示词 + JSON提取 + schema校验）
│   ├── revise.js         # 增量改版（计划校验/锁定约束/Source执行/差异核验）
│   └── report.js         # Markdown / JSON 报告
├── scripts/
│   ├── review.mjs        # 一键在线审查主入口
│   ├── make-fixture.mjs  # 真实夹具工程生成（a/b/fix/c/dump）
│   └── test-all.mjs      # 单进程测试运行器（受限沙箱用）
├── tests/                # T1/T2/T3 + 单测；fixtures/ 真实采集样本
├── third_party/          # 官方探测脚本（Apache-2.0 署名）
└── docs/                 # 立项书/验收表/API笔记/模型验证记录/演示脚本/提交清单
```

## 开发记录

真实连续的 Commit 记录见 [提交历史](https://github.com/Just4Chen/lceda-design-review-agent/commits/main)。立项与里程碑见 [docs/立项书.md](docs/立项书.md)。

## 许可证

MIT（见 [LICENSE](LICENSE)）。

## 参赛信息

- 赛事：嘉立创EDA AI驱动硬件开发工具生态热身赛（2026.12.03 – 2027.02.12）
- 赛道：AI Agent 赛道
- 仓库：https://github.com/Just4Chen/lceda-design-review-agent
- 话题：#嘉立创EDA AI生态热身赛