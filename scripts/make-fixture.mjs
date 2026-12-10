// 夹具工程生成脚本（分阶段执行，状态存 .tmp/fixture-state.json）
// 用法：node scripts/make-fixture.mjs <stage>
//   stage=a      创建工程+原理图+搜索器件（幂等）
//   stage=b      放置元件 + 回读引脚几何
//   stage=c      布线/网络旗标 + 植入缺陷 + 落盘 + 原始网表/BOM 样本
//   stage=clean  关闭本脚本创建的会话
// 需要：V4.1.70+ 客户端（半离线/离线），在允许子进程的环境运行。
import fs from 'node:fs';
import { detect } from '../src/detect.js';
import { runCli, assertOk } from '../src/cli.js';

const STATE_FILE = new URL('../.tmp/fixture-state.json', import.meta.url);
const stage = process.argv[2] ?? 'a';
const loadState = () => fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
const saveState = (s) => { fs.mkdirSync(new URL('../.tmp/', import.meta.url), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); };

const { evaluation } = await detect({ timeoutMs: 120_000 });
if (evaluation.status !== 'ok') { console.error('探测未通过：', evaluation.problems); process.exit(1); }
const exe = evaluation.executable;
console.log('客户端：', evaluation.version, exe);
const state = loadState();

const invoke = async (code, args = {}, timeoutMs = 120_000) => {
  const cliArgs = ['invoke', '--session', state.sessionId, '--code', code, '--timeout', String(timeoutMs)];
  if (Object.keys(args).length) cliArgs.push('--args', JSON.stringify(args));
  const env = await runCli(exe, cliArgs, { timeoutMs: timeoutMs + 30_000 });
  return assertOk(env, 'invoke');
};

/** 确保会话可用：失效则用工程路径重开，并重新激活图页、核对身份三元组 */
async function ensureSession() {
  const list = assertOk(await runCli(exe, ['session', 'list'], { timeoutMs: 60_000 }), 'session list');
  const sessions = Array.isArray(list) ? list : [];
  const alive = state.sessionId && sessions.some((s) => s.sessionId === state.sessionId && s.status !== 'closed');
  if (!alive) {
    if (!state.projectPath) throw new Error('会话失效且无工程路径，无法恢复');
    const opened = assertOk(await runCli(exe, ['open', '--path', state.projectPath, '--headless', 'true'], { timeoutMs: 180_000 }), 'open(path)');
    state.sessionId = opened.sessionId;
    saveState(state);
    console.log('会话已恢复：', state.sessionId);
  }
  if (state.projectUuid) {
    // 核对身份三元组并激活图页（画布 API 前置条件）
    const ident = await invoke(`
if (!(await eda.dmt_Project.waitForReady(__CLI__.args.uuid))) throw new Error('工程树未就绪');
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
const sch = schs.find(s => s.name === __CLI__.args.schName) ?? schs[0];
if (!sch) throw new Error('工程内无原理图');
const page = sch.page[0];
const tabId = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId))) throw new Error('图页未就绪');
return { schName: sch.name, pageName: page.name, pageUuid: page.uuid, tabId, allSchematics: schs.map(s => s.name) };
`, { uuid: state.projectUuid, schName: state.schName });
    Object.assign(state, ident);
    saveState(state);
    console.log('身份核对：', JSON.stringify(ident));
  }
}

if (stage === 'a') {
  if (!state.sessionId) {
    const opened = assertOk(await runCli(exe, ['open', '--headless', 'true'], { timeoutMs: 120_000 }), 'open');
    state.sessionId = opened.sessionId;
    saveState(state);
  }
  console.log('sessionId:', state.sessionId);

  if (!state.projectUuid) {
    const created = await invoke(`
const ts = Date.now();
const name = 'review-fixture-' + ts;
const uuid = await eda.dmt_Project.createProject('板鉴夹具_' + ts, name, undefined, undefined, '板鉴测试夹具（含植入缺陷）', undefined, 'eprj3');
if (!uuid) throw new Error('createProject 失败');
if (!(await eda.dmt_Project.openProject(uuid))) throw new Error('openProject 失败');
if (!(await eda.dmt_Project.waitForReady(uuid))) throw new Error('工程树未就绪');
const schUuid = await eda.dmt_Schematic.createSchematic();
if (!schUuid) throw new Error('createSchematic 失败');
if (!(await eda.dmt_Project.waitForReady(uuid))) throw new Error('工程树未就绪(2)');
const info = await eda.dmt_Schematic.getSchematicInfo(schUuid);
const pageUuid = info.page[0].uuid;
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId))) throw new Error('图页未就绪');
const proj = await eda.dmt_Project.getProjectInfo(uuid);
const paths = await eda.sys_FileSystem.getProjectsPaths();
return { projectUuid: uuid, projectName: name, schName: info.name, pageName: info.page[0].name, pageUuid, tabId, friendlyName: proj.friendlyName, paths };
`);
    Object.assign(state, created);
    // 推导 .eprj3 路径（文件夹以友好名命名）
    const root = (created.paths ?? [])[0] ?? 'C:/Users/mecal/Documents/LCEDA-Pro/projects';
    state.projectPath = `${root}/${created.friendlyName}/${created.friendlyName}.eprj3`;
    saveState(state);
    console.log('工程：', JSON.stringify(created, null, 2));
  } else {
    console.log('工程已存在，跳过创建：', state.projectName);
    await ensureSession();
  }

  if (!state.devices) {
    const found = await invoke(`
const words = ['NE555', '10k 0603', '100nF 0603'];
const out = [];
for (const wd of words) {
  const r = await eda.lib_Device.search(wd, undefined, undefined, undefined, 3, 1);
  const devices = (Array.isArray(r) ? r : []).map(d => ({
    uuid: d.uuid, name: d.name, libraryUuid: d.libraryUuid,
    supplierId: d.supplierId, footprintName: d.footprintName,
  }));
  out.push({ wd, devices });
}
return out;
`);
    state.devices = found;
    saveState(state);
    console.log('器件搜索：', JSON.stringify(found, null, 2));
  }
}

