// 报告生成：Markdown（人读）+ JSON（机读/AI 层输入），零外部依赖。
import { SEVERITY_ORDER } from './schema.js';

const SEV_LABEL = { error: '❌ 错误', warning: '⚠️ 警告', info: 'ℹ️ 提示' };
const CAT_LABEL = { bom: 'BOM 完整性', erc: 'ERC', drc: 'DRC', dfm: 'DFM', design: '设计检查' };

/** 汇总统计 */
export function summarize(findings) {
  const bySeverity = { error: 0, warning: 0, info: 0 };
  const byCategory = {};
  for (const f of findings) {
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
  }
  return { total: findings.length, bySeverity, byCategory };
}

/** 结论：有 error → fail；仅 warning → pass-with-warnings；否则 pass */
export function verdict(findings) {
  if (findings.some((f) => f.severity === 'error')) return 'fail';
  if (findings.some((f) => f.severity === 'warning')) return 'pass-with-warnings';
  return 'pass';
}

/**
 * 生成完整报告对象（JSON 可序列化）。
 * @param {object} snap ProjectSnapshot
 * @param {object[]} findings
 * @param {{generatedAt?: string, aiReview?: object}} [opts]
 */
export function buildReport(snap, findings, opts = {}) {
  return {
    schemaVersion: 1,
    generatedAt: opts.generatedAt ?? new Date().toISOString(),
    project: snap.project ?? { name: 'unknown' },
    client: snap.client ?? {},
    verdict: verdict(findings),
    summary: summarize(findings),
    findings: [...findings].sort((a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9)),
    ...(opts.aiReview ? { aiReview: opts.aiReview } : {}),
  };
}

/** Markdown 渲染 */
export function renderMarkdown(report) {
  const L = [];
  const p = report.project ?? {};
  L.push(`# 设计审查报告：${p.name ?? 'unknown'}`);
  L.push('');
  L.push(`- 生成时间：${report.generatedAt}`);
  if (report.client?.version) L.push(`- 客户端版本：${report.client.version}`);
  L.push(`- **结论：${report.verdict}**（错误 ${report.summary.bySeverity.error} / 警告 ${report.summary.bySeverity.warning} / 提示 ${report.summary.bySeverity.info}）`);
  L.push('');
  if (!report.findings.length) {
    L.push('未发现问题。');
  } else {
    L.push('| # | 级别 | 类别 | 规则 | 结论 | 位置 |');
    L.push('| --- | --- | --- | --- | --- | --- |');
    report.findings.forEach((f, i) => {
      L.push(`| ${i + 1} | ${SEV_LABEL[f.severity] ?? f.severity} | ${CAT_LABEL[f.category] ?? f.category} | \`${f.ruleId}\` | ${f.title} | ${f.location ?? '-'} |`);
    });
    L.push('');
    L.push('## 发现项明细');
    report.findings.forEach((f, i) => {
      L.push('');
      L.push(`### ${i + 1}. ${f.title}`);
      L.push(`- 级别：${SEV_LABEL[f.severity] ?? f.severity}　规则：\`${f.ruleId}\`　ID：\`${f.id}\``);
      L.push(`- 依据：${f.detail}`);
      if (f.evidence?.length) L.push(`- 证据：${f.evidence.map((e) => `\`${e}\``).join('、')}`);
      if (f.suggestion) L.push(`- 建议：${f.suggestion}`);
    });
  }
  if (report.aiReview) {
    L.push('');
    L.push('## AI 审查解读');
    L.push('```json');
    L.push(JSON.stringify(report.aiReview, null, 2));
    L.push('```');
  }
  L.push('');
  L.push('---');
  L.push('#嘉立创EDA AI生态热身赛 · 板鉴 lceda-design-review-agent');
  return L.join('\n');
}