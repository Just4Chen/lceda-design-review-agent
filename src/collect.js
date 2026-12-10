// 工程数据采集：通过 CLI invoke 调用编辑器 API，映射为归一化 ProjectSnapshot。
// 原则：每步独立容错并记录错误；映射函数为纯函数可单测；原始数据保留供排查。
// API 依据见 docs/api-notes.md（4.1.128 实测勘察）。
import { runCli, assertOk } from './cli.js';
import { emptySnapshot } from './schema.js';

// ---- invoke 代码片段（async 函数体，return/await）----

export const CODE_META = `
const proj = await eda.dmt_Project.getCurrentProjectInfo();
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
return {
  project: { uuid: proj?.uuid, name: proj?.name },
  schematics: (schs ?? []).map(s => ({ name: s.name, pages: (s.page ?? []).map(p => p.name) })),
  version: eda.sys_Environment.getEditorCurrentVersion(),
};`;

export const CODE_ERC = `
// 画布一致性：不可用（原理图未激活）时记录并继续，检查结果可能滞后
let consistent = null;
try { consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 }); } catch (e) { consistent = { ok: false, error: String(e) }; }
const items = await eda.sch_Drc.check(true, false, true);
return { consistent, items };`;

export const CODE_DRC = `
const tree = await eda.pcb_Drc.check(true, false, true);
return { tree };`;

export const CODE_BOM = `
const f = await eda.sch_ManufactureData.getBomFile('review-bom', 'csv');
if (!f) return { csv: null };
const text = await new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('FileReader failed'));
  r.readAsText(f);
});
return { csv: text };`;

export const CODE_NETLIST = `
const text = await eda.sch_Netlist.getNetlist('JLCEDA');
return { text };`;

// ---- 纯映射函数 ----

/** ISCH_DrcError[] → 归一化 erc 条目 */
export function mapErc(items) {
  return (Array.isArray(items) ? items : []).map((it) => {
    if (typeof it === 'string') return { severity: 'error', code: '', message: it };
    const sev = it.type === 'warn' ? 'warning' : 'error'; // fatalError/error → error
    const primCount = Array.isArray(it.primitives) ? it.primitives.length : 0;
    return {
      severity: sev,
      code: it.rule ?? '',
      message: `${it.rule ?? '未知规则'}（涉及 ${primCount} 个图元${it.net ? `，网络 ${it.net}` : ''}）`,
      location: it.net ?? undefined,
    };
  });
}

/** PCB DRC 分组树 → 扁平违规项数组（防御：树/数组/字符串混合） */
export function flattenDrc(tree) {
  const out = [];
  const walk = (node) => {
    if (node == null) return;
    if (typeof node === 'string') { out.push({ explanation: node }); return; }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node === 'object') {
      if (node.ruleName || node.explanation) out.push(node);
      for (const k of Object.keys(node)) {
        if (['ruleName', 'explanation', 'errorType', 'position', 'obj1', 'obj2'].includes(k)) continue;
        const v = node[k];
        if (Array.isArray(v) || (v && typeof v === 'object')) walk(v);
      }
    }
  };
  walk(tree);
  return out;
}

/** IPCB_DrcViolation[] → 归一化 drc 条目 */
export function mapDrc(violations) {
  return (Array.isArray(violations) ? violations : []).map((v) => ({
    severity: /fatal|error/i.test(v.errorType ?? '') ? 'error' : 'warning',
    code: v.ruleName ?? '',
    message: v.explanation ?? v.ruleName ?? 'DRC 违规',
    location: v.position ? `(${v.position.x},${v.position.y})mil` : undefined,
  }));
}

/** 极简分隔文本解析（支持引号包裹、转义双引号、CRLF；delimiter 默认逗号） */
export function parseDelimited(text, delimiter = ',') {
  const rows = [];
  let row = [], field = '', inQ = false;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delimiter) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

/** 逗号 CSV 解析（保留向后兼容） */
export function parseCsv(text) { return parseDelimited(text, ','); }

