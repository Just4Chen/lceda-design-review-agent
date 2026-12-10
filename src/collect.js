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

/** 极简 CSV 解析（支持引号包裹、转义双引号、CRLF） */
export function parseCsv(text) {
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
    else if (c === ',') { row.push(field); field = ''; }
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

const HEADER_ALIASES = {
  designator: ['designator', 'ref', 'refdes', 'reference', '位号', '元件位号'],
  value: ['value', '值', '阻值', '容值', '参数'],
  footprint: ['footprint', 'package', '封装', '封装名称'],
  manufacturerPart: ['manufacturer part', 'manufacturerpart', 'mpn', '制造商编号', '供应商编号'],
};

/** BOM CSV → 归一化 components（按表头别名映射，未知列忽略） */
export function bomToComponents(csv) {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    idx[key] = header.findIndex((h) => aliases.includes(h));
  }
  if (idx.designator === -1) return [];
  return rows.slice(1).map((r) => ({
    designator: (r[idx.designator] ?? '').trim(),
    value: idx.value >= 0 ? (r[idx.value] ?? '').trim() : undefined,
    footprint: idx.footprint >= 0 ? (r[idx.footprint] ?? '').trim() : undefined,
    manufacturerPart: idx.manufacturerPart >= 0 ? (r[idx.manufacturerPart] ?? '').trim() : undefined,
  })).filter((c) => c.designator);
}

/**
 * JLCEDA 网表 JSON → {components, nets}。
 * 格式：components[].pins 携带连接关系（无顶层 nets）。字段名做防御性别名兼容，
 * 实际字段以真实工程样本核对后收紧（见 docs/api-notes.md 待勘察项）。
 */
export function netlistToParts(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const comps = Array.isArray(data?.components) ? data.components : [];
  const components = [];
  const netMap = new Map();
  const pick = (obj, keys) => {
    for (const k of keys) if (obj?.[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    return undefined;
  };
  for (const c of comps) {
    const designator = String(pick(c, ['designator', 'ref', 'refDes', 'refdes', 'name']) ?? '');
    components.push({
      designator,
      value: pick(c, ['value', 'Value']),
      footprint: pick(c, ['footprint', 'package', 'Footprint']),
    });
    for (const p of Array.isArray(c.pins) ? c.pins : []) {
      const net = pick(p, ['net', 'netName', 'netname', 'name']);
      const pin = pick(p, ['pin', 'number', 'pinNumber', 'id']);
      if (!net) continue;
      if (!netMap.has(net)) netMap.set(net, { name: String(net), pins: [] });
      netMap.get(net).pins.push({ designator, pin: String(pin ?? '') });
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