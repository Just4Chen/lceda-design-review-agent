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

## 待勘察（下一步）
- JLCEDA 网表 JSON 的实际字段（需真实工程样本）
- BOM CSV 默认列头（需真实导出样本）
- 板级参数（层数/尺寸/板框）API：搜 `board`/`getBoardInfo`/PCB_Document
- Source 元件读取：`sch_SourcePrimitiveComponent.get` 选项类型