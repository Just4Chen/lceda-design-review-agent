// 增量改版模块单元测试（纯函数，无需客户端）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRevisionPlan, diffSnapshots, verifyDiffAgainstPlan, buildApplyCode, RESERVED_PROP_KEYS } from '../src/revise.js';

const before = {
  components: [
    { designator: 'U1', value: '', footprint: 'SOP-8' },
    { designator: 'R2', value: '', footprint: 'R0603' },
    { designator: 'R3', value: '10kΩ', footprint: 'R0603' },
  ],
  nets: [
    { name: 'VCC', pins: [{ designator: 'U1', pin: '8' }] },
    { name: 'GND', pins: [{ designator: 'U1', pin: '1' }] },
  ],
};

test('validateRevisionPlan: 合法 updateValue 计划通过', () => {
  const plan = { request: '把 R2 改为 4.7kΩ', ops: [{ op: 'updateValue', designator: 'R2', newValue: '4.7kΩ' }], lockedConstraints: { designators: ['U1'] } };
  const r = validateRevisionPlan(plan, before);
  assert.equal(r.ok, true);
});

test('validateRevisionPlan: 非法 op / 目标不存在 / 空 ops 拒绝', () => {
  assert.equal(validateRevisionPlan({ request: 'x', ops: [{ op: 'hack', designator: 'R2' }] }, before).ok, false);
  assert.equal(validateRevisionPlan({ request: 'x', ops: [{ op: 'updateValue', designator: 'R99', newValue: '1k' }] }, before).ok, false);
  assert.equal(validateRevisionPlan({ request: 'x', ops: [] }, before).ok, false);
  assert.equal(validateRevisionPlan(null, before).ok, false);
});

test('validateRevisionPlan: 锁定约束拦截修改与删除', () => {
  const plan = { request: 'x', ops: [{ op: 'updateValue', designator: 'U1', newValue: 'y' }], lockedConstraints: { designators: ['U1'] } };
  const r = validateRevisionPlan(plan, before);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /锁定/.test(e)));
  const plan2 = { request: 'x', ops: [{ op: 'removeComponent', designator: 'U1' }], lockedConstraints: { designators: ['U1'] } };
  assert.equal(validateRevisionPlan(plan2, before).ok, false);
});

test('validateRevisionPlan: addComponent 位号冲突/缺字段拒绝', () => {
  const dup = { request: 'x', ops: [{ op: 'addComponent', designator: 'R2', libraryUuid: 'l', name: 'n', x: 0, y: 0 }] };
  assert.equal(validateRevisionPlan(dup, before).ok, false);
  const missing = { request: 'x', ops: [{ op: 'addComponent', designator: 'C2', x: 0, y: 0 }] };
  assert.equal(validateRevisionPlan(missing, before).ok, false);
  const good = { request: 'x', ops: [{ op: 'addComponent', designator: 'C2', libraryUuid: 'l', name: 'n', x: 0, y: 0 }] };
  assert.equal(validateRevisionPlan(good, before).ok, true);
});

test('diffSnapshots: 值变更/新增/删除/网络变化', () => {
  const after = {
    components: [
      { designator: 'U1', value: '', footprint: 'SOP-8' },
      { designator: 'R2', value: '4.7kΩ', footprint: 'R0603' }, // changed
      { designator: 'C2', value: '100nF', footprint: 'C0603' },  // added（R3 removed）
    ],
    nets: [
      { name: 'VCC', pins: [{ designator: 'U1', pin: '8' }, { designator: 'C2', pin: '1' }] }, // changed
      { name: 'GND', pins: [{ designator: 'U1', pin: '1' }] },
      { name: '3V3', pins: [{ designator: 'C2', pin: '2' }] }, // added
    ],
  };
  const d = diffSnapshots(before, after);
  assert.equal(d.components.changed.length, 1);
  assert.equal(d.components.changed[0].designator, 'R2');
  assert.deepEqual(d.components.changed[0].diffs[0], { field: 'value', before: '', after: '4.7kΩ' });
  assert.equal(d.components.added[0].designator, 'C2');
  assert.equal(d.components.removed[0].designator, 'R3');
  assert.deepEqual(d.nets.added, ['3V3']);
  assert.deepEqual(d.nets.changed, ['VCC']);
  assert.equal(d.summary.componentsChanged, 1);
});

test('diffSnapshots: 无变更时差异为空', () => {
  const d = diffSnapshots(before, JSON.parse(JSON.stringify(before)));
  assert.equal(d.summary.componentsChanged, 0);
  assert.equal(d.summary.componentsAdded, 0);
  assert.equal(d.nets.changed.length, 0);
});

test('verifyDiffAgainstPlan: 符合预期通过，新值不符/缺变更拒绝', () => {
  const plan = { request: 'x', ops: [{ op: 'updateValue', designator: 'R2', newValue: '4.7kΩ' }] };
  const goodDiff = { components: { added: [], removed: [], changed: [{ designator: 'R2', diffs: [{ field: 'value', before: '', after: '4.7kΩ' }] }] }, nets: { added: [], removed: [], changed: [] } };
  assert.equal(verifyDiffAgainstPlan(plan, goodDiff).ok, true);
  const badDiff = { components: { added: [], removed: [], changed: [{ designator: 'R2', diffs: [{ field: 'value', before: '', after: '10kΩ' }] }] }, nets: { added: [], removed: [], changed: [] } };
  assert.equal(verifyDiffAgainstPlan(plan, badDiff).ok, false);
  const emptyDiff = { components: { added: [], removed: [], changed: [] }, nets: { added: [], removed: [], changed: [] } };
  assert.equal(verifyDiffAgainstPlan(plan, emptyDiff).ok, false);
});

test('buildApplyCode: 含 identity/ops/保留键剔除/落盘屏障', () => {
  const plan = { request: 'x', ops: [{ op: 'updateValue', designator: 'R2', newValue: '4.7kΩ' }] };
  const code = buildApplyCode(plan, { projectId: 'p', schematicName: 'S1', pageName: 'P1' });
  assert.ok(code.includes('"projectId":"p"'));
  assert.ok(code.includes('updateValue'));
  assert.ok(code.includes('waitForPersistReady'));
  for (const k of RESERVED_PROP_KEYS) assert.ok(code.includes(k));
});