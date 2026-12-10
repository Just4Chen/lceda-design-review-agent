// 工程数据采集：通过 CLI invoke 调用编辑器 API，映射为归一化 ProjectSnapshot。
// 原则：每步独立容错并记录错误；映射函数为纯函数可单测；原始数据保留供排查。
// API 依据见 docs/api-notes.md（4.1.128 实测勘察）。
import { runCli, assertOk } from './cli.js';
import { emptySnapshot } from './schema.js';

// ---- invoke 代码片段（async 函数体，return/await）----

export const CODE_META = `
// --path 打开工程后工程异步加载，getCurrentProjectInfo 初期可能返回空。
// 轮询等待工程成为当前工程且图页可读（最多 ~15s），避免拿到空快照。
let proj = null, schs = [];
for (let i = 0; i < 30; i++) {
  proj = await eda.dmt_Project.getCurrentProjectInfo();
  if (proj?.uuid) {
    await eda.dmt_Project.waitForReady(proj.uuid, 60000);
    schs = await eda.dmt_Schematic.getAllSchematicsInfo();
    if (schs?.length) break;
  }
  await new Promise(r => eda.sys_Timer.setTimeoutTimer('meta-wait-' + i + '-' + Math.random(), 500, r));
}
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

// 激活原理图画布：--path 打开工程不激活任何文档，ERC/网表等画布 API 须先 openDocument
export const CODE_ACTIVATE_SCH = `
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
if (!schs?.length) return { activated: false, reason: 'no-schematic' };
const page = schs[0].page[0];
const tabId = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tabId) return { activated: false, reason: 'openDocument-failed' };
const ready = await eda.dmt_EditorControl.waitForDocumentReady(tabId);
return { activated: !!ready, schName: schs[0].name, pageName: page.name, tabId };`;

// 遍历所有原理图：逐个激活画布 → 采集网表 + ERC（网表/ERC 为当前激活原理图作用域）。
// 多原理图工程（多板/多页）必须逐图采集再合并，否则只拿到当前激活图的数据。
// 关键：openDocument + waitForDocumentReady 后画布读模型仍异步构建，须显式延时等待，
// 否则 getNetlist/ERC 读到空读模型（4.1.128 实测：waitForAllDocsConsistent 立即返回不等渲染）。
export const CODE_COLLECT_ALL_SCHEMATICS = `
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
const results = [];
for (const sch of (schs ?? [])) {
  const page = sch.page?.[0];
  if (!page) { results.push({ schName: sch.name, skipped: 'no-page' }); continue; }
  const tabId = await eda.dmt_EditorControl.openDocument(page.uuid);
  if (!tabId) { results.push({ schName: sch.name, skipped: 'openDocument-failed' }); continue; }
  await eda.dmt_EditorControl.waitForDocumentReady(tabId);
  // 等待画布读模型构建（网表/ERC 依赖渲染后的读模型）
  await new Promise(r => eda.sys_Timer.setTimeoutTimer('render-' + sch.name + '-' + Math.random(), 3000, r));
  let consistent = null;
  try { consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 }); } catch (e) { consistent = { ok: false }; }
  let netlistText = await eda.sch_Netlist.getNetlist('JLCEDA');
  // 读模型可能仍在构建：网表为空时重试一次
  try {
    if (!netlistText || Object.keys(JSON.parse(netlistText).components ?? {}).length === 0) {
      await new Promise(r => eda.sys_Timer.setTimeoutTimer('retry-' + sch.name + '-' + Math.random(), 3000, r));
      netlistText = await eda.sch_Netlist.getNetlist('JLCEDA');
    }
  } catch (e) { /* 解析失败保留原文 */ }
  let erc = [];
  try { erc = await eda.sch_Drc.check(true, false, true); } catch (e) { erc = []; }
  results.push({ schName: sch.name, pageName: page.name, consistent, netlistText, erc });
}
return { results };`;

// 激活 PCB 画布（尽力而为：空板/无 PCB 时 DRC 不可用，记录后跳过）
export const CODE_ACTIVATE_PCB = `
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
if (!pcbs?.length) return { activated: false, reason: 'no-pcb' };
const tabId = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
if (!tabId) return { activated: false, reason: 'openDocument-failed' };
const ready = await eda.dmt_EditorControl.waitForDocumentReady(tabId);
return { activated: !!ready, pcbName: pcbs[0].name, tabId };`;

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

/**
 * 合并多原理图的网表部件：元件按位号去重，网络按名合并引脚。
 * @param {Array<{components: any[], nets: any[]}>} partsList
 */
export function mergeNetlistParts(partsList) {
  const compByDes = new Map();
  const netMap = new Map();
  for (const parts of partsList) {
    for (const c of parts.components ?? []) {
      if (!c.designator) continue;
      if (!compByDes.has(c.designator)) compByDes.set(c.designator, c);
    }
    for (const n of parts.nets ?? []) {
      if (!netMap.has(n.name)) netMap.set(n.name, { name: n.name, pins: [] });
      const target = netMap.get(n.name);
      for (const p of n.pins ?? []) {
        if (!target.pins.some((x) => x.designator === p.designator && x.pin === p.pin)) target.pins.push(p);
      }
    }
  }
  return { components: [...compByDes.values()], nets: [...netMap.values()] };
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

  // 遍历所有原理图采集网表 + ERC（网表/ERC 为当前激活原理图作用域，多原理图须逐图采集合并）
  const allSch = await invoke('schematics', CODE_COLLECT_ALL_SCHEMATICS);
  if (allSch?.results) {
    const partsList = [];
    const ercItems = [];
    for (const r of allSch.results) {
      if (r.skipped) { errors.push(`schematic ${r.schName}: 跳过（${r.skipped}）`); continue; }
      if (r.consistent && r.consistent.ok === false) errors.push(`schematic ${r.schName}: 画布一致性屏障不可用，结果可能滞后`);
      if (r.netlistText) {
        try { partsList.push(netlistToParts(r.netlistText)); }
        catch (e) { errors.push(`netlist-parse ${r.schName}: ${e.message}`); }
      }
      if (Array.isArray(r.erc)) ercItems.push(...r.erc);
    }
    const merged = mergeNetlistParts(partsList);
    snap.components = merged.components;
    snap.nets = merged.nets;
    snap.erc = mapErc(ercItems);
  }

  const bom = await invoke('bom', CODE_BOM);
  if (bom?.csv) {
    const bomComps = bomToComponents(bom.csv);
    // BOM 补充网表缺失的属性（封装/值/制造商编号），以网表连接关系为主
    const byDes = new Map(snap.components.map((c) => [c.designator, c]));
    for (const bc of bomComps) {
      const c = byDes.get(bc.designator);
      if (c) {
        c.value = (c.value === undefined || c.value === null) ? bc.value : c.value;
        c.footprint = c.footprint ?? bc.footprint;
        c.manufacturerPart = c.manufacturerPart ?? bc.manufacturerPart;
      } else {
        snap.components.push(bc);
      }
    }
  }

  // DRC 依赖 PCB 画布：尽力激活，空板/无 PCB 时跳过
  const actPcb = await invoke('activate_pcb', CODE_ACTIVATE_PCB);
  if (actPcb && actPcb.activated) {
    const drc = await invoke('drc', CODE_DRC);
    if (drc) snap.drc = mapDrc(flattenDrc(drc.tree));
  } else {
    errors.push(`drc: PCB 画布未激活（${actPcb?.reason ?? 'unknown'}），跳过 DRC`);
  }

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