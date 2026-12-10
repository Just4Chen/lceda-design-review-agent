// AI 审查层单元测试（不调用真实模型）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewPrompt, parseModelJson, validateAiReview } from '../src/review.js';
import { buildReport } from '../src/report.js';
import { finding, emptySnapshot, resetFindingSeq } from '../src/schema.js';

function sample() {
  resetFindingSeq();
  const f1 = finding('bom/missing-value', 'error', 'bom', 'R2 缺值', '依据', ['designator=R2'], '补值', 'R2');
  const f2 = finding('design/missing-decoupling', 'warning', 'design', '无去耦', '依据', ['net=3V3'], '加电容', '3V3');
  const report = buildReport(emptySnapshot('demo'), [f1, f2]);
  return { report, f1, f2 };
}

test('buildReviewPrompt: 含全部发现项证据与 schema 约束', () => {
  const { report, f1 } = sample();
  const p = buildReviewPrompt(report);
  assert.ok(p.includes(f1.id));
  assert.ok(p.includes('designator=R2'));
  assert.ok(p.includes('findingId'));
  assert.ok(p.includes('不得虚构'));
});

test('parseModelJson: 裸 JSON / 围栏 / 前后缀文本均可提取', () => {
  const obj = { overallAssessment: 'ok', prioritized: [] };
  assert.deepEqual(parseModelJson(JSON.stringify(obj)), obj);
  assert.deepEqual(parseModelJson('```json\n' + JSON.stringify(obj) + '\n```'), obj);
  assert.deepEqual(parseModelJson('分析如下：\n' + JSON.stringify(obj) + '\n以上。'), obj);
  assert.throws(() => parseModelJson('没有 JSON'), /MODEL_OUTPUT_NOT_JSON/);
});

const goodAi = (f1, f2) => ({
  overallAssessment: '存在必须修复的 BOM 缺陷。',
  prioritized: [
    { findingId: f1.id, priority: 'P0', rootCause: '未标注值', fixPlan: '将 R2 设为 10kΩ', risk: '低' },
    { findingId: f2.id, priority: 'P1', rootCause: '缺去耦', fixPlan: 'U2 电源脚加 100nF', risk: '低' },
  ],
  missingChecks: [],
});

test('validateAiReview: 合法输出通过', () => {
  const { report, f1, f2 } = sample();
  const r = validateAiReview(goodAi(f1, f2), report.findings);
  assert.equal(r.ok, true);
});

test('validateAiReview: 非法 findingId / 优先级 / 漏掉 error 项均被拒绝', () => {
  const { report, f1, f2 } = sample();
  const bad = goodAi(f1, f2);
  bad.prioritized[0].findingId = 'ghost#999';
  let r = validateAiReview(bad, report.findings);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /findingId/.test(e)));

  const bad2 = goodAi(f1, f2);
  bad2.prioritized[1].priority = 'P9';
  assert.equal(validateAiReview(bad2, report.findings).ok, false);

  const bad3 = goodAi(f1, f2);
  bad3.prioritized = bad3.prioritized.slice(1); // 漏掉 error 项
  r = validateAiReview(bad3, report.findings);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /未被解读/.test(e)));
});

test('validateAiReview: 非对象/缺字段拒绝', () => {
  const { report } = sample();
  assert.equal(validateAiReview(null, report.findings).ok, false);
  assert.equal(validateAiReview({ overallAssessment: 'x' }, report.findings).ok, false);
});