// collect 模块单元测试（注入 fake run，无需客户端）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapErc, flattenDrc, mapDrc, parseCsv, bomToComponents, netlistToParts, collectSnapshot,
} from '../src/collect.js';

test('mapErc: warn→warning，error/fatalError→error，字符串兜底', () => {
  const r = mapErc([
    { type: 'warn', rule: 'ATTRMATCHCODE', primitives: [1, 2] },
    { type: 'error', rule: 'CHECKFLOATPIN', primitives: [1], net: 'NET1' },
    { type: 'fatalError', rule: 'REPEATREFDES', primitives: [] },
    'raw message',
  ]);
  assert.equal(r[0].severity, 'warning');
  assert.equal(r[1].severity, 'error');
  assert.match(r[1].message, /NET1/);
  assert.equal(r[2].severity, 'error');
  assert.equal(r[3].message, 'raw message');
});

test('flattenDrc: 分组树扁平化，保留违规字段', () => {
  const tree = [
    { category: '间距', children: [{ ruleName: 'clearance', explanation: '间距违规', errorType: 'error', position: { x: 10, y: 20 } }] },
    { ruleName: 'silk', explanation: '丝印重叠', errorType: 'warning' },
    '纯文本错误',
  ];
  const flat = flattenDrc(tree);
  assert.equal(flat.length, 3);
  assert.equal(flat[0].ruleName, 'clearance');
  const mapped = mapDrc(flat);
  assert.equal(mapped[0].severity, 'error');
  assert.equal(mapped[0].location, '(10,20)mil');
  assert.equal(mapped[1].severity, 'warning');
});

test('parseCsv: 引号/转义/逗号/CRLF', () => {
  const rows = parseCsv('a,b\r\n"x,1","he said ""hi"""\r\n');
  assert.deepEqual(rows, [['a', 'b'], ['x,1', 'he said "hi"']]);
});

test('bomToComponents: 中英文表头别名映射（逗号 CSV）', () => {
  const csv = '位号,值,封装,制造商编号\nR1,10k,R0603,ABC123\nU1,NE555,DIP-8,\n';
  const comps = bomToComponents(csv);
  assert.equal(comps.length, 2);
  assert.deepEqual(comps[0], { designator: 'R1', value: '10k', footprint: 'R0603', manufacturerPart: 'ABC123' });
  assert.equal(comps[1].footprint, 'DIP-8');
  assert.equal(bomToComponents('无关列\nx').length, 0);
});

test('bomToComponents: 真实 TSV + 分组位号展开（R1,R3 → 两个元件）', () => {
  const tsv = 'No.\tQuantity\tComment\tDesignator\tFootprint\tValue\tManufacturer Part\n'
    + '1\t1\tCC0603\tC1\tC0603\t100nF\tCC0603KRX7R9BB104\n'
    + '2\t2\t10kΩ\tR1,R3\tR0603\t10kΩ\t0603WAF1002T5E\n'
    + '3\t1\t0603WAF\tR2\tR0603\t\t0603WAF1002T5E\n';
  const comps = bomToComponents(tsv);
  assert.equal(comps.length, 4); // C1 + R1 + R3 + R2
  const r1 = comps.find((c) => c.designator === 'R1');
  const r3 = comps.find((c) => c.designator === 'R3');
  assert.equal(r1.value, '10kΩ');
  assert.equal(r3.value, '10kΩ'); // 分组展开后各自继承值
  const r2 = comps.find((c) => c.designator === 'R2');
  assert.equal(r2.value, ''); // 缺值缺陷保留
});