const HEADER_ALIASES = {
  designator: ['designator', 'ref', 'refdes', 'reference', '位号', '元件位号'],
  value: ['value', '值', '阻值', '容值', '参数'],
  footprint: ['footprint', 'package', '封装', '封装名称'],
  manufacturerPart: ['manufacturer part', 'manufacturerpart', 'mpn', '制造商编号', '供应商编号'],
};

/**
 * BOM → 归一化 components。
 * 真实导出（4.1.128 实测）为 **TSV**，且同值同封装元件位号分组（如 "R1,R3"）。
 * 自动识别分隔符（表头含制表符→TSV，否则逗号），按表头别名映射，展开分组位号。
 */
export function bomToComponents(bomText) {
  const text = String(bomText ?? '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = firstLine.includes('\t') ? '\t' : ',';
  const rows = parseDelimited(text, delimiter);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    idx[key] = header.findIndex((h) => aliases.includes(h));
  }
  if (idx.designator === -1) return [];
  const out = [];
  for (const r of rows.slice(1)) {
    const desField = (r[idx.designator] ?? '').trim();
    if (!desField) continue;
    const value = idx.value >= 0 ? (r[idx.value] ?? '').trim() : undefined;
    const footprint = idx.footprint >= 0 ? (r[idx.footprint] ?? '').trim() : undefined;
    const manufacturerPart = idx.manufacturerPart >= 0 ? (r[idx.manufacturerPart] ?? '').trim() : undefined;
    // 展开分组位号（"R1,R3" → R1、R3），保留各自属性
    for (const d of desField.split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean)) {
      out.push({ designator: d, value, footprint, manufacturerPart });
    }
  }
  return out;
}

/**
 * JLCEDA 网表 JSON → {components, nets}。
 * 真实结构（4.1.128 实测，见 tests/fixtures/fixture-netlist.json）：
 *   { version, projectId, components: { "gge<N>": { props, pinInfoMap } }, ... }
 *   - components 是以 Unique ID 为键的对象（非数组）
 *   - props.Designator / props.Value / props.FootprintName / props['Manufacturer Part']
 *   - pinInfoMap: { "<pinNumber>": { name, number, net } }，net 为空表示未连接
 *   - 无顶层 nets，网络由引脚 net 聚合而来
 */
export function netlistToParts(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const compMap = data?.components;
  const entries = Array.isArray(compMap)
    ? compMap.map((c, i) => [String(i), c])
    : Object.entries(compMap ?? {});
  const components = [];
  const netMap = new Map();
  for (const [, c] of entries) {
    const props = c?.props ?? {};
    const designator = String(props.Designator ?? props.designator ?? '');
    components.push({
      designator,
      value: props.Value ?? props.value,
      footprint: props.FootprintName ?? props.footprint,
      manufacturerPart: props['Manufacturer Part'] ?? props.manufacturerPart,
    });
    const pinInfoMap = c?.pinInfoMap ?? {};
    for (const p of Object.values(pinInfoMap)) {
      const net = p?.net;
      if (!net) continue; // 未连接引脚不计入网络
      if (!netMap.has(net)) netMap.set(net, { name: String(net), pins: [] });
      netMap.get(net).pins.push({ designator, pin: String(p.number ?? p.name ?? '') });
    }
  }
  return { components, nets: [...netMap.values()] };
}

// ---- 编排 ----

/**
 * 采集完整快照。每步失败记录到 errors，不中断其余步骤。
 * @param {string} exe CLI 绝对路径
 * @param {string} sessionId 已打开工程的会话
 * @param {{run?: Function, timeoutMs?: number}} [opts] run 可注入（测试）
 * @returns {Promise<{snapshot: object, errors: string[], raw: object}>}
 */