if (stage === 'b') {
  await ensureSession();
  const pick = (wd) => {
    const g = state.devices.find((x) => x.wd === wd);
    if (!g?.devices?.length) throw new Error('无器件候选：' + wd);
    return g.devices[0];
  };
  const placed = await invoke(`
const id = { projectId: __CLI__.args.projectUuid, schematicName: __CLI__.args.schName, pageName: __CLI__.args.pageName };
const comps = __CLI__.args.comps;
const out = [];
for (const c of comps) {
  const res = await eda.sch_SourcePrimitiveComponent.add({
    ...id, libraryUuid: c.libraryUuid, name: c.name, x: c.x, y: c.y, designator: c.designator,
  });
  if (!res.ok) throw new Error(c.designator + ': ' + res.error.code + ' ' + res.error.message);
  out.push({ designator: c.designator, addResult: res.value });
}
const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId: id.projectId });
if (!persisted.ok) throw new Error('persist: ' + persisted.error.code);
// 回读引脚几何（用 add 返回的图元 ID）
const geo = [];
for (const o of out) {
  const pid = o.addResult?.primitiveId ?? o.addResult?.id ?? o.addResult;
  const g = await eda.sch_SourcePin.getGeometry({ ...id, primitiveId: String(pid) });
  geo.push({ designator: o.designator, primitiveId: pid, ok: g.ok, value: g.ok ? g.value : g.error });
}
return { placed: out, geo };
`, {
    projectUuid: state.projectUuid, schName: state.schName, pageName: state.pageName,
    comps: [
      { ...pick('NE555'), designator: 'U1', x: 0, y: 0 },
      { ...pick('10k 0603'), designator: 'R1', x: 600, y: 0 },
      { ...pick('100nF 0603'), designator: 'C1', x: 1200, y: 0 },
      { ...pick('10k 0603'), designator: 'R2', x: 1800, y: 0 },
    ],
  });
  state.placed = placed;
  saveState(state);
  console.log('放置与几何：', JSON.stringify(placed, null, 2));
}

