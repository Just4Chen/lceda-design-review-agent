// T2 缺陷审查测试：用真实采集夹具（tests/fixtures/）跑完整审查流水线。
// 默认离线路径（无需客户端），保证评委可复现。运行：npm run test:t2
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { snapshotFromCaptured } from '../src/collect.js';
import { runRules } from '../src/rules/index.js';
import { buildReport, renderMarkdown } from '../src/report.js';
import { resetFindingSeq } from '../src/schema.js';

const FIX = new URL('./fixtures/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, FIX), 'utf8');

function loadFixture() {
  return snapshotFromCaptured({
    netlistText: read('fixture-netlist.json'),
    bomText: read('fixture-bom.tsv'),
    ercItems: JSON.parse(read('fixture-erc.json')),
    project: { name: '板鉴夹具_1796881064380' },
    client: { version: '4.1.128' },
    schematics: [{ name: 'Schematic1', pages: ['P1'] }],
  });
}

test('T2.1 快照组装：真实网表/BOM 映射正确', () => {
  const { snapshot, errors } = loadFixture();
  assert.deepEqual(errors, []);
  assert.equal(snapshot.components.length, 5);
  const byDes = Object.fromEntries(snapshot.components.map((c) => [c.designator, c]));
  assert.equal(byDes.R1.value, '10kΩ');
  assert.equal(byDes.C1.value, '100nF');
  assert.equal(byDes.R2.value, ''); // 植入缺值缺陷保留
  assert.equal(byDes.U1.footprint, 'SOP-8_L5.0-W4.0-P1.27-LS6.0-BL');
  // 网络由 pinInfoMap 聚合
  assert.ok(snapshot.nets.some((n) => n.name === 'VCC'));
  assert.ok(snapshot.nets.some((n) => n.name === '3V3'));
  assert.ok(snapshot.nets.some((n) => n.name === 'GND'));
});

test('T2.2 植入缺陷全部命中', () => {
  resetFindingSeq();
  const { snapshot } = loadFixture();
  const findings = runRules(snapshot);
  const byRule = (id) => findings.filter((f) => f.ruleId === id);

  // 缺值（R2）
  const mv = byRule('bom/missing-value');
  assert.equal(mv.length, 1);
  assert.match(mv[0].title, /R2/);
  assert.equal(mv[0].severity, 'error');

  // 3V3 无去耦（植入）
  const dec = byRule('design/missing-decoupling');
  assert.ok(dec.some((f) => /3V3/.test(f.title)), '应命中 3V3 无去耦');

  // ERC 忠实映射（18 项），含悬空引脚
  const erc = byRule('erc/report');
  assert.equal(erc.length, 18);
  assert.ok(erc.some((f) => /CHECKFLOATPIN/.test(f.detail + f.evidence.join(' '))), '应含 CHECKFLOATPIN');
});

test('T2.3 关键项无误报：封装/位号齐全则不报', () => {
  resetFindingSeq();
  const { snapshot } = loadFixture();
  const findings = runRules(snapshot);
  // 所有元件都有封装与位号 → 不应误报
  assert.equal(findings.filter((f) => f.ruleId === 'bom/missing-footprint').length, 0);
  assert.equal(findings.filter((f) => f.ruleId === 'bom/missing-designator').length, 0);
  assert.equal(findings.filter((f) => f.ruleId === 'data/no-components').length, 0);
});

test('T2.4 报告生成：verdict=fail，Markdown/JSON 完整可核验', () => {
  resetFindingSeq();
  const { snapshot } = loadFixture();
  const findings = runRules(snapshot);
  const report = buildReport(snapshot, findings, { generatedAt: '2026-12-10T00:00:00Z' });
  assert.equal(report.verdict, 'fail');
  assert.equal(report.summary.bySeverity.error >= 1, true);
  // JSON 往返一致
  assert.deepEqual(JSON.parse(JSON.stringify(report)).summary, report.summary);
  const md = renderMarkdown(report);
  assert.match(md, /板鉴夹具/);
  assert.match(md, /R2 缺少值/);
  assert.match(md, /#嘉立创EDA AI生态热身赛/);
  // 每个发现项可追溯（id + 证据）
  for (const f of report.findings) {
    assert.ok(f.id && f.ruleId);
    assert.ok(Array.isArray(f.evidence));
  }
});

test('T2.5 真实连通性问题捕获：C1 未并入 VCC（T 型 junction）', () => {
  resetFindingSeq();
  const { snapshot } = loadFixture();
  // C1 落在 $1N3 而非 VCC，VCC 网络无电容 → 工具正确报告 VCC 无去耦
  const vcc = snapshot.nets.find((n) => n.name === 'VCC');
  assert.ok(!vcc.pins.some((p) => p.designator === 'C1'), 'C1 不应在 VCC（真实布线缺陷）');
  const findings = runRules(snapshot);
  assert.ok(findings.some((f) => f.ruleId === 'design/missing-decoupling' && /VCC/.test(f.title)),
    '工具应捕获 VCC 无去耦（真实连通性问题）');
});