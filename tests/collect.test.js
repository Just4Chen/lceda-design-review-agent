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

test('bomToComponents: 中英文表头别名映射', () => {
  const csv = '位号,值,封装,制造商编号\nR1,10k,R0603,ABC123\nU1,NE555,DIP-8,\n';
  const comps = bomToComponents(csv);
  assert.equal(comps.length, 2);
  assert.deepEqual(comps[0], { designator: 'R1', value: '10k', footprint: 'R0603', manufacturerPart: 'ABC123' });
  assert.equal(comps[1].footprint, 'DIP-8');
  assert.equal(bomToComponents('无关列\nx').length, 0);
});

test('netlistToParts: components[].pins → 网络分组', () => {
  const json = JSON.stringify({
    components: [
      { designator: 'U1', value: 'NE555', footprint: 'DIP-8', pins: [{ pin: '8', net: 'VCC' }, { pin: '1', net: 'GND' }] },
      { designator: 'C1', value: '100nF', pins: [{ pin: '1', net: 'VCC' }, { pin: '2', net: 'GND' }] },
    ],
  });
  const { components, nets } = netlistToParts(json);
  assert.equal(components.length, 2);
  const vcc = nets.find((n) => n.name === 'VCC');
  assert.equal(vcc.pins.length, 2);
  assert.ok(vcc.pins.some((p) => p.designator === 'C1'));
});

test('collectSnapshot: 注入 fake run 全流程合并（网表为主、BOM 补属性）', async () => {
  const responses = {
    meta: { project: { uuid: 'p1', name: 'demo' }, schematics: [{ name: 'S1', pages: ['P1'] }], version: '4.1.128' },
    netlist: { text: JSON.stringify({ components: [{ designator: 'R1', pins: [{ pin: '1', net: 'VCC' }] }] }) },
    bom: { csv: '位号,值,封装\nR1,10k,R0603\n' },
    erc: { consistent: { ok: true }, items: [{ type: 'warn', rule: 'ATTRMATCHCODE', primitives: [1] }] },
    drc: { tree: [{ ruleName: 'clearance', explanation: 'x', errorType: 'error' }] },
  };
  const fakeRun = async (_exe, args) => {
    const code = args[args.indexOf('--code') + 1];
    const name = code.includes('getBomFile') ? 'bom'
      : code.includes('getNetlist') ? 'netlist'
      : code.includes('sch_Drc') ? 'erc'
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