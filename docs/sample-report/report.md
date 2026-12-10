# 设计审查报告：/板鉴夹具_1796881064380

- 生成时间：2026-12-10T06:34:03.520Z
- 客户端版本：4.1.128
- **结论：fail**（错误 1 / 警告 20 / 提示 0）

| # | 级别 | 类别 | 规则 | 结论 | 位置 |
| --- | --- | --- | --- | --- | --- |
| 1 | ❌ 错误 | BOM 完整性 | `bom/missing-value` | R2 缺少值（value） | R2 |
| 2 | ⚠️ 警告 | 设计检查 | `design/missing-decoupling` | 电源网络 3V3 上的 IC 无去耦电容 | 3V3 |
| 3 | ⚠️ 警告 | 设计检查 | `design/missing-decoupling` | 电源网络 VCC 上的 IC 无去耦电容 | VCC |
| 4 | ⚠️ 警告 | ERC | `erc/report` | ERC：SHOWDANDLING（涉及 1 个图元） | - |
| 5 | ⚠️ 警告 | ERC | `erc/report` | ERC：SHOWDANDLING（涉及 1 个图元） | - |
| 6 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 7 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 8 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 9 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 10 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 11 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 12 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 13 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 14 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 15 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 16 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 17 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 18 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 19 | ⚠️ 警告 | ERC | `erc/report` | ERC：OBJECTOUTSIDESHEET（涉及 1 个图元） | - |
| 20 | ⚠️ 警告 | ERC | `erc/report` | ERC：ATTRMATCHCODE（涉及 2 个图元） | - |
| 21 | ⚠️ 警告 | ERC | `erc/report` | ERC：CHECKFLOATPIN（涉及 8 个图元） | - |

## 发现项明细

### 1. R2 缺少值（value）
- 级别：❌ 错误　规则：`bom/missing-value`　ID：`bom/missing-value#1`
- 依据：无源器件必须标注值，否则 BOM 无法采购、电路无法复现。
- 证据：`designator=R2`、`kind=resistor`
- 建议：补充器件值（如 10kΩ / 100nF / 10µH）。

### 2. 电源网络 3V3 上的 IC 无去耦电容
- 级别：⚠️ 警告　规则：`design/missing-decoupling`　ID：`design/missing-decoupling#2`
- 依据：该网络连接了 1 个 IC 引脚，但未发现任何电容，可能导致电源噪声/复位异常。
- 证据：`net=3V3`、`U1.4`
- 建议：在每个 IC 电源引脚就近放置 100nF 去耦电容（容值按芯片手册）。

### 3. 电源网络 VCC 上的 IC 无去耦电容
- 级别：⚠️ 警告　规则：`design/missing-decoupling`　ID：`design/missing-decoupling#3`
- 依据：该网络连接了 1 个 IC 引脚，但未发现任何电容，可能导致电源噪声/复位异常。
- 证据：`net=VCC`、`U1.8`
- 建议：在每个 IC 电源引脚就近放置 100nF 去耦电容（容值按芯片手册）。

### 4. ERC：SHOWDANDLING（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#4`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=SHOWDANDLING`、`SHOWDANDLING（涉及 1 个图元）`

### 5. ERC：SHOWDANDLING（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#5`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=SHOWDANDLING`、`SHOWDANDLING（涉及 1 个图元）`

### 6. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#6`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 7. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#7`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 8. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#8`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 9. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#9`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 10. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#10`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 11. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#11`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 12. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#12`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 13. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#13`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 14. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#14`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 15. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#15`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 16. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#16`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 17. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#17`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 18. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#18`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 19. ERC：OBJECTOUTSIDESHEET（涉及 1 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#19`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=OBJECTOUTSIDESHEET`、`OBJECTOUTSIDESHEET（涉及 1 个图元）`

### 20. ERC：ATTRMATCHCODE（涉及 2 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#20`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=ATTRMATCHCODE`、`ATTRMATCHCODE（涉及 2 个图元）`

### 21. ERC：CHECKFLOATPIN（涉及 8 个图元）
- 级别：⚠️ 警告　规则：`erc/report`　ID：`erc/report#21`
- 依据：来自客户端 ERC 检查的原始结果。
- 证据：`code=CHECKFLOATPIN`、`CHECKFLOATPIN（涉及 8 个图元）`

