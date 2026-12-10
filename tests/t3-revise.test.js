// T3 增量改版测试（在线，需 V4.1.70+ 客户端 + 夹具工程）。
// 闭环：采集改前 → 计划校验 → Source API 执行修复 R2 缺值 → 复检缺陷消失 → 差异核验 → 还原夹具。
// 运行：npm run test:t3   （夹具由 scripts/make-fixture.mjs 生成；可用 FIXTURE_EPRJ3 环境变量指定路径）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detect } from '../src/detect.js';
import { runCli, assertOk } from '../src/cli.js';
import { collectSnapshot } from '../src/collect.js';
import { runRules } from '../src/rules/index.js';
import { applyRevisionPlan, validateRevisionPlan } from '../src/revise.js';
import { resetFindingSeq } from '../src/schema.js';

function findFixture() {
  if (process.env.FIXTURE_EPRJ3) return process.env.FIXTURE_EPRJ3;
  const root = path.join(os.homedir(), 'Documents', 'LCEDA-Pro', 'projects').replace(/\\/g, '/');
  if (!fs.existsSync(root)) return null;
  const dirs = fs.readdirSync(root).filter((d) => d.startsWith('板鉴夹具_')).sort();
  if (!dirs.length) return null;
  const latest = dirs[dirs.length - 1];
  return `${root}/${latest}/${latest}.eprj3`;
}

const fixturePath = findFixture();
let exe = '', sessionId = '', identity = null, before = null;

test('T3.0 前置：探测客户端与夹具工程', async () => {
  const { evaluation } = await detect({ timeoutMs: 120_000 });
  assert.equal(evaluation.status, 'ok', `客户端探测未通过：${evaluation.problems.join('；')}`);
  exe = evaluation.executable;
  assert.ok(fixturePath && fs.existsSync(fixturePath), `未找到夹具工程，请先运行 scripts/make-fixture.mjs（a/b/fix/c）或设 FIXTURE_EPRJ3。当前：${fixturePath}`);
  const opened = assertOk(await runCli(exe, ['open', '--path', fixturePath, '--headless', 'true'], { timeoutMs: 180_000 }), 'open');
  sessionId = opened.sessionId;
});

test('T3.1 采集改前快照：R2 缺值缺陷存在', async () => {
  const { snapshot, errors } = await collectSnapshot(exe, sessionId, { timeoutMs: 180_000 });
  before = snapshot;
  const r2 = snapshot.components.find((c) => c.designator === 'R2');
  assert.ok(r2, '应采集到 R2');
  assert.equal(r2.value, '', '改前 R2 应为缺值');
  resetFindingSeq();
  const findings = runRules(snapshot);
  assert.ok(findings.some((f) => f.ruleId === 'bom/missing-value' && /R2/.test(f.title)), '改前应命中 R2 缺值');
});

test('T3.2 解析身份三元组（定位 R2 所在原理图）', async () => {
  const code = `
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
for (const sch of (schs ?? [])) {
  const id = { projectId: __CLI__.args.uuid, schematicName: sch.name, pageName: sch.page[0].name };
  const g = await eda.sch_SourcePrimitiveComponent.get({ ...id, designator: 'R2' });
  if (g.ok) return id;
}
throw new Error('未在任何原理图找到 R2');`;
  identity = assertOk(await runCli(exe, ['invoke', '--session', sessionId, '--code', code, '--args', JSON.stringify({ uuid: before.project.uuid }), '--timeout', '60000'], { timeoutMs: 90_000 }), 'resolve identity');
  assert.ok(identity.schematicName);
});

test('T3.3 执行增量改版：修复 R2 值 → 差异核验 → 复检缺陷消失', async () => {
  const plan = {
    request: '把 R2 的值改为 4.7kΩ（修复缺值缺陷）',
    ops: [{ op: 'updateValue', designator: 'R2', newValue: '4.7kΩ' }],
    lockedConstraints: { designators: ['U1'], nets: ['VCC', 'GND'] },
  };
  assert.equal(validateRevisionPlan(plan, before).ok, true);
  const { applied, afterSnapshot, diff, verify } = await applyRevisionPlan(exe, sessionId, plan, identity, before, { timeoutMs: 180_000 });
  assert.equal(applied.length, 1);
  // 差异核验：仅 R2 值变更，无多余变更
  assert.equal(verify.ok, true, `差异核验失败：${verify.errors.join('；')}`);
  assert.equal(diff.summary.componentsChanged, 1);
  assert.equal(diff.summary.componentsAdded, 0);
  assert.equal(diff.summary.componentsRemoved, 0);
  assert.equal(diff.components.changed[0].designator, 'R2');
  // 锁定约束保留：U1 不变
  const u1b = before.components.find((c) => c.designator === 'U1');
  const u1a = afterSnapshot.components.find((c) => c.designator === 'U1');
  assert.deepEqual(u1a, u1b, '锁定的 U1 应保持不变');
  // 复检：缺值缺陷消失
  resetFindingSeq();
  const findings = runRules(afterSnapshot);
  assert.ok(!findings.some((f) => f.ruleId === 'bom/missing-value' && /R2/.test(f.title)), '改后 R2 缺值缺陷应消失');
});

test('T3.4 还原夹具：R2 值改回空，保持夹具可复用', async () => {
  const restore = { request: '还原 R2 为空值', ops: [{ op: 'updateValue', designator: 'R2', newValue: '' }], lockedConstraints: { designators: ['U1'] } };
  const { afterSnapshot, verify } = await applyRevisionPlan(exe, sessionId, restore, identity, before, { timeoutMs: 180_000 });
  // 还原后应与改前一致（R2 回到空值）
  const r2 = afterSnapshot.components.find((c) => c.designator === 'R2');
  assert.equal(r2.value, '', '还原后 R2 应回到空值');
});

test('T3.5 清理会话', async () => {
  if (sessionId) await runCli(exe, ['session', 'close', '--session', sessionId, '--destroy'], { timeoutMs: 60_000 }).catch(() => {});
});