if (stage === 'fix') {
  // 模糊搜索选错了 R1/R2/C1（排阻/大薄膜电容），用 LCSC 精确编号重选
  await ensureSession();
  const fixed = await invoke(`
const id = { projectId: __CLI__.args.projectUuid, schematicName: __CLI__.args.schName, pageName: __CLI__.args.pageName };
// 1. 精确取器件
const r = await eda.lib_Device.getByLcscIds('C25804');   // 10kΩ ±1% 0603
if (!r) throw new Error('C25804 未命中');
let c = await eda.lib_Device.getByLcscIds('C14663');     // 100nF 0603
if (!c) c = await eda.lib_Device.getByLcscIds('C1523');  // 备选 100nF
if (!c) throw new Error('100nF 器件未命中');
// 2. 删除错选元件
for (const pid of __CLI__.args.removeIds) {
  const res = await eda.sch_SourcePrimitiveComponent.remove({ ...id, primitiveId: pid });
  if (!res.ok) throw new Error('remove ' + pid + ': ' + res.error.code + ' ' + res.error.message);
}
// 3. 重新放置
const comps = [
  { libraryUuid: r.libraryUuid, name: r.name, designator: 'R1', x: 600, y: 0 },
  { libraryUuid: c.libraryUuid, name: c.name, designator: 'C1', x: 1200, y: 0 },
  { libraryUuid: r.libraryUuid, name: r.name, designator: 'R2', x: 1800, y: 0 },
];
const out = [];
for (const cp of comps) {
  const res = await eda.sch_SourcePrimitiveComponent.add({ ...id, ...cp });
  if (!res.ok) throw new Error(cp.designator + ': ' + res.error.code + ' ' + res.error.message);
  out.push({ designator: cp.designator, addResult: res.value, device: cp.name });
}
const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId: id.projectId });
if (!persisted.ok) throw new Error('persist: ' + persisted.error.code);
const geo = [];
for (const o of out) {
  const g = await eda.sch_SourcePin.getGeometry({ ...id, primitiveId: o.addResult.primitiveId });
  geo.push({ designator: o.designator, ok: g.ok, pins: g.ok ? g.value.map(p => ({ pinNumber: p.pinNumber, x: p.x, y: p.y, side: p.side })) : g.error });
}
return { devices: { R: r.name, C: c.name }, placed: out, geo };
`, {
    projectUuid: state.projectUuid, schName: state.schName, pageName: state.pageName,
    removeIds: ['23236ff785bee06a', '56c840ddeecad0d0', '0c20d1cfa1badf5f'],
  });
  // 合并：保留 U1，替换 R1/C1/R2
  state.placed.placed = state.placed.placed.filter((p) => p.designator === 'U1').concat(fixed.placed);
  state.placed.geo = state.placed.geo.filter((g) => g.designator === 'U1').concat(fixed.geo);
  state.fixedDevices = fixed.devices;
  saveState(state);
  console.log('修正放置：', JSON.stringify(fixed, null, 2));
}

if (stage === 'c') {
  await ensureSession();
  const rDev = state.devices.find((x) => x.wd === '10k 0603'); // 仅用于取 libraryUuid（实际用精确器件名）
  const result = await invoke(`
const id = { projectId: __CLI__.args.projectUuid, schematicName: __CLI__.args.schName, pageName: __CLI__.args.pageName };
const log = [];
const wire = async (line, net) => {
  const res = await eda.sch_SourcePrimitiveWire.add({ ...id, line, ...(net ? { net } : {}) });
  if (!res.ok) throw new Error('wire: ' + res.error.code + ' ' + res.error.message);
  log.push({ wire: res.value });
  return res.value;
};
const flag = async (type, net, x, y) => {
  const res = await eda.sch_SourcePrimitiveComponent.addNetFlag({ ...id, type, net, x, y });
  if (!res.ok) throw new Error('flag ' + net + ': ' + res.error.code + ' ' + res.error.message);
  const pid = res.value.primitiveId;
  const g = await eda.sch_SourcePin.getGeometry({ ...id, primitiveId: pid });
  if (!g.ok || !g.value.length) throw new Error('flag geometry ' + net);
  log.push({ flag: net, pin: g.value[0] });
  return { x: g.value[0].x, y: g.value[0].y };
};
// VCC：U1.8 → 旗标；R1.2 → 旗标；C1.1 → 汇入 VCC 干线
const v1 = await flag('Power', 'VCC', 200, 60);
await wire([[50, 20], [200, 20], [v1.x, v1.y]]);
const v2 = await flag('Power', 'VCC', 700, 40);
await wire([[620, 0], [700, 0], [v2.x, v2.y]]);
await wire([[1180, 0], [1100, 0], [1100, 20], [200, 20]]);
// GND：U1.1 → 旗标；C1.2 → 旗标
const g1 = await flag('Ground', 'GND', -150, 60);
await wire([[-60, 20], [-150, 20], [g1.x, g1.y]]);
const g2 = await flag('Ground', 'GND', 1300, 40);
await wire([[1220, 0], [1300, 0], [g2.x, g2.y]]);
// 3V3：U1.4(RESET) → 旗标（无去耦电容 → 植入 design/missing-decoupling）
const p1 = await flag('Power', '3V3', -150, -50);
await wire([[-60, -10], [-150, -10], [p1.x, p1.y]]);
// R1.1 → U1.7(DISCH)：自动网络
await wire([[580, 0], [500, 0], [500, 10], [50, 10]]);
// R2 悬空（植入 CHECKFLOATPIN）
// 缺陷1：清空 R2 的 Value（整表提交，剔除保留键）
const RESERVED = ['Symbol','SymbolName','Device','DeviceName','Devices','Footprint','FootprintName','Footprints','Unique ID'];
const r2 = await eda.sch_SourcePrimitiveComponent.get({ ...id, primitiveId: __CLI__.args.r2pid });
if (!r2.ok) throw new Error('get R2: ' + r2.error.code);
const props = { ...(r2.value.properties ?? {}) };
for (const k of RESERVED) delete props[k];
props['Value'] = '';
const up = await eda.sch_SourcePrimitiveComponent.update({ ...id, primitiveId: __CLI__.args.r2pid, properties: props });
if (!up.ok) throw new Error('update R2: ' + up.error.code + ' ' + up.error.message);
// 缺陷2：新增 R3（悬空 → 追加 CHECKFLOATPIN）。
// 注：重复位号无法经稳定 Source API 植入（update 返回 DUPLICATE_DESIGNATOR，
// 客户端强制位号唯一）；bom/duplicate-designator 规则改由单测合成数据覆盖。
const r3 = await eda.sch_SourcePrimitiveComponent.add({ ...id, libraryUuid: __CLI__.args.rLib, name: __CLI__.args.rName, x: 2400, y: 0, designator: 'R3' });
if (!r3.ok) throw new Error('add R3: ' + r3.error.code);
// 落盘 + 画布一致性
const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId: id.projectId });
if (!persisted.ok) throw new Error('persist: ' + persisted.error.code);
const consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 });
// 原始样本：网表 / BOM / ERC
const netlistText = await eda.sch_Netlist.getNetlist('JLCEDA');
const bomFile = await eda.sch_ManufactureData.getBomFile('fixture-bom', 'csv');
let bomCsv = null;
if (bomFile) bomCsv = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('read')); r.readAsText(bomFile); });
const erc = await eda.sch_Drc.check(true, false, true);
return { log, consistent, netlistText, bomCsv, erc, r3pid: r3.value.primitiveId };
`, {
    projectUuid: state.projectUuid, schName: state.schName, pageName: state.pageName,
    r2pid: state.placed.placed.find((p) => p.designator === 'R2').addResult.primitiveId,
    rLib: '0819f05c4eef4c71ace90d822a990e87', rName: '0603WAF1002T5E',
  }, 240_000);
  state.stageC = { r3pid: result.r3pid, consistent: result.consistent, ercCount: Array.isArray(result.erc) ? result.erc.length : result.erc };
  saveState(state);
  fs.writeFileSync(new URL('../.tmp/fixture-netlist.json', import.meta.url), result.netlistText ?? 'null');
  fs.writeFileSync(new URL('../.tmp/fixture-bom.csv', import.meta.url), result.bomCsv ?? '');
  fs.writeFileSync(new URL('../.tmp/fixture-erc.json', import.meta.url), JSON.stringify(result.erc, null, 2));
  console.log('布线日志：', JSON.stringify(result.log, null, 2));
  console.log('ERC 条目数：', state.stageC.ercCount, '一致性：', JSON.stringify(result.consistent));
  console.log('样本已写入 .tmp/fixture-netlist.json / fixture-bom.csv / fixture-erc.json');
}

