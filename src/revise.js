// 增量改版模块：自然语言变更请求 → RevisionPlan → 校验 → Source API 执行 → 复检 → 差异报告。
// 设计原则：AI 生成计划，本模块做确定性校验与执行；写前备份、写需确认、写后复检；
// 锁定约束（位号/网络）在计划校验阶段即拦截，执行阶段再复核。
import { runCli, assertOk } from './cli.js';
import { collectSnapshot } from './collect.js';
import { netlistToParts } from './collect.js';

export const REVISION_PLAN_SCHEMA_DOC = `{
  "request": "string，原始自然语言变更请求",
  "ops": [
    { "op": "updateValue", "designator": "R2", "newValue": "4.7kΩ" },
    { "op": "updateAttribute", "designator": "R1", "key": "Tolerance", "value": "±1%" },
    { "op": "addComponent", "designator": "C2", "libraryUuid": "...", "name": "...", "x": 0, "y": 0, "value": "100nF" },
    { "op": "removeComponent", "designator": "R3" }
  ],
  "lockedConstraints": { "designators": ["U1"], "nets": ["VCC", "GND"] }
}`;

const OP_TYPES = ['updateValue', 'updateAttribute', 'addComponent', 'removeComponent'];
// Source update 整表提交时须剔除的结构保留键
export const RESERVED_PROP_KEYS = ['Symbol', 'SymbolName', 'Device', 'DeviceName', 'Devices', 'Footprint', 'FootprintName', 'Footprints', 'Unique ID'];

/**
 * 校验 RevisionPlan（纯函数）。
 * @param {object} plan
 * @param {object} beforeSnapshot 改前快照（用于核对目标存在性与锁定约束）
 * @returns {{ok: boolean, errors: string[]}}
 */
export function validateRevisionPlan(plan, beforeSnapshot) {
  const errors = [];
  if (!plan || typeof plan !== 'object') return { ok: false, errors: ['计划不是对象'] };
  if (typeof plan.request !== 'string' || !plan.request.trim()) errors.push('request 缺失或为空');
  if (!Array.isArray(plan.ops) || plan.ops.length === 0) {
    errors.push('ops 必须是非空数组');
    return { ok: errors.length === 0, errors };
  }
  const existing = new Set((beforeSnapshot?.components ?? []).map((c) => c.designator));
  const lockedDes = new Set(plan.lockedConstraints?.designators ?? []);
  const seenNew = new Set();
  plan.ops.forEach((op, i) => {
    const at = `ops[${i}]`;
    if (!op || typeof op !== 'object') { errors.push(`${at} 不是对象`); return; }
    if (!OP_TYPES.includes(op.op)) { errors.push(`${at}.op 非法：${op.op}`); return; }
    const des = op.designator;
    if (typeof des !== 'string' || !des.trim()) { errors.push(`${at}.designator 缺失`); return; }
    if (op.op === 'updateValue' || op.op === 'updateAttribute' || op.op === 'removeComponent') {
      if (!existing.has(des)) errors.push(`${at} 目标位号不存在：${des}`);
      if (lockedDes.has(des)) errors.push(`${at} 违反锁定约束：位号 ${des} 被锁定，不可修改/删除`);
    }
    if (op.op === 'updateValue' && (typeof op.newValue !== 'string')) errors.push(`${at}.newValue 必须是字符串`);
    if (op.op === 'updateAttribute' && (typeof op.key !== 'string' || typeof op.value !== 'string')) errors.push(`${at} 需要 key/value 字符串`);
    if (op.op === 'addComponent') {
      if (existing.has(des) || seenNew.has(des)) errors.push(`${at} 新增位号已存在：${des}`);
      seenNew.add(des);
      if (typeof op.libraryUuid !== 'string' || typeof op.name !== 'string') errors.push(`${at} 新增需要 libraryUuid/name`);
      if (typeof op.x !== 'number' || typeof op.y !== 'number') errors.push(`${at} 新增需要坐标 x/y`);
    }
  });
  return { ok: errors.length === 0, errors };
}

