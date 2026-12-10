// 探测模块单元测试（注入 runner，无需真实客户端）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, extractVersion, evaluateDetection, detect } from '../src/detect.js';

test('compareVersions: 基本比较', () => {
  assert.equal(compareVersions('4.1.128', '4.1.70'), 1);
  assert.equal(compareVersions('4.1.70', '4.1.70'), 0);
  assert.equal(compareVersions('4.1.69', '4.1.70'), -1);
  assert.equal(compareVersions('4.2.0', '4.1.128'), 1);
  assert.equal(compareVersions('3.2.149', '4.1.70'), -1);
});

test('extractVersion: 从 help 头版本提取，忽略 buildId', () => {
  assert.equal(extractVersion({ version: '4.1.128.abcdef01' }), '4.1.128');
  assert.equal(extractVersion({ version: '', buildId: 'v41.2.1-jlc-sa-win-x64.2' }), '');
  assert.equal(extractVersion(null), '');
});

const okDet = (version) => ({
  ok: true, ambiguous: false, executable: 'D:/EDA/lceda-pro/lceda-pro.exe',
  version, warnings: [],
});

test('evaluateDetection: 未找到客户端', () => {
  const r = evaluateDetection({ ok: false });
  assert.equal(r.status, 'not-found');
  assert.match(r.problems[0], /lceda\.cn/);
});

test('evaluateDetection: 双版本歧义需用户选择', () => {
  const r = evaluateDetection({ ...okDet('4.1.128'), ambiguous: true });
  assert.equal(r.status, 'ambiguous');
});

test('evaluateDetection: 版本达标', () => {
  const r = evaluateDetection(okDet('4.1.128.abcdef01'));
  assert.equal(r.status, 'ok');
  assert.equal(r.version, '4.1.128');
  assert.equal(r.executable, 'D:/EDA/lceda-pro/lceda-pro.exe');
});

test('evaluateDetection: 旧版客户端拒绝并提示升级', () => {
  const r = evaluateDetection(okDet('4.1.69'));
  assert.equal(r.status, 'outdated');
  assert.match(r.problems[0], /升级/);
});

test('evaluateDetection: 无版本号视为未验证（旧客户端无 CLI help 头）', () => {
  const r = evaluateDetection(okDet(''));
  assert.equal(r.status, 'unverified');
});

test('evaluateDetection: 达标但低于推荐版本给出警告', () => {
  const r = evaluateDetection(okDet('4.1.83'));
  assert.equal(r.status, 'ok');
  assert.ok(r.warnings.some((w) => /推荐版本/.test(w)));
});

test('detect: 注入 runner 解析 JSON 并评估', async () => {
  const fake = okDet('4.1.128');
  const { raw, evaluation } = await detect({ runner: async () => JSON.stringify(fake) });
  assert.equal(raw.ok, true);
  assert.equal(evaluation.status, 'ok');
});

test('detect: 非法输出抛 CliError', async () => {
  await assert.rejects(() => detect({ runner: async () => 'not json' }), (e) => e.code === 'DETECTOR_OUTPUT');
});