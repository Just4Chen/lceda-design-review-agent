// 归一化数据模型：collect 层把 CLI/API 输出映射到本 schema，
// 规则引擎与报告层只依赖本 schema，与客户端版本解耦。

/** 严重级别排序权重 */
export const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

/**
 * @typedef {Object} Finding
 * @property {string} id            稳定编号（ruleId + 序号）
 * @property {string} ruleId        规则标识，如 bom/missing-footprint
 * @property {'error'|'warning'|'info'} severity
 * @property {'bom'|'erc'|'drc'|'dfm'|'design'} category
 * @property {string} title         一句话结论
 * @property {string} detail        依据与上下文
 * @property {string[]} evidence    可核验证据（位号/网络/坐标/原始消息）
 * @property {string} [suggestion]  确定性修复建议（AI 层可细化）
 * @property {string} [location]    定位（图页/位号/坐标）
 */

let findingSeq = 0;
/** 构造 Finding（进程内自增序号保证 id 唯一） */
export function finding(ruleId, severity, category, title, detail, evidence = [], suggestion, location) {
  return {
    id: `${ruleId}#${++findingSeq}`,
    ruleId, severity, category, title, detail,
    evidence: evidence.filter(Boolean),
    ...(suggestion ? { suggestion } : {}),
    ...(location ? { location } : {}),
  };
}

/** 重置序号（测试用） */
export function resetFindingSeq() { findingSeq = 0; }

/**
 * @typedef {Object} ProjectSnapshot
 * @property {{uuid?: string, name: string, path?: string}} project
 * @property {{version?: string, edition?: string}} client
 * @property {Array<{name: string, pages: string[]}>} schematics
 * @property {Array<{designator: string, value?: string, footprint?: string,
 *                   manufacturerPart?: string, locked?: boolean,
 *                   attributes?: Record<string,string>}>} components
 * @property {Array<{name: string, kind?: 'power'|'ground'|'signal',
 *                   pins?: Array<{designator: string, pin: string}>}>} nets
 * @property {Array<{severity: string, code?: string, message: string, location?: string}>} erc
 * @property {Array<{severity: string, code?: string, message: string, location?: string}>} drc
 * @property {{layers?: number, widthMm?: number, heightMm?: number, hasOutline?: boolean}} board
 */

/** 空快照（采集失败时的兜底，规则引擎仍可运行并报告数据缺失） */
export function emptySnapshot(name = 'unknown') {
  return {
    project: { name }, client: {}, schematics: [], components: [], nets: [],
    erc: [], drc: [], board: {},
  };
}

/** 电源网络名启发式（可被 nets[].kind 显式标注覆盖） */
const POWER_NET_RE = /^(vcc|vdd|vbat|vsys|vin|vbus|\+?\d+(\.\d+)?v|3v3|5v|12v|1v8|2v5|avdd|dvdd)/i;
const GND_NET_RE = /^(gnd|agnd|dgnd|pgnd|vss|earth)/i;

export function classifyNet(net) {
  if (net.kind) return net.kind;
  if (GND_NET_RE.test(net.name)) return 'ground';
  if (POWER_NET_RE.test(net.name)) return 'power';
  return 'signal';
}

/** 位号前缀 → 元件类别 */
export function componentKind(designator) {
  const m = String(designator ?? '').match(/^([A-Za-z]+)/);
  const p = m ? m[1].toUpperCase() : '';
  if (['R', 'RN', 'RP'].includes(p)) return 'resistor';
  if (['C', 'CN'].includes(p)) return 'capacitor';
  if (['L', 'FB'].includes(p)) return 'inductor';
  if (['U', 'IC'].includes(p)) return 'ic';
  if (['D', 'LED', 'ZD'].includes(p)) return 'diode';
  if (['Q', 'M', 'T'].includes(p)) return 'transistor';
  if (['J', 'P', 'CON', 'USB'].includes(p)) return 'connector';
  if (['Y', 'X', 'OSC'].includes(p)) return 'crystal';
  if (['SW', 'K', 'BTN'].includes(p)) return 'switch';
  return 'other';
}