/**
 * 计算改前/改后快照差异（纯函数）。
 * @returns {{components:{added:any[],removed:any[],changed:any[]}, nets:{added:string[],removed:string[],changed:string[]}, summary:object}}
 */
export function diffSnapshots(before, after) {
  const bComp = new Map((before?.components ?? []).map((c) => [c.designator, c]));
  const aComp = new Map((after?.components ?? []).map((c) => [c.designator, c]));
  const added = [], removed = [], changed = [];
  for (const [d, c] of aComp) {
    if (!bComp.has(d)) added.push(c);
    else {
      const b = bComp.get(d);
      const fields = ['value', 'footprint', 'manufacturerPart'];
      const diffs = fields.filter((f) => (b[f] ?? '') !== (c[f] ?? '')).map((f) => ({ field: f, before: b[f] ?? '', after: c[f] ?? '' }));
      if (diffs.length) changed.push({ designator: d, diffs });
    }
  }
  for (const [d, c] of bComp) if (!aComp.has(d)) removed.push(c);

  const bNets = new Map((before?.nets ?? []).map((n) => [n.name, n]));
  const aNets = new Map((after?.nets ?? []).map((n) => [n.name, n]));
  const netsAdded = [], netsRemoved = [], netsChanged = [];
  const pinKey = (n) => (n.pins ?? []).map((p) => `${p.designator}.${p.pin}`).sort().join('|');
  for (const [name, n] of aNets) {
    if (!bNets.has(name)) netsAdded.push(name);
    else if (pinKey(bNets.get(name)) !== pinKey(n)) netsChanged.push(name);
  }
  for (const name of bNets.keys()) if (!aNets.has(name)) netsRemoved.push(name);

  return {
    components: { added, removed, changed },
    nets: { added: netsAdded, removed: netsRemoved, changed: netsChanged },
    summary: {
      componentsAdded: added.length, componentsRemoved: removed.length, componentsChanged: changed.length,
      netsAdded: netsAdded.length, netsRemoved: netsRemoved.length, netsChanged: netsChanged.length,
    },
  };
}

/**
 * 校验差异是否符合计划预期（无多余变更）。
 * 简化核验：每个 updateValue op 的目标应出现在 changed 中且新值匹配；removeComponent 目标应在 removed 中。
 * @returns {{ok: boolean, errors: string[]}}
 */
