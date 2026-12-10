// 客户端探测模块：调用官方探测脚本（third_party/easyeda-cli-skill），
// 在其 JSON 输出之上叠加 CLI 版本门槛判定（V4.1.70+）。
// 设计原则：探测脚本输出是唯一事实来源；本模块不猜测安装路径。
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cleanEnv, CliError } from './cli.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DETECTOR_DIR = path.join(__dirname, '..', 'third_party', 'easyeda-cli-skill', 'scripts');

export const MIN_CLI_VERSION = '4.1.70';
export const RECOMMENDED_CLI_VERSION = '4.1.118';

/** 比较点分版本号（忽略后缀），a>b 返回 1，a<b 返回 -1，相等 0。 */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * 从 --help 头或探测结果中提取形如 4.1.128 的版本号。
 * 探测脚本的 version 字段来自 --help 头（如 "4.1.128.abcdef01"）。
 * buildId（如 v41.2.1-jlc-sa-win-x64.2）不是可靠语义版本，不参与判定。
 */
export function extractVersion(det) {
  const v = String(det?.version ?? '').trim();
  const m = v.match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : '';
}

/**
 * 纯函数：评估探测结果，给出可用性结论。
 * @param {object} det 官方探测脚本 JSON 输出
 * @returns {{status: 'ok'|'not-found'|'ambiguous'|'outdated'|'unverified',
 *            executable: string, version: string, problems: string[], warnings: string[]}}
 */
export function evaluateDetection(det) {
  const problems = [];
  const warnings = Array.isArray(det?.warnings) ? [...det.warnings] : [];
  const base = { executable: '', version: '', problems, warnings };
  if (!det || det.ok !== true) {
    return { ...base, status: 'not-found', problems: [...problems, '未检测到嘉立创EDA专业版桌面客户端。请从 https://lceda.cn/page/download 安装 V4.1.70+ 客户端（浏览器版不支持 CLI）。'] };
  }
  if (det.ambiguous === true) {
    return { ...base, status: 'ambiguous', executable: det.executable ?? '', problems: [...problems, '同时检测到国际版与国内版客户端，请用户选择要驱动的版本，不得混用会话。'] };
  }
  const version = extractVersion(det);
  const executable = det.executable ?? '';
  if (!version) {
    return { ...base, status: 'unverified', executable, problems: [...problems, '探测未获得版本号（未运行 --help 探测或客户端过旧无 CLI 头）。请带探测重跑；若仍无版本，说明客户端低于 V4.1.70，需升级。'] };
  }
  if (compareVersions(version, MIN_CLI_VERSION) < 0) {
    return { ...base, status: 'outdated', executable, version, problems: [...problems, `客户端版本 ${version} 低于 CLI 最低要求 ${MIN_CLI_VERSION}，请升级：https://lceda.cn/page/download`] };
  }
  if (compareVersions(version, RECOMMENDED_CLI_VERSION) < 0) {
    warnings.push(`版本 ${version} 低于推荐版本 ${RECOMMENDED_CLI_VERSION}：部分等待屏障（落盘/画布一致性）可能缺失，将按 SKILL 降级策略处理。`);
  }
  return { status: 'ok', executable, version, problems, warnings };
}

/**
 * 运行官方探测脚本并返回评估结论。
 * @param {{noProbe?: boolean, timeoutMs?: number, runner?: Function}} [opts]
 *   runner 可注入（测试用）：(cmd, args, opts) => Promise<stdout string>
 */
export async function detect(opts = {}) {
  const { noProbe = false, timeoutMs = 60_000, probeTimeoutSec = 15, runner = defaultRunner } = opts;
  const args = process.platform === 'win32'
    ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(DETECTOR_DIR, 'detect-easyeda-cli.ps1')]
    : [path.join(DETECTOR_DIR, 'detect-easyeda-cli.sh')];
  const cmd = process.platform === 'win32' ? 'powershell.exe' : 'bash';
  if (noProbe) args.push(process.platform === 'win32' ? '-NoProbe' : '--no-probe');
  args.push(process.platform === 'win32' ? '-Timeout' : '--timeout', String(probeTimeoutSec));
  const stdout = await runner(cmd, args, { timeoutMs });
  let det;
  try {
    det = JSON.parse(stdout);
  } catch (e) {
    throw new CliError('DETECTOR_OUTPUT', `探测脚本输出不是合法 JSON：${String(stdout).slice(0, 300)}`, e);
  }
  return { raw: det, evaluation: evaluateDetection(det) };
}

function defaultRunner(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: cleanEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new CliError('DETECTOR_TIMEOUT', '探测脚本超时')); }, opts.timeoutMs ?? 60_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new CliError('DETECTOR_SPAWN', `无法运行探测脚本：${e.message}`, e)); });
    child.on('close', () => { clearTimeout(timer); resolve(out); });
  });
}