if (stage === 'dump') {
  // 只读采集当前夹具工程的原始样本（不写入），用于核对 collect 映射
  await ensureSession();
  const result = await invoke(`
const id = { projectId: __CLI__.args.projectUuid, schematicName: __CLI__.args.schName, pageName: __CLI__.args.pageName };
const persisted = await eda.sch_SourceDocument.waitForPersistReady({ projectId: id.projectId });
const consistent = await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 });
const netlistText = await eda.sch_Netlist.getNetlist('JLCEDA');
const protelText = await eda.sch_Netlist.getNetlist('Protel2');
const bomFile = await eda.sch_ManufactureData.getBomFile('fixture-bom', 'csv');
let bomCsv = null;
if (bomFile) bomCsv = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('read')); r.readAsText(bomFile); });
const erc = await eda.sch_Drc.check(true, false, true);
return { persisted, consistent, netlistText, protelText, bomCsv, erc };
`, { projectUuid: state.projectUuid, schName: state.schName, pageName: state.pageName }, 180_000);
  fs.writeFileSync(new URL('../.tmp/fixture-netlist.json', import.meta.url), result.netlistText ?? 'null');
  fs.writeFileSync(new URL('../.tmp/fixture-protel.txt', import.meta.url), result.protelText ?? '');
  fs.writeFileSync(new URL('../.tmp/fixture-bom.csv', import.meta.url), result.bomCsv ?? '');
  fs.writeFileSync(new URL('../.tmp/fixture-erc.json', import.meta.url), JSON.stringify(result.erc, null, 2));
  console.log('落盘：', JSON.stringify(result.persisted), '一致性：', JSON.stringify(result.consistent));
  console.log('ERC 条目数：', Array.isArray(result.erc) ? result.erc.length : result.erc);
  console.log('样本已写入 .tmp/fixture-netlist.json / fixture-protel.txt / fixture-bom.csv / fixture-erc.json');
}

if (stage === 'clean') {
  if (state.sessionId) {
    assertOk(await runCli(exe, ['session', 'close', '--session', state.sessionId, '--destroy'], { timeoutMs: 60_000 }), 'close');
    console.log('会话已关闭：', state.sessionId);
  }
}