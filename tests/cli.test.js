// CLI 封装层单元测试（无需安装嘉立创EDA客户端即可运行）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvelope, cleanEnv, assertOk, CliError } from '../src/cli.js';

test('parseEnvelope: 纯 JSON 成功 envelope', () => {
  const env = parseEnvelope('{"ok":true,"value":{"a":1},"logs":[],"durationMs":12}');
  assert.equal(env.ok, true);
  assert.deepEqual(env.value, { a: 1 });
});

test('parseEnvelope: 失败 envelope 保留 error.code', () => {
  const env = parseEnvelope('{"ok":false,"error":{"code":"INVALID_ARGS","message":"bad"}}');
  assert.equal(env.ok, false);
  assert.equal(env.error.code, 'INVALID_ARGS');
});

test('parseEnvelope: 前置日志行 + JSON 混合输出', () => {
  const env = parseEnvelope('loading sqlite3 on platform win32 arch x64\n{"ok":true,"value":{}}');
  assert.equal(env.ok, true);
});

test('parseEnvelope: 多行美化 JSON', () => {
  const env = parseEnvelope('{\n  "ok": true,\n  "value": {"x": [1,2,3]}\n}');
  assert.deepEqual(env.value.x, [1, 2, 3]);
});

test('parseEnvelope: 字符串内含大括号与转义引号不干扰提取', () => {
  const payload = { ok: true, value: { msg: 'a { b } "c" \\', nested: { k: '}' } } };
  const env = parseEnvelope('noise before\n' + JSON.stringify(payload));
  assert.deepEqual(env.value, payload.value);
});

test('parseEnvelope: 空输出/无 JSON 抛 CliError', () => {
  assert.throws(() => parseEnvelope(''), (e) => e instanceof CliError && e.code === 'EMPTY_OUTPUT');
  assert.throws(() => parseEnvelope('plain text no json'), (e) => e instanceof CliError && e.code === 'NO_JSON');
});

test('parseEnvelope: 缺少 ok 字段不是合法 envelope', () => {
  assert.throws(() => parseEnvelope('{"value":1}'), (e) => e instanceof CliError);
});

test('cleanEnv: 清除 ELECTRON_RUN_AS_NODE（DSH 宿主污染）', () => {
  const env = cleanEnv({ ELECTRON_RUN_AS_NODE: '1', PATH: 'x', OTHER: 'y' });
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(env.PATH, 'x');
  assert.equal(env.OTHER, 'y');
});

test('assertOk: 成功返回 value，失败抛出 error.code', () => {
  assert.deepEqual(assertOk({ ok: true, value: { s: 1 } }), { s: 1 });
  assert.throws(
    () => assertOk({ ok: false, error: { code: 'REQUEST_TIMEOUT', message: 't/o' } }, 'invoke'),
    (e) => e instanceof CliError && e.code === 'REQUEST_TIMEOUT' && /invoke/.test(e.message),
  );
});