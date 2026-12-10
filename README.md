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
git clone https://github.com/<your-name>/lceda-design-review-agent.git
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

## 测试案例（≥3，可运行）

| 案例 | 内容 | 预期结果 |
| --- | --- | --- |
| T1 冒烟 | 客户端探测 + doctor + 会话开闭 | 检测到 V4.1.70+ 客户端，会话正常创建与销毁 |
| T2 缺陷审查 | 对植入缺陷的夹具工程执行完整审查 | 报告命中全部植入缺陷（缺封装/ERC/DRC 等），无误报关键项 |
| T3 增量改版 | 自然语言变更（如修改阻值/增加去耦电容）→ 复检 | 变更精准落地、锁定约束保留、复检通过、差异报告正确 |

运行方式与预期输出详见 [docs/验收表.md](docs/验收表.md)。

## 仓库结构（规划）

```
├── skill/SKILL.md        # DSH / SKILL.md 兼容宿主的技能入口
├── src/
│   ├── cli.js            # lceda-pro CLI 封装（JSON envelope / ok 校验）
│   ├── detect.js         # 客户端探测
│   ├── collect.js        # 工程数据采集（invoke + Source API）
│   ├── rules/            # 确定性规则检查引擎
│   ├── review.js         # AI 审查层（模型无关提示词与结构化输出）
│   ├── revise.js         # 增量改版（Source API 补丁 + 等待屏障）
│   └── report.js         # Markdown / JSON 报告
├── tests/                # node:test 测试案例与夹具工程
└── docs/                 # 立项书、验收表、开发记录
```

## 开发记录

真实连续的 Commit 记录见 [提交历史](../../commits/main)。立项与里程碑见 [docs/立项书.md](docs/立项书.md)。

## 许可证

MIT（见 [LICENSE](LICENSE)）。

## 参赛信息

- 赛事：嘉立创EDA AI驱动硬件开发工具生态热身赛（2026.12.03 – 2027.02.12）
- 赛道：AI Agent 赛道
- 话题：#嘉立创EDA AI生态热身赛