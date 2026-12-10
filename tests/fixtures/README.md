# 测试夹具：板鉴缺陷工程（真实采集）

本目录样本由 `scripts/make-fixture.mjs` 在 **JLCEDA Pro 4.1.128.eafc08c8** 上真实创建并采集，
非手工伪造。采集日期 2026-12-10。

## 夹具工程

- 工程名：`板鉴夹具_1796881064380`（.eprj3 文件夹工程）
- 原理图：Schematic1 / P1
- 元件：U1=NE555(SOP-8)、R1=10kΩ(0603)、C1=100nF(0603)、R2=10kΩ(0603)、R3=10kΩ(0603)

## 植入缺陷（预期被审查命中）

| 缺陷 | 植入方式 | 预期发现项 |
| --- | --- | --- |
| R2 缺值 | Source `update` 将 Value 置空 | `bom/missing-value`（error） |
| R2/R3 悬空 | 不布线 | ERC `CHECKFLOATPIN` |
| 3V3 无去耦 | U1.4(RESET) 接 3V3 旗标，无电容 | `design/missing-decoupling`（warning） |
| 器件标准化 | NE555 属性与供应商编号 | ERC `ATTRMATCHCODE`（warn） |

## 真实连通性问题（工具额外捕获，非植入）

C1.1 经长导线汇入 VCC 干线时形成 **T 型 junction**，Source 层未自动合并网络，
导致 C1 实际落在自动网络 `$1N3` 而非 VCC。审查据此报告 **VCC 也无去耦电容**——
这是工具对真实布线连通性缺陷的正确捕获，演示时可作为亮点说明。

## 布局噪声（已知）

元件放置坐标超出默认图页边界，产生 14 条 `OBJECTOUTSIDESHEET` warn 与 2 条
`SHOWDANDLING` warn。这些是夹具布局产物，审查忠实透传，不影响植入缺陷的判定。

## 样本文件

| 文件 | 内容 | 来源 API |
| --- | --- | --- |
| `fixture-netlist.json` | JLCEDA 网表（对象键 components + pinInfoMap） | `sch_Netlist.getNetlist('JLCEDA')` |
| `fixture-bom.tsv` | BOM（**TSV**，位号分组 R1,R3） | `sch_ManufactureData.getBomFile('csv')` |
| `fixture-erc.json` | 原理图检查 18 项 | `sch_Drc.check(true,false,true)` |
| `fixture-protel.txt` | Protel2 文本网表（对照） | `sch_Netlist.getNetlist('Protel2')` |

## 复现

```bash
# 离线复现（无需客户端，T2 默认路径）
npm run test:t2

# 重新生成夹具（需 V4.1.70+ 客户端，半离线/离线）
node scripts/make-fixture.mjs a   # 建工程+搜器件
node scripts/make-fixture.mjs b   # 放置元件
node scripts/make-fixture.mjs fix # 精确编号重选 R/C
node scripts/make-fixture.mjs c   # 布线+植入缺陷
node scripts/make-fixture.mjs dump# 采集样本
```