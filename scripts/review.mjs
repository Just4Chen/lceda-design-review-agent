// 板鉴主入口：对 .eprj3 工程执行在线审查（探测→开会话→采集→规则→报告→清理）。
// 用法：node scripts/review.mjs --path <工程.eprj3> [--out <目录>] [--visible] [--no-ai]
//   --path    工程文件路径（.eprj/.eprj2/.eprj3），必填
//   --out     报告输出目录，默认 .tmp/review-output
//   --visible 打开可见窗口（默认 headless）
//   --no-ai   跳过 AI 解读层（仅确定性报告）
// AI 解读层由宿主 Agent 调用 src/review.js 完成；本入口产出确定性报告 + 提示词。
import fs from 'node:fs';
import path from 'node:path';
import { detect } from '../src/detect.js';
import { runCli, assertOk } from '../src/cli.js';
import { collectSnapshot } from '../src/collect.js';
import { runRules } from '../src/rules/index.js';
import { buildReport, renderMarkdown } from '../src/report.js';
import { buildReviewPrompt } from '../src/review.js';

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') ? true : (argv[++i] ?? true);
  }
  return a;
}
const args = parseArgs(process.argv.slice(2));
if (!args.path) { console.error('用法：node scripts/review.mjs --path <工程.eprj3> [--out 目录] [--visible]'); process.exit(2); }

const { evaluation } = await detect({ timeoutMs: 120_000 });
if (evaluation.status !== 'ok') { console.error('探测未通过：', evaluation.problems.join('；')); process.exit(1); }
const exe = evaluation.executable;
console.log(`客户端：${evaluation.version} @ ${exe}`);

const projPath = path.resolve(args.path).replace(/\\/g, '/');
const opened = assertOk(await runCli(exe, ['open', '--path', projPath, '--headless', args.visible ? 'false' : 'true'], { timeoutMs: 180_000 }), 'open');
const sessionId = opened.sessionId;
console.log('会话：', sessionId);

let exitCode = 0;
try {
  const { snapshot, errors, raw } = await collectSnapshot(exe, sessionId, { timeoutMs: 180_000 });
  if (errors.length) console.warn('采集警告：\n  ' + errors.join('\n  '));
  const findings = runRules(snapshot);
  const report = buildReport(snapshot, findings);

  const outDir = path.resolve(args.out ?? '.tmp/review-output');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'report.md'), renderMarkdown(report));
  fs.writeFileSync(path.join(outDir, 'ai-prompt.txt'), buildReviewPrompt(report));
  fs.writeFileSync(path.join(outDir, 'collect-raw.json'), JSON.stringify(raw, null, 2));

  console.log(`\n结论：${report.verdict}`);
  console.log(`发现项：错误 ${report.summary.bySeverity.error} / 警告 ${report.summary.bySeverity.warning} / 提示 ${report.summary.bySeverity.info}`);
  console.log(`报告：${path.join(outDir, 'report.md')}`);
  console.log(`AI 提示词：${path.join(outDir, 'ai-prompt.txt')}（交给宿主模型解读）`);
  if (report.verdict === 'fail') exitCode = 1; // 门禁：有 error 则非零退出，便于 CI
} finally {
  await runCli(exe, ['session', 'close', '--session', sessionId, '--destroy'], { timeoutMs: 60_000 }).catch(() => {});
  console.log('会话已清理');
}
process.exit(exitCode);