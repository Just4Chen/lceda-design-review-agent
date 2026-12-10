// T1 冒烟测试：探测 → doctor → 会话开闭（需要本机安装 V4.1.70+ 客户端）
// 运行：npm run test:t1
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/detect.js';
import { runCli, assertOk } from '../src/cli.js';

let exe = '';

test('T1.1 探测到满足版本门槛的客户端', async () => {
  const { evaluation } = await detect({ timeoutMs: 120_000 });
  assert.equal(
    evaluation.status, 'ok',
    `探测未通过：${evaluation.problems.join('；')}（请安装/升级 V4.1.70+ 客户端后重试）`,
  );
  exe = evaluation.executable;
  console.log(`客户端：${evaluation.version} @ ${exe}`);
});

test('T1.2 doctor 探测本地桥接', async () => {
  const env = await runCli(exe, ['doctor'], { timeoutMs: 60_000 });
  const v = assertOk(env, 'doctor');
  assert.ok(typeof v.endpoint === 'string' && v.endpoint.length > 0, 'doctor 应返回 endpoint');
  console.log(`doctor: connected=${v.connected} bridgeVersion=${v.bridgeVersion}`);
});

test('T1.3 会话生命周期：open(headless) → list → close(--destroy)', async () => {
  const opened = assertOk(await runCli(exe, ['open', '--headless', 'true'], { timeoutMs: 120_000 }), 'open');
  const sid = opened.sessionId;
  assert.ok(sid, 'open 应返回 sessionId');
  try {
    const list = assertOk(await runCli(exe, ['session', 'list'], { timeoutMs: 60_000 }), 'session list');
    const sessions = Array.isArray(list) ? list : (list.sessions ?? []);
    assert.ok(sessions.some((s) => (s.sessionId ?? s.id) === sid), 'list 应包含新会话');
  } finally {
    assertOk(await runCli(exe, ['session', 'close', '--session', sid, '--destroy'], { timeoutMs: 60_000 }), 'session close');
  }
  const after = assertOk(await runCli(exe, ['session', 'list'], { timeoutMs: 60_000 }), 'session list(after)');
  const sessions = Array.isArray(after) ? after : (after.sessions ?? []);
  const mine = sessions.find((s) => (s.sessionId ?? s.id) === sid);
  // 4.1.128 语义：close --destroy 结束会话，条目可能保留但 status=closed；abort 才从列表移除。
  assert.ok(!mine || mine.status === 'closed', `close 后会话应消失或标记 closed，实际：${JSON.stringify(mine)}`);
});