## AI 审查解读
```json
{
  "overallAssessment": "工程判定为 fail：1 个 error（R2 缺阻值）阻断 BOM 采购与出图，必须优先修复；20 个 warning 中，3V3/VCC 两路电源均无去耦电容、8 个悬空引脚、2 处悬挂图元和属性不匹配直接影响电气可靠性与网表正确性，强烈建议修复；另有 14 处图元超出图纸边界，属图面规范问题。建议按 P0→P1→P2 顺序处理后重跑 ERC 复核。",
  "prioritized": [
    {
      "findingId": "bom/missing-value#1",
      "priority": "P0",
      "rootCause": "R2 为电阻（kind=resistor）但 value 属性为空，通常是放置器件后未填写参数或复制器件时清空了值，导致 BOM 无法确定采购规格、电路无法复现。",
      "fixPlan": "在原理图中双击 R2，根据其在电路中的功能确定阻值并填入 Value 属性；同时确认已分配封装（如 R0603）与精度/功率参数，更新 BOM 后重跑检查确认该 error 消除。",
      "risk": "若凭空选值而未核对电路功能，可能导致电流/电平错误；选值须依据 R2 的实际连接与用途计算确认。"
    },
    {
      "findingId": "erc/report#21",
      "priority": "P1",
      "rootCause": "客户端 ERC 报 CHECKFLOATPIN，涉及 8 个图元，存在未连接且未标记的引脚。",
      "fixPlan": "打开 ERC 面板定位悬空引脚，逐一核对器件数据手册：必须连接的引脚补画连线到正确网络；确属 NC 的放置 No-Connect 标记；处理完重跑 ERC。",
      "risk": "若把本应连接的引脚误标为 NC，会掩盖真实断连缺陷；CMOS 输入悬空可能引起振荡与功耗异常。"
    },
    {
      "findingId": "design/missing-decoupling#2",
      "priority": "P1",
      "rootCause": "3V3 网络连接 U1.4 但全网无电容，遗漏去耦电容，易产生电源噪声、欠压复位。",
      "fixPlan": "在 3V3 与 GND 间新增 100nF 陶瓷电容（X7R/X5R，C0603，耐压≥10V），靠近 U1.4 放置；编号填值分配封装，PCB 布局保证回路最短。",
      "risk": "低。新增电容需同步进入 BOM 与 PCB 布局。"
    },
    {
      "findingId": "design/missing-decoupling#3",
      "priority": "P1",
      "rootCause": "VCC 网络连接 U1.8 但全网无电容，另一路电源缺少本地去耦。",
      "fixPlan": "在 VCC 与 GND 间新增 100nF 陶瓷电容（C0603，耐压按 VCC 电压 2 倍以上），靠近 U1.8；若为主电源入口另加 10µF bulk 储能；同步 PCB。",
      "risk": "低。VCC 电压值报告未给出，电容耐压须先确认实际电压等级。"
    },
    {
      "findingId": "erc/report#4",
      "priority": "P1",
      "rootCause": "SHOWDANDLING 悬挂对象：导线端点未接到引脚/网络或悬空标签。",
      "fixPlan": "ERC 面板定位图元，残留导线/标签则删除；应连接的拖动端点落到目标引脚（开启栅格捕捉）；重跑 ERC。",
      "risk": "删除前确认非有效连接，误删造成断网；修改后对比网表。"
    },
    {
      "findingId": "erc/report#5",
      "priority": "P1",
      "rootCause": "第二处 SHOWDANDLING 悬挂图元，另一处端点悬空未形成电气连接。",
      "fixPlan": "ERC 面板定位，判断残留对象（删除）或未完成连接（补齐）；与 #4 一并处理后重跑 ERC。",
      "risk": "误删有效对象造成断网，处理后核对网表。"
    },
    {
      "findingId": "erc/report#20",
      "priority": "P1",
      "rootCause": "ATTRMATCHCODE 器件属性与库编码不匹配，导致 BOM 与实际器件不符。",
      "fixPlan": "定位图元核对 Value/Footprint/制造商料号与库编码；有意修改则更新器件编码或重新关联库；确认 BOM 一致后重跑 ERC。",
      "risk": "重新关联库可能覆盖手工参数，操作前记录当前属性；替换器件须保证引脚定义一致。"
    },
    {
      "findingId": "erc/report#6",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 图元超出图纸边框，图面规范问题。",
      "fixPlan": "定位图元移回边框内整理布线；确需更大画布则增大图幅；重跑 ERC。",
      "risk": "低。移动时保持导线连接不断开。"
    },
    {
      "findingId": "erc/report#7",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#8",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#9",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#10",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#11",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#12",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#13",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#14",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#15",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#16",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#17",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#18",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 另一处图元越界。",
      "fixPlan": "定位移回边框内，整理相邻连线，重跑 ERC。",
      "risk": "低。保持电气连接不变。"
    },
    {
      "findingId": "erc/report#19",
      "priority": "P2",
      "rootCause": "OBJECTOUTSIDESHEET 第 14 处越界，数量多提示整块电路可能画到边框外。",
      "fixPlan": "连同其余 13 处一起排查：同一区块整体平移回图纸内或统一增大图幅（A4→A3）；重跑 ERC 确认清零，打印预览确认无裁切。",
      "risk": "整体移动区块可能拉断跨区块导线，移动后核对网表。"
    }
  ],
  "missingChecks": [
    "R2 及其余无源器件的封装分配与焊盘规格是否与实际采购件一致",
    "VCC 与 3V3 两路电源的电压等级、来源及相互关系（LDO/DCDC、上电时序）",
    "U1 具体型号与数据手册要求：电源引脚定义、去耦推荐值、未用引脚处理",
    "BOM 完整性：制造商料号、精度、功率、耐压等采购参数是否齐全",
    "ERC 引脚类型矩阵（输出对输出、电源对输出冲突）人工复核",
    "原理图到 PCB 网表同步与 PCB DRC（间距/线宽/过孔/丝印）出板前另行检查",
    "夹具类板卡对外接口（连接器针序、电平匹配、防反接/ESD）结合用途确认"
  ]
}
```

---
#嘉立创EDA AI生态热身赛 · 板鉴 lceda-design-review-agent