// AI 审查层（模型无关）：
// - buildReviewPrompt：把确定性报告转成审查提示词（任何厂商模型均可用）；
// - parseModelJson：从模型输出中提取 JSON（容忍代码围栏/前后缀文本）；
// - validateAiReview：schema 校验 + findingId 可追溯性校验。
// AI 层只做解读与建议，不做裁决；写操作必须经用户确认（见 revise 层）。

export const AI_REVIEW_SCHEMA_DOC = `{
  "overallAssessment": "string，总体结论（中文，≤200字）",
  "prioritized": [
    {
      "findingId": "string，必须来自输入 findings[].id",
      "priority": "P0 | P1 | P2（P0=必须修复才能出图，P1=强烈建议，P2=可选优化）",
      "rootCause": "string，根因分析",
      "fixPlan": "string，可执行的修复步骤（涉及原理图修改时给出具体操作）",
      "risk": "string，修复可能引入的风险；无则填 '低'"
    }
  ],
  "missingChecks": ["string，规则引擎未覆盖但值得人工检查的项（可为空数组）"]
}`;

/**
 * 构建审查提示词。
 * @param {object} report buildReport 的输出
 * @returns {string}
 */
export function buildReviewPrompt(report) {
  const findings = (report.findings ?? []).map((f) => ({
    id: f.id, ruleId: f.ruleId, severity: f.severity, category: f.category,
    title: f.title, detail: f.detail, evidence: f.evidence, location: f.location ?? null,
  }));
  return [
    '你是资深硬件设计审查专家。以下是对一个嘉立创EDA工程的确定性规则检查报告（JSON）。',
    '请逐项解读：按优先级排序、分析根因、给出可执行的修复步骤与风险评估。',
    '要求：',
    '1. 只依据报告中的证据推理，不得虚构报告中不存在的缺陷或数据；',
    '2. 每个解读项必须通过 findingId 关联到输入 findings，不得遗漏 severity=error 的项；',
    '3. 修复建议要具体到操作（如"将 R2 值改为 10kΩ 并分配 R0603 封装"），不要空泛；',
    '4. 输出必须是且仅是一个 JSON 对象，符合以下 schema（不要输出 schema 本身）：',
    AI_REVIEW_SCHEMA_DOC,
    '',
    '输入报告：',
    JSON.stringify({ project: report.project, verdict: report.verdict, summary: report.summary, findings }, null, 2),
  ].join('\n');
}

/**
 * 从模型输出提取 JSON 对象（容忍 ```json 围栏与前后缀说明文本）。
 * @param {string} text
 * @returns {object}
 */
export function parseModelJson(text) {
  const s = String(text ?? '');
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [];
  if (fence) candidates.push(fence[1].trim());
  candidates.push(s.trim());
  // 从首个 { 到末个 } 的切片
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a !== -1 && b > a) candidates.push(s.slice(a, b + 1));
  for (const c of candidates) {
    try {
      const obj = JSON.parse(c);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
    } catch { /* 尝试下一候选 */ }
  }
  throw new Error('MODEL_OUTPUT_NOT_JSON: 模型输出中未找到合法 JSON 对象');
}

/**
 * 校验 AI 审查输出。
 * @param {object} ai parseModelJson 的结果
 * @param {object[]} findings 原始发现项
 * @returns {{ok: boolean, errors: string[]}}
 */
export function validateAiReview(ai, findings) {
  const errors = [];
  const ids = new Set((findings ?? []).map((f) => f.id));
  const errorIds = new Set((findings ?? []).filter((f) => f.severity === 'error').map((f) => f.id));
  if (!ai || typeof ai !== 'object') return { ok: false, errors: ['输出不是对象'] };
  if (typeof ai.overallAssessment !== 'string' || !ai.overallAssessment.trim()) {
    errors.push('overallAssessment 缺失或为空');
  }
  if (!Array.isArray(ai.prioritized)) {
    errors.push('prioritized 必须是数组');
  } else {
    const covered = new Set();
    ai.prioritized.forEach((p, i) => {
      const at = `prioritized[${i}]`;
      if (!p || typeof p !== 'object') { errors.push(`${at} 不是对象`); return; }
      if (!ids.has(p.findingId)) errors.push(`${at}.findingId 不在输入 findings 中：${p.findingId}`);
      else covered.add(p.findingId);
      if (!['P0', 'P1', 'P2'].includes(p.priority)) errors.push(`${at}.priority 非法：${p.priority}`);
      for (const k of ['rootCause', 'fixPlan', 'risk']) {
        if (typeof p[k] !== 'string' || !p[k].trim()) errors.push(`${at}.${k} 缺失或为空`);
      }
    });
    for (const id of errorIds) {
      if (!covered.has(id)) errors.push(`severity=error 的发现项未被解读：${id}`);
    }
  }
  if (ai.missingChecks !== undefined && !Array.isArray(ai.missingChecks)) {
    errors.push('missingChecks 必须是数组');
  }
  return { ok: errors.length === 0, errors };
}