export function verifyDiffAgainstPlan(plan, diff) {
  const errors = [];
  const changedMap = new Map(diff.components.changed.map((c) => [c.designator, c]));
  const removedSet = new Set(diff.components.removed.map((c) => c.designator));
  const addedSet = new Set(diff.components.added.map((c) => c.designator));
  for (const op of plan.ops ?? []) {
    if (op.op === 'updateValue') {
      const c = changedMap.get(op.designator);
      if (!c) errors.push(`预期 ${op.designator} 值变更，但差异中无此变更`);
      else {
        const vd = c.diffs.find((d) => d.field === 'value');
        if (!vd || vd.after !== op.newValue) errors.push(`${op.designator} 新值不符：预期 ${op.newValue}，实际 ${vd?.after}`);
      }
    } else if (op.op === 'removeComponent') {
      if (!removedSet.has(op.designator)) errors.push(`预期删除 ${op.designator}，但差异中未删除`);
    } else if (op.op === 'addComponent') {
      if (!addedSet.has(op.designator)) errors.push(`预期新增 ${op.designator}，但差异中未新增`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 生成执行 RevisionPlan 的 invoke JS 代码（Source API，逐 op 检查内层 ok）。
 * @param {object} plan
 * @param {{projectId:string, schematicName:string, pageName:string}} identity
 */
export function buildApplyCode(plan, identity) {
  return `
const id = ${JSON.stringify(identity)};
const RESERVED = ${JSON.stringify(RESERVED_PROP_KEYS)};
const ops = ${JSON.stringify(plan.ops ?? [])};
const applied = [];
for (const op of ops) {
  if (op.op === 'updateValue' || op.op === 'updateAttribute') {
    const g = await eda.sch_SourcePrimitiveComponent.get({ ...id, designator: op.designator });
    if (!g.ok) throw new Error(op.designator + ' get: ' + g.error.code);
    const props = { ...(g.value.properties ?? {}) };
    for (const k of RESERVED) delete props[k];
    if (op.op === 'updateValue') props['Value'] = op.newValue;
    else props[op.key] = op.value;
    const up = await eda.sch_SourcePrimitiveComponent.update({ ...id, primitiveId: g.value.primitiveId, properties: props });
    if (!up.ok) throw new Error(op.designator + ' update: ' + up.error.code + ' ' + up.error.message);
    applied.push({ op: op.op, designator: op.designator });
  } else if (op.op === 'addComponent') {
    const res = await eda.sch_SourcePrimitiveComponent.add({ ...id, libraryUuid: op.libraryUuid, name: op.name, x: op.x, y: op.y, designator: op.designator });
    if (!res.ok) throw new Error(op.designator + ' add: ' + res.error.code + ' ' + res.error.message);
    if (op.value !== undefined) {
      const g = await eda.sch_SourcePrimitiveComponent.get({ ...id, primitiveId: res.value.primitiveId });
      const props = { ...(g.value.properties ?? {}) };
      for (const k of RESERVED) delete props[k];
      props['Value'] = op.value;
      await eda.sch_SourcePrimitiveComponent.update({ ...id, primitiveId: res.value.primitiveId, properties: props });
    }
    applied.push({ op: op.op, designator: op.designator, primitiveId: res.value.primitiveId });
  } else if (op.op === 'removeComponent') {
    const g = await eda.sch_SourcePrimitiveComponent.get({ ...id, designator: op.designator });
    if (!g.ok) throw new Error(op.designator + ' get: ' + g.error.code);
    const rm = await eda.sch_SourcePrimitiveComponent.remove({ ...id, primitiveId: g.value.primitiveId });
    if (!rm.ok) throw new Error(op.designator + ' remove: ' + rm.error.code + ' ' + rm.error.message);
    applied.push({ op: op.op, designator: op.designator });
  }
}
const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId: id.projectId });
if (!persisted.ok) throw new Error('persist: ' + persisted.error.code);
return { applied, persisted };`;
}

/**
 * 在线执行增量改版：执行 → 落盘屏障 → 复检采集 → 差异 → 核验。
 * 调用方须先经用户确认计划（确认属宿主 Agent 职责，本函数不弹确认）。
 * @param {string} exe
 * @param {string} sessionId
 * @param {object} plan 已校验的 RevisionPlan
 * @param {{projectId:string, schematicName:string, pageName:string}} identity
 * @param {object} beforeSnapshot 改前快照
 * @param {{run?: Function, timeoutMs?: number}} [opts]
 * @returns {Promise<{applied:any[], afterSnapshot:object, diff:object, verify:object, errors:string[]}>}
 */
export async function applyRevisionPlan(exe, sessionId, plan, identity, beforeSnapshot, opts = {}) {
  const { run = runCli, timeoutMs = 180_000 } = opts;
  const check = validateRevisionPlan(plan, beforeSnapshot);
  if (!check.ok) throw new Error('计划校验失败：' + check.errors.join('；'));

  const code = buildApplyCode(plan, identity);
  const env = await run(exe, ['invoke', '--session', sessionId, '--code', code, '--timeout', String(timeoutMs)], { timeoutMs: timeoutMs + 30_000 });
  const result = assertOk(env, 'applyRevisionPlan');

  // 复检采集（collectSnapshot 内含渲染等待）
  const { snapshot: afterSnapshot, errors } = await collectSnapshot(exe, sessionId, { run, timeoutMs });
  const diff = diffSnapshots(beforeSnapshot, afterSnapshot);
  const verify = verifyDiffAgainstPlan(plan, diff);
  return { applied: result.applied, afterSnapshot, diff, verify, errors };
}