// 规则引擎单元测试：植入缺陷的归一化快照 → 命中断言
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRules, ruleDecoupling, ruleBoard } from '../src/rules/index.js';
import { emptySnapshot, classifyNet, componentKind, resetFindingSeq } from '../src/schema.js';

/** 健康快照基线 */
function healthySnapshot() {
  return {
    ...emptySnapshot('healthy-board'),
    components: [
      { designator: 'U1', value: 'NE555', footprint: 'DIP-8' },
      { designator: 'R1', value: '10k', footprint: 'R0603' },
      { designator: 'C1', value: '100nF', footprint: 'C0603' },
      { designator: 'C2', value: '10uF', footprint: 'C0805' },
    ],
    nets: [
      { name: 'VCC', pins: [{ designator: 'U1', pin: '8' }, { designator: 'C1', pin: '1' }, { designator: 'R1', pin: '1' }] },
      { name: 'GND', pins: [{ designator: 'U1', pin: '1' }, { designator: 'C1', pin: '2' }, { designator: 'C2', pin: '2' }] },
    ],
    board: { layers: 2, widthMm: 50, heightMm: 40, hasOutline: true },
  };
}

test('健康快照：无 error/warning 发现项', () => {
  resetFindingSeq();
  const findings = runRules(healthySnapshot());
  assert.deepEqual(findings.filter((f) => f.severity !== 'info'), []);
});

test('植入缺陷快照：全部命中且分类正确', () => {
  resetFindingSeq();
  const snap = healthySnapshot();
  // 植入缺陷
  snap.components.push({ designator: 'R2', value: '', footprint: '' });        // 缺值+缺封装
  snap.components.push({ designator: 'U2', value: 'ESP32', footprint: 'QFN-48' }); // 电源无去耦
  snap.components.push({ designator: 'R1', value: '4.7k', footprint: 'R0603' });   // 位号重复
  snap.components.push({ designator: 'C?', value: '1uF', footprint: 'C0603' });    // 未分配位号
  snap.nets.push({ name: '3V3', pins: [{ designator: 'U2', pin: '1' }] });
  snap.erc.push({ severity: 'error', message: '引脚未连接', location: 'SCH1/P1' });
  snap.drc.push({ severity: 'error', message: '间距违规 0.1mm < 0.2mm', location: 'PCB1' });
  snap.board.hasOutline = false;

  const findings = runRules(snap);
  const byRule = (id) => findings.filter((f) => f.ruleId === id);
  assert.equal(byRule('bom/missing-footprint').length, 1);
  assert.equal(byRule('bom/missing-value').length, 1);
  assert.equal(byRule('bom/duplicate-designator').length, 1);
  assert.equal(byRule('bom/missing-designator').length, 1);
  assert.equal(byRule('design/missing-decoupling').length, 1);
  assert.equal(byRule('erc/report').length, 1);
  assert.equal(byRule('drc/report').length, 1);
  assert.equal(byRule('dfm/no-outline').length, 1);
  // 排序：error 全部在 warning 前
  const sev = findings.map((f) => f.severity);
  const lastError = sev.lastIndexOf('error');
  const firstWarning = sev.indexOf('warning');
  assert.ok(firstWarning === -1 || lastError < firstWarning);
  // 证据可核验
  const dec = byRule('design/missing-decoupling')[0];
  assert.ok(dec.evidence.includes('net=3V3'));
  assert.ok(dec.evidence.includes('U2.1'));
});

test('空工程：明确报告数据缺失而非假通过', () => {
  resetFindingSeq();
  const findings = runRules(emptySnapshot('empty'));
  assert.ok(findings.some((f) => f.ruleId === 'data/no-components' && f.severity === 'error'));
});

test('去耦规则：显式 kind 覆盖名称启发式；有电容则不报', () => {
  resetFindingSeq();
  const snap = healthySnapshot();
  snap.nets.push({ name: 'NET001', kind: 'power', pins: [{ designator: 'U1', pin: '4' }] });
  assert.equal(ruleDecoupling(snap).length, 1);
  snap.nets[2].pins.push({ designator: 'C2', pin: '1' });
  assert.equal(ruleDecoupling(snap).length, 0);
});

test('板级规则：超尺寸/非法层数告警', () => {
  resetFindingSeq();
  const b1 = ruleBoard({ board: { widthMm: 600, heightMm: 400, hasOutline: true, layers: 2 } });
  assert.ok(b1.some((f) => f.ruleId === 'dfm/oversize'));
  const b2 = ruleBoard({ board: { widthMm: 50, heightMm: 40, hasOutline: true, layers: 3 } });
  assert.ok(b2.some((f) => f.ruleId === 'dfm/odd-layers'));
});

test('网络分类与元件类别启发式', () => {
  assert.equal(classifyNet({ name: '3V3' }), 'power');
  assert.equal(classifyNet({ name: '+5V' }), 'power');
  assert.equal(classifyNet({ name: 'AGND' }), 'ground');
  assert.equal(classifyNet({ name: 'SPI_MOSI' }), 'signal');
  assert.equal(classifyNet({ name: 'X', kind: 'power' }), 'power');
  assert.equal(componentKind('U3'), 'ic');
  assert.equal(componentKind('C12'), 'capacitor');
  assert.equal(componentKind('FB1'), 'inductor');
  assert.equal(componentKind('LED1'), 'diode');
});