export async function collectSnapshot(exe, sessionId, opts = {}) {
  const { run = runCli, timeoutMs = 120_000 } = opts;
  const errors = [];
  const raw = {};
  const snap = emptySnapshot('unknown');
  const invoke = async (name, code) => {
    try {
      const env = await run(exe, ['invoke', '--session', sessionId, '--code', code, '--timeout', String(timeoutMs)], { timeoutMs: timeoutMs + 30_000 });
      const value = assertOk(env, `invoke:${name}`);
      raw[name] = value;
      return value;
    } catch (e) {
      errors.push(`${name}: ${e.code ?? ''} ${e.message}`);
      return null;
    }
  };

  const meta = await invoke('meta', CODE_META);
  if (meta) {
    snap.project = { ...snap.project, ...meta.project };
    snap.schematics = meta.schematics ?? [];
    snap.client = { version: meta.version };
  }

  const nl = await invoke('netlist', CODE_NETLIST);
  if (nl?.text) {
    try {
      const parts = netlistToParts(nl.text);
      snap.components = parts.components;
      snap.nets = parts.nets;
    } catch (e) { errors.push(`netlist-parse: ${e.message}`); }
  }

  const bom = await invoke('bom', CODE_BOM);
  if (bom?.csv) {
    const bomComps = bomToComponents(bom.csv);
    // BOM 补充网表缺失的属性（封装/值/制造商编号），以网表连接关系为主
    const byDes = new Map(snap.components.map((c) => [c.designator, c]));
    for (const bc of bomComps) {
      const c = byDes.get(bc.designator);
      if (c) {
        c.value = c.value ?? bc.value;
        c.footprint = c.footprint ?? bc.footprint;
        c.manufacturerPart = bc.manufacturerPart;
      } else {
        snap.components.push(bc);
      }
    }
  }

  const erc = await invoke('erc', CODE_ERC);
  if (erc) {
    if (erc.consistent && erc.consistent.ok === false) errors.push('erc: 画布一致性屏障不可用（原理图未激活？），结果可能滞后');
    snap.erc = mapErc(erc.items);
  }

  const drc = await invoke('drc', CODE_DRC);
  if (drc) snap.drc = mapDrc(flattenDrc(drc.tree));

  return { snapshot: snap, errors, raw };
}

/**
 * 从已采集的原始样本离线组装快照（无需客户端），复用与在线采集相同的映射。
 * 用途：可复现测试（T2）、对导出样本做审查、评委离线复现。
 * @param {{netlistText?: string, bomText?: string, ercItems?: any[], drcTree?: any,
 *          project?: object, client?: object, schematics?: any[]}} captured
 * @returns {{snapshot: object, errors: string[]}}
 */
export function snapshotFromCaptured(captured = {}) {
  const errors = [];
  const snap = emptySnapshot(captured.project?.name ?? 'captured');
  snap.project = { ...snap.project, ...(captured.project ?? {}) };
  snap.client = captured.client ?? {};
  snap.schematics = captured.schematics ?? [];

  if (captured.netlistText) {
    try {
      const parts = netlistToParts(captured.netlistText);
      snap.components = parts.components;
      snap.nets = parts.nets;
    } catch (e) { errors.push(`netlist-parse: ${e.message}`); }
  }
  if (captured.bomText) {
    const bomComps = bomToComponents(captured.bomText);
    const byDes = new Map(snap.components.map((c) => [c.designator, c]));
    for (const bc of bomComps) {
      const c = byDes.get(bc.designator);
      if (c) {
        // 网表值优先；网表为空字符串（缺值缺陷）时不被 BOM 覆盖
        c.value = (c.value === undefined || c.value === null) ? bc.value : c.value;
        c.footprint = c.footprint ?? bc.footprint;
        c.manufacturerPart = c.manufacturerPart ?? bc.manufacturerPart;
      } else {
        snap.components.push(bc);
      }
    }
  }
  if (captured.ercItems) snap.erc = mapErc(captured.ercItems);
  if (captured.drcTree) snap.drc = mapDrc(flattenDrc(captured.drcTree));
  return { snapshot: snap, errors };
}