test('netlistToParts: 真实 JLCEDA 结构（对象键 components + pinInfoMap）', () => {
  const json = JSON.stringify({
    version: '2.0.0',
    components: {
      gge1: { props: { Designator: 'U1', FootprintName: 'SOP-8', 'Manufacturer Part': 'NE555' },
        pinInfoMap: { 8: { number: '8', net: 'VCC' }, 1: { number: '1', net: 'GND' }, 2: { number: '2', net: '' } } },
      gge5: { props: { Designator: 'C1', Value: '100nF', FootprintName: 'C0603' },
        pinInfoMap: { 1: { number: '1', net: 'VCC' }, 2: { number: '2', net: 'GND' } } },
    },
  });
  const { components, nets } = netlistToParts(json);
  assert.equal(components.length, 2);
  assert.equal(components[0].footprint, 'SOP-8'); // 用 FootprintName 而非 uuid
  const vcc = nets.find((n) => n.name === 'VCC');
  assert.equal(vcc.pins.length, 2);
  assert.ok(vcc.pins.some((p) => p.designator === 'C1'));
  // 空 net 引脚不计入网络
  assert.ok(!nets.some((n) => n.name === ''));
});

test('collectSnapshot: 注入 fake run 全流程合并（多原理图迭代、网表为主、BOM 补属性）', async () => {
  const nlText = JSON.stringify({ components: { gge1: { props: { Designator: 'R1', Value: '10k', FootprintName: 'R0603' }, pinInfoMap: { 1: { number: '1', net: 'VCC' } } } } });
  const responses = {
    meta: { project: { uuid: 'p1', name: 'demo' }, schematics: [{ name: 'S1', pages: ['P1'] }], version: '4.1.128' },
    schematics: { results: [{ schName: 'S1', pageName: 'P1', consistent: { ok: true }, netlistText: nlText, erc: [{ type: 'warn', rule: 'ATTRMATCHCODE', primitives: [1] }] }] },
    bom: { csv: '位号,值,封装\nR1,10k,R0603\n' },
    drc: { tree: [{ ruleName: 'clearance', explanation: 'x', errorType: 'error' }] },
    activate_pcb: { activated: true, pcbName: 'PCB1' },
  };
  const fakeRun = async (_exe, args) => {
    const code = args[args.indexOf('--code') + 1];
    const name = code.includes('getBomFile') ? 'bom'
      : code.includes('getAllSchematicsInfo') && code.includes('getNetlist') ? 'schematics'
      : code.includes('getAllPcbsInfo') ? 'activate_pcb'
      : code.includes('pcb_Drc') ? 'drc' : 'meta';
    return { ok: true, value: responses[name] };
  };
  const { snapshot, errors } = await collectSnapshot('exe', 'sid', { run: fakeRun });
  assert.equal(errors.length, 0);
  assert.equal(snapshot.project.name, 'demo');
  assert.equal(snapshot.components[0].value, '10k');
  assert.equal(snapshot.components[0].footprint, 'R0603');
  assert.equal(snapshot.nets[0].name, 'VCC');
  assert.equal(snapshot.erc[0].severity, 'warning');
  assert.equal(snapshot.drc[0].severity, 'error');
});

test('mergeNetlistParts: 跨原理图元件去重、网络合并', async () => {
  const { mergeNetlistParts } = await import('../src/collect.js');
  const merged = mergeNetlistParts([
    { components: [{ designator: 'R1', value: '10k' }], nets: [{ name: 'VCC', pins: [{ designator: 'R1', pin: '1' }] }] },
    { components: [{ designator: 'R1', value: '10k' }, { designator: 'C1', value: '100nF' }], nets: [{ name: 'VCC', pins: [{ designator: 'C1', pin: '1' }] }] },
  ]);
  assert.equal(merged.components.length, 2); // R1 去重
  const vcc = merged.nets.find((n) => n.name === 'VCC');
  assert.equal(vcc.pins.length, 2); // R1.1 + C1.1 合并
});

test('collectSnapshot: 单步失败不中断，错误如实记录', async () => {
  const fakeRun = async (_exe, args) => {
    const code = args[args.indexOf('--code') + 1];
    if (code.includes('getBomFile')) return { ok: false, error: { code: 'EXECUTION_ERROR', message: 'boom' } };
    if (code.includes('getCurrentProjectInfo')) return { ok: true, value: { project: { name: 'x' }, schematics: [], version: '4.1.128' } };
    return { ok: true, value: {} };
  };
  const { snapshot, errors } = await collectSnapshot('exe', 'sid', { run: fakeRun });
  assert.ok(errors.some((e) => /bom/.test(e) && /boom/.test(e)));
  assert.equal(snapshot.project.name, 'x');
});