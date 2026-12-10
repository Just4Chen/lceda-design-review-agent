# API 勘察笔记（本机实测版本：JLCEDA Pro 4.1.128.eafc08c8）

> 来源：`lceda-pro doc api` 渐进查询（2026-12-10）。一切以本机 `--help`/`doc` 输出为准；
> 本文件只是工作笔记，升级客户端后须重新核对。

## 会话与环境
- `doctor` → `{endpoint, connected, bridgeVersion, versionMatch, resultChannel}`
- `mode query` → 本机为 `HALF_OFFLINE`
- `session close --destroy` 后条目保留但 `status:"closed"`；`session abort` 才从列表移除（4.1.128 实测）
- Windows：调用前清除 `ELECTRON_RUN_AS_NODE`；PowerShell 需 `| Out-String` 捕获 stdout

## 数据采集相关 API

### 工程/图页
- `eda.dmt_Project.getCurrentProjectInfo()` → 含 uuid
- `eda.dmt_Schematic.getAllSchematicsInfo()` → [{name, page:[{name,uuid}]}]
- `eda.sys_Environment.getEditorCurrentVersion()`

### 网表
- `eda.sch_Netlist.getNetlist(type)`（deprecated，建议 `sch_ManufactureData.getNetlistFile`）
  - `type` 必须是枚举值字符串：'Allegro'|'PADS'|'Protel2'|'JLCEDA'|'EasyEDA'|'DISA'|'DSNET'
  - **JLCEDA**：返回 JSON 文本，连接关系在 `components[].pins`，无顶层 nets
  - **Protel2**：按网络分组的文本网表；两者字段集合不同，不可混用解析
  - 非法 type 抛 SYS_ApiError(INVALID_PARAM)；取不到返回空字符串

### BOM
- `eda.sch_ManufactureData.getBomFile(fileName?, 'xlsx'|'csv', template?, filterOptions?, ...)` → File|undefined（beta）
  - filterOptions 示例：`[{property:'Add into BOM', includeValue:'yes'}]`
  - File → 文本：FileReader.readAsDataURL 或 file.text()（运行时验证）

### 原理图检查（ERC 性质）
- `eda.sch_Drc.check(strict=true, userInterface=false, includeVerboseError=true)` → ISCH_DrcError[]
  - **依赖画布**：Source 写后先 `sch_Document.waitForAllDocsConsistent()`；作用于当前激活原理图
  - 布尔模式 strict=true 时 warning 也算不通过 → 审查用详细模式自行分级
  - ISCH_DrcError: `{type:'fatalError'|'error'|'warn', rule:string, primitives:[...], net?:string}`
  - 常见 rule：CHECKFLOATPIN（悬空引脚）、IRRREFDES/AUTOREFDES/REPEATREFDES（位号问题）、
    ATTRMATCHCODE（器件标准化 warn）、IN-IN/OUT-OUT（引脚方向冲突）

### PCB DRC
- `eda.pcb_Drc.check(true, false, true)` → **分组树**（顶层长度=类别数，非错误总数）；元素含 IPCB_DrcViolation
- `eda.pcb_Drc.getDrcResult()` → 最近一次结果（不重跑；state='notChecked' 表示未检查过；v4.1.93+）
- IPCB_DrcViolation: `{ruleName, errorType, layerIds[], position{x,y}(mil), obj1, obj1Type, obj2?, obj2Type?, explanation, minDistance?(10mil), clearance?(10mil), globalIndex}`

### 等待屏障
- 落盘：`sch_SourceDocument.waitForPersistReady({projectId})`（文件夹工程；云工程 notApplicable=成功）
- 画布/网表/DRC：`sch_Document.waitForAllDocsConsistent({timeoutMs})`（仅原理图编辑器激活时可用）
- 工程树：`dmt_Project.waitForReady(uuid?)`；文档加载：`dmt_EditorControl.waitForDocumentReady(tabId)`

## 关键时序发现（4.1.128 实测，采集模块据此设计）

1. **工程就绪轮询**：`open --path` 打开工程后异步加载，`getCurrentProjectInfo()` 初期返回空对象、
   `getAllSchematicsInfo()` 返回空数组。须轮询 `getCurrentProjectInfo` 直到拿到 uuid，再 `waitForReady`，
   再读图页（最多 ~15s）。单次 `waitForReady` 在 fresh open 后会返回 false。
2. **多原理图迭代**：网表/ERC 是**当前激活原理图作用域**。多原理图工程须逐个 `openDocument` 激活后采集再合并
   （元件按位号去重、网络按名合并引脚）。只读 schs[0] 会漏掉其它图的元件。
3. **画布读模型渲染等待**：`openDocument` + `waitForDocumentReady` 后，画布读模型仍**异步构建**。
   `waitForAllDocsConsistent` 立即返回（不等渲染），此时 `getNetlist`/`getAllPrimitiveId`/`sch_Drc.check` 读到空。
   须显式延时 ~3s（`sys_Timer.setTimeoutTimer`）待读模型构建，网表为空时再重试一次。
   —— 这是 fresh 会话从磁盘加载工程时网表为空的根因；Source 写入会增量触发读模型，故编辑会话内即时可读。
4. **Source vs 画布**：`sch_SourcePrimitiveComponent.get`（按 designator/primitiveId）在 fresh headless 会话即可读
   （源模型已加载），但返回的 pins 只含几何（pinNumber/pinName/x/y）**不含 net**；网络连接须靠画布网表。
   `SCH_SourceNetlist.getNetlistInRegion` 标注 alpha 且运行时"尚未实现"，不可用。
5. **会话稳定性**：headless 会话偶发 SESSION_NOT_FOUND（尤其长 invoke 前）；最小 open→invoke→close 稳定。
   采集编排每步独立容错，失败记录不中断。

## 已勘察 API（实测可用）

- 工程：`dmt_Project.createProject/openProject/getCurrentProjectInfo/getProjectInfo/waitForReady`
- 图页：`dmt_Schematic.createSchematic/getAllSchematicsInfo/getAllSchematicPagesInfo/getSchematicInfo`
- 激活：`dmt_EditorControl.openDocument(uuid)/waitForDocumentReady(tabId)`
- 器件搜索：`lib_Device.search(key,...)`（本地模糊）、`getByLcscIds('C25804')`（精确，单个C编号）、`searchByProperties`
  —— `batchSearchDevices` 在半离线匿名会话返回异常形状，改用 search/getByLcscIds
- 放置：`sch_SourcePrimitiveComponent.add({libraryUuid,name,x,y,designator})` → {primitiveId,designator}
- 网络符号：`sch_SourcePrimitiveComponent.addNetFlag({type:'Power'|'Ground',net,x,y})`（枚举值是 Power/Ground 非 POWER）
- 布线：`sch_SourcePrimitiveWire.add({line:[[x,y],...],net?})`（逐段原样写入，连通由调用方保证，T型junction不自动合并）
- 改值：`sch_SourcePrimitiveComponent.get` → 剔除保留键 → `update({properties})` 整表提交；位号用 update.designator
  —— 位号唯一性强制：update 重复位号返回 DUPLICATE_DESIGNATOR（无法经稳定API植入重复位号）
- 删除：`sch_SourcePrimitiveComponent.remove({primitiveId,withWires?})`
- 引脚几何：`sch_SourcePin.getGeometry({primitiveId})` → [{pinNumber,pinName,x,y,side,length,bodyBBox}]
- 网表：`sch_Netlist.getNetlist('JLCEDA')` → JSON文本（components对象键+pinInfoMap）；'Protel2' → 文本网表
- BOM：`sch_ManufactureData.getBomFile(name,'csv')` → File（**TSV**，位号分组）
- ERC：`sch_Drc.check(true,false,true)` → ISCH_DrcError[]（type/rule/primitives/net）
- DRC：`pcb_Drc.check(true,false,true)` → 分组树；`getDrcResult()` 读最近结果
- 落盘：`sch_SourceDocument.waitForPersistReady({projectId})`

## 待勘察 / 已知限制
- **板级物理参数（B4 在线DFM）**：`DMT_Board.getBoardInfo`→IDMT_BoardItem 与 `DMT_Pcb.getPcbInfo`→IDMT_PcbItem
  仅含结构链接（name/uuid/schematic/pcb/parentBoardName），**不含层数/尺寸/板框**。
  物理参数须 PCB 画布 API（PCB_Document，需激活PCB+真实布局），PCB Source 属 alpha。
  故 snap.board 在线暂不填充，DFM 板级规则（ruleBoard）由单测覆盖；列为现有限制，不依赖 alpha API。
- 增量改版（T3）已实现并实测：update 整表提交保持器件身份，改前快照+改后复检+差异核验闭环。
- 多模型验证：目前 1 家（Qwen qwen4-max）；接入模型无关，补其他厂商需 API key/宿主。