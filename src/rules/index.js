// 确定性规则检查引擎：零模型依赖，全部为纯函数，可单测。
// 输入：归一化 ProjectSnapshot；输出：Finding[]。
import { finding, classifyNet, componentKind, SEVERITY_ORDER } from '../schema.js';

/** BOM 完整性：缺封装 */
export function ruleMissingFootprint(snap) {
  const out = [];
  for (const c of snap.components ?? []) {
    if (!String(c.footprint ?? '').trim()) {
      out.push(finding('bom/missing-footprint', 'error', 'bom',
        `${c.designator || '(无位号)'} 缺少封装`,
        '元件未分配封装，无法导入 PCB / 生成制造文件。',
        [`designator=${c.designator}`, `value=${c.value ?? ''}`],
        '在原理图元件属性中指定封装，或从库中重新关联器件。',
        c.designator));
    }
  }
  return out;
}

/** BOM 完整性：无源器件缺值 */
export function ruleMissingValue(snap) {
  const out = [];
  for (const c of snap.components ?? []) {
    const kind = componentKind(c.designator);
    if (['resistor', 'capacitor', 'inductor'].includes(kind) && !String(c.value ?? '').trim()) {
      out.push(finding('bom/missing-value', 'error', 'bom',
        `${c.designator} 缺少值（value）`,
        '无源器件必须标注值，否则 BOM 无法采购、电路无法复现。',
        [`designator=${c.designator}`, `kind=${kind}`],
        '补充器件值（如 10kΩ / 100nF / 10µH）。',
        c.designator));
    }
  }
  return out;
}

/** BOM 完整性：位号缺失或重复 */
export function ruleDesignators(snap) {
  const out = [];
  const seen = new Map();
  for (const c of snap.components ?? []) {
    const d = String(c.designator ?? '').trim();
    if (!d || d.includes('?')) {
      out.push(finding('bom/missing-designator', 'error', 'bom',
        '存在未分配位号的元件',
        '位号缺失或含 "?"，ERC 会报错且 BOM 不可用。',
        [`value=${c.value ?? ''}`, `footprint=${c.footprint ?? ''}`],
        '执行位号自动分配（Annotate）。'));
      continue;
    }
    if (seen.has(d)) {
      out.push(finding('bom/duplicate-designator', 'error', 'bom',
        `位号重复：${d}`,
        '同一位号出现多次，网表与 BOM 合并将出错。',
        [`designator=${d}`, `count=${seen.get(d) + 1}`],
        '重新分配位号确保唯一。', d));
    }
    seen.set(d, (seen.get(d) ?? 0) + 1);
  }
  return out;
}

/** 设计检查：IC 电源引脚去耦电容 */
export function ruleDecoupling(snap) {
  const out = [];
  const nets = snap.nets ?? [];
  const capsByNet = new Map();
  for (const n of nets) {
    const caps = (n.pins ?? []).filter((p) => componentKind(p.designator) === 'capacitor');
    if (caps.length) capsByNet.set(n.name, caps.length);
  }
  for (const n of nets) {
    if (classifyNet(n) !== 'power') continue;
    const ics = (n.pins ?? []).filter((p) => componentKind(p.designator) === 'ic');
    if (!ics.length) continue;
    if (!capsByNet.has(n.name)) {
      out.push(finding('design/missing-decoupling', 'warning', 'design',
        `电源网络 ${n.name} 上的 IC 无去耦电容`,
        `该网络连接了 ${ics.length} 个 IC 引脚，但未发现任何电容，可能导致电源噪声/复位异常。`,
        [`net=${n.name}`, ...ics.map((p) => `${p.designator}.${p.pin}`)],
        '在每个 IC 电源引脚就近放置 100nF 去耦电容（容值按芯片手册）。',
        n.name));
    }
  }
  return out;
}

/** ERC 结果透传（保留原始消息作为证据） */
export function ruleErc(snap) {
  return (snap.erc ?? []).map((e) => finding(
    'erc/report', e.severity === 'error' ? 'error' : 'warning', 'erc',
    `ERC：${e.message}`,
    '来自客户端 ERC 检查的原始结果。',
    [e.code && `code=${e.code}`, e.message],
    undefined, e.location));
}

/** DRC 结果透传 */
export function ruleDrc(snap) {
  return (snap.drc ?? []).map((e) => finding(
    'drc/report', e.severity === 'error' ? 'error' : 'warning', 'drc',
    `DRC：${e.message}`,
    '来自客户端 DRC 检查的原始结果。',
    [e.code && `code=${e.code}`, e.message],
    undefined, e.location));
}

/** DFM 启发式：板框与层数 */
export function ruleBoard(snap) {
  const out = [];
  const b = snap.board ?? {};
  if (b.hasOutline === false) {
    out.push(finding('dfm/no-outline', 'error', 'dfm', 'PCB 缺少板框',
      '未检测到闭合板框，无法制造。', ['hasOutline=false'], '在板框层绘制闭合轮廓。'));
  }
  const w = Number(b.widthMm), h = Number(b.heightMm);
  if (Number.isFinite(w) && Number.isFinite(h) && (w <= 0 || h <= 0)) {
    out.push(finding('dfm/invalid-size', 'error', 'dfm', 'PCB 尺寸非法',
      `板尺寸 ${w}×${h}mm 非正值。`, [`widthMm=${w}`, `heightMm=${h}`], '检查板框绘制。'));
  } else if (Number.isFinite(w) && Number.isFinite(h) && (w > 500 || h > 500)) {
    out.push(finding('dfm/oversize', 'warning', 'dfm', 'PCB 尺寸超出常规打样范围',
      `板尺寸 ${w}×${h}mm 超过 500mm，常规打样工艺可能受限且费用显著上升。`,
      [`widthMm=${w}`, `heightMm=${h}`], '确认拼板/工艺能力，或缩小尺寸。'));
  }
  if (b.layers !== undefined && ![1, 2, 4, 6, 8, 10, 12].includes(Number(b.layers))) {
    out.push(finding('dfm/odd-layers', 'warning', 'dfm', '层数非常规',
      `层数 ${b.layers} 不在常规打样层数集合内。`, [`layers=${b.layers}`], '确认层叠设置。'));
  }
  return out;
}

/** 数据完整性：采集为空时明确报告，避免"假通过" */
export function ruleDataPresence(snap) {
  const out = [];
  if (!(snap.components ?? []).length) {
    out.push(finding('data/no-components', 'error', 'bom', '未采集到任何元件',
      '工程为空或采集失败；审查结论不可信，须先修复采集。', ['components.length=0'],
      '确认工程已打开且原理图非空，检查 collect 日志。'));
  }
  return out;
}

export const ALL_RULES = [
  ruleDataPresence, ruleMissingFootprint, ruleMissingValue, ruleDesignators,
  ruleDecoupling, ruleErc, ruleDrc, ruleBoard,
];

/**
 * 运行全部规则，按严重级别稳定排序。
 * @param {import('../schema.js').ProjectSnapshot} snap
 * @param {Function[]} [rules]
 * @returns {import('../schema.js').Finding[]}
 */
export function runRules(snap, rules = ALL_RULES) {
  const found = rules.flatMap((r) => r(snap));
  return found.sort((a, b) =>
    (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
}