// lceda-pro CLI 封装层
// 职责：
// 1. 统一处理 Windows 环境污染（DSH 等 Electron 宿主会设置 ELECTRON_RUN_AS_NODE=1，
//    导致 lceda-pro.exe 退化为纯 Node，必须清除后再调用）；
// 2. 解析统一 JSON envelope，检查顶层 ok；
// 3. invoke 的业务结果（value）由调用方进一步检查；
// 4. 规避 PowerShell 无法捕获该程序 stdout 的问题（本封装直接用子进程管道读取）。
import { spawn } from 'node:child_process';

/**
 * 从 CLI stdout 中提取 JSON envelope。
 * CLI 可能在 JSON 前输出日志行（如 "loading sqlite3 ..."），取最后一个完整 JSON 对象。
 * @param {string} stdout
 * @returns {{ok: boolean, value?: any, error?: {code: string, message: string}, logs?: any[], durationMs?: number}}
 */
export function parseEnvelope(stdout) {
  const text = String(stdout ?? '').trim();
  if (!text) throw new CliError('EMPTY_OUTPUT', 'CLI 输出为空');
  // 快速路径：整体就是 JSON
  try {
    return validateEnvelope(JSON.parse(text));
  } catch { /* 继续尝试从混合输出中提取 */ }
  // 从后向前找平衡的 JSON 对象（envelope 是单对象，可能跨多行）
  const end = text.lastIndexOf('}');
  if (end === -1) throw new CliError('NO_JSON', `CLI 输出中未找到 JSON：${truncate(text)}`);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = end; i >= 0; i--) {
    const ch = text[i];
    if (inStr) {
      // 反向扫描时判断字符串边界：统计该引号前的连续反斜杠数
      if (ch === '"' && !isEscaped(text, i)) inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '}') depth++;
    else if (ch === '{') {
      depth--;
      if (depth === 0) {
        try {
          return validateEnvelope(JSON.parse(text.slice(i, end + 1)));
        } catch { /* 该候选不是合法 JSON，继续向前找 */ }
      }
    }
  }
  throw new CliError('NO_JSON', `CLI 输出中未找到合法 JSON envelope：${truncate(text)}`);
}

function isEscaped(text, quoteIdx) {
  let n = 0;
  for (let i = quoteIdx - 1; i >= 0 && text[i] === '\\'; i--) n++;
  return n % 2 === 1;
}

function validateEnvelope(obj) {
  if (obj === null || typeof obj !== 'object' || typeof obj.ok !== 'boolean') {
    throw new CliError('BAD_ENVELOPE', `输出不是合法 envelope（缺少 ok 字段）：${truncate(JSON.stringify(obj))}`);
  }
  return obj;
}

function truncate(s, n = 300) {
  s = String(s);
  return s.length > n ? s.slice(0, n) + '…' : s;
}

export class CliError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * 构造干净的子进程环境：清除 Electron 宿主注入的变量。
 * @param {NodeJS.ProcessEnv} base
 */
export function cleanEnv(base = process.env) {
  const env = { ...base };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  return env;
}

/**
 * 调用 lceda-pro CLI 并返回 envelope。
 * @param {string} executable 探测得到的绝对路径（正斜杠）
 * @param {string[]} args 命令与参数
 * @param {{timeoutMs?: number, cwd?: string, stdin?: string}} [opts]
 * @returns {Promise<object>} envelope（ok 可能为 false，由调用方决策；进程级失败抛 CliError）
 */
export function runCli(executable, args, opts = {}) {
  const { timeoutMs = 60_000, cwd, stdin } = opts;
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env: cleanEnv(),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new CliError('PROCESS_TIMEOUT', `CLI 进程超时（${timeoutMs}ms）：${args.join(' ')}`));
    }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new CliError('SPAWN_FAILED', `无法启动 CLI：${e.message}`, e));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        const env = parseEnvelope(out);
        resolve(env);
      } catch (e) {
        reject(new CliError(
          e.code === 'NO_JSON' || e.code === 'EMPTY_OUTPUT' ? 'NO_ENVELOPE' : e.code,
          `${e.message}（exit=${code}，stderr=${truncate(err)}）`,
          e,
        ));
      }
    });
    if (stdin !== undefined) child.stdin.write(stdin);
    child.stdin.end();
  });
}

/**
 * 检查 envelope 顶层 ok，失败时抛出携带 error.code 的 CliError。
 * @param {object} envelope
 * @param {string} context 描述信息，用于错误消息
 */
export function assertOk(envelope, context = 'CLI 调用') {
  if (!envelope || envelope.ok !== true) {
    const e = envelope?.error ?? {};
    throw new CliError(e.code ?? 'UNKNOWN', `${context}失败：${e.message ?? JSON.stringify(envelope)}`);
  }
  return envelope.value;
}