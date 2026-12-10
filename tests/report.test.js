// 报告生成单元测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, renderMarkdown, summarize, verdict } from '../src/report.js';
import { finding, emptySnapshot, resetFindingSeq } from '../src/schema.js';

const F = (sev, cat = 'bom') => finding(`t/${sev}`, sev, cat, `${sev} 项`, '依据', ['e=1'], '建议', 'U1');

test('verdict: error→fail，warning→pass-with-warnings，空→pass', () => {
  assert.equal(verdict([F('warning'), F('error')]), 'fail');
  assert.equal(verdict([F('warning')]), 'pass-with-warnings');
  assert.equal(verdict([]), 'pass');
});

test('summarize: 按级别与类别统计', () => {
  const s = summarize([F('error'), F('error', 'drc'), F('warning')]);
  assert.equal(s.total, 3);
  assert.equal(s.bySeverity.error, 2);
  assert.equal(s.byCategory.drc, 1);
});

test('buildReport + renderMarkdown: 结构完整、含话题与证据', () => {
  resetFindingSeq();
  const snap = { ...emptySnapshot('demo'), client: { version: '4.1.128' } };
  const report = buildReport(snap, [F('error'), F('warning')], { generatedAt: '2026-12-10T00:00:00Z' });
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.verdict, 'fail');
  // JSON 往返一致
  assert.deepEqual(JSON.parse(JSON.stringify(report)).summary, report.summary);
  const md = renderMarkdown(report);
  assert.match(md, /# 设计审查报告：demo/);
  assert.match(md, /4\.1\.128/);
  assert.match(md, /#嘉立创EDA AI生态热身赛/);
  assert.match(md, /`e=1`/);
  assert.match(md, /❌ 错误/);
});

test('空发现项报告：明确"未发现问题"', () => {
  const md = renderMarkdown(buildReport(emptySnapshot('ok'), []));
  assert.match(md, /未发现问题/);
  assert.match(md, /结论：pass/);
});