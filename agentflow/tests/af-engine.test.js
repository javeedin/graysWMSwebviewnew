// node agentflow/tests/af-engine.test.js — the Agent Flow engine without the app (fake adapters)
'use strict';
const AFC = require('../af-catalog.js');
const AFE = require('../af-engine.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) pass++; else { fail++; console.log('  ✗ ' + name); } }
function eq(a, b, name) { const s = JSON.stringify(a), t = JSON.stringify(b); ok(s === t, name + (s === t ? '' : ' — got ' + s + ', want ' + t)); }
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// helpers to build flows
let k = 0;
function N(type, cfg, extra) { const n = AFC.newNode(type, 0, 0); n.id = (extra && extra.id) || type + (++k); Object.assign(n.config, cfg || {}); if (extra && extra.settings) Object.assign(n.settings, extra.settings); if (extra && extra.title) n.title = extra.title; return n; }
function E(from, to, branch) { return { id: 'e' + (++k), from: from.id, to: to.id, branch: branch || 'out' }; }
function flow(nodes, edges) { return { nodes, edges }; }
const quiet = { ai: async (r) => ({ text: 'ok', cost: 0.001 }) };

test('render: paths, case-insensitive keys, filters, unknown kept', () => {
    const ctx = { rows: [{ NAME: "O'Neil", AMT: '12.5' }, { NAME: 'Bo', AMT: 3 }], x: 5, list: ['a', "b'c"], obj: { a: { b: [1, 2] } } };
    eq(AFE.render('{rows[0].name}', ctx), "O'Neil", 'case-insensitive key');
    eq(AFE.render('{rows.length} rows', ctx), '2 rows', 'length');
    eq(AFE.render('WHERE n = {rows[0].NAME|sql}', ctx), "WHERE n = 'O''Neil'", 'sql filter doubles quotes');
    eq(AFE.render('IN ({list|csv})', ctx), "IN ('a', 'b''c')", 'csv filter');
    eq(AFE.render('{rows|sum:AMT}', ctx), '15.5', 'sum');
    eq(AFE.render('{missing}', ctx), '{missing}', 'unknown stays');
    eq(AFE.render('{missing|default:none}', ctx), 'none', 'default filter');
    eq(AFE.render('{{x}}', ctx), '5', 'double braces');
    eq(AFE.render('{"a": 1}', ctx), '{"a": 1}', 'JSON untouched');
    eq(AFE.renderValue('{rows}', ctx).length, 2, 'renderValue keeps a list');
    eq(AFE.renderValue('{obj.a.b[1]}', ctx), 2, 'renderValue nested');
    ok(AFE.render('{rows|table}', ctx).indexOf('| NAME | AMT |') === 0, 'markdown table');
    ok(AFE.render('{rows|htmltable}', ctx).indexOf('<table') === 0, 'html table');
});

test('rules: operators and combine', () => {
    const ctx = { n: '10', s: 'FAILED', arr: [1, 2, 3], empty: '' };
    ok(AFE.evalRules({ combine: 'and', rules: [{ left: '{n}', op: 'gt', right: '9' }] }, ctx), 'numeric gt (10 > 9, not text order)');
    ok(AFE.evalRules({ rules: [{ left: '{s}', op: 'eq', right: 'failed' }] }, ctx), 'eq ignores case');
    ok(AFE.evalRules({ rules: [{ left: '{arr}', op: 'lenGt', right: '2' }] }, ctx), 'count >');
    ok(AFE.evalRules({ rules: [{ left: '{empty}', op: 'empty' }] }, ctx), 'empty');
    ok(AFE.evalRules({ combine: 'or', rules: [{ left: '{s}', op: 'eq', right: 'x' }, { left: '{s}', op: 'in', right: 'OK,FAILED' }] }, ctx), 'or + in');
    ok(!AFE.evalRules({ combine: 'and', rules: [{ left: '{s}', op: 'eq', right: 'x' }, { left: '{s}', op: 'in', right: 'OK,FAILED' }] }, ctx), 'and false');
    eq(AFE.rulesText({ rules: [{ left: '{n}', op: 'gt', right: '9' }] }), 'n > 9', 'rules text');
});

test('schedules: next run and description', () => {
    const from = new Date(2026, 10, 24, 8, 10); // Tue 24 Nov 2026 08:10
    let d = AFE.sched.next({ mode: 'daily', time: '07:00' }, from);
    eq([d.getDate(), d.getHours(), d.getMinutes()], [25, 7, 0], 'daily 07:00 → tomorrow');
    d = AFE.sched.next({ mode: 'daily', time: '07:00', days: [1] }, from);
    eq([d.getDay(), d.getDate()], [1, 30], 'Mondays only → Mon 30 Nov');
    d = AFE.sched.next({ mode: 'interval', every: 30 }, from);
    eq([d.getHours(), d.getMinutes()], [8, 30], 'every 30 min');
    d = AFE.sched.next({ mode: 'interval', every: 15, from: '09:00', to: '17:00' }, from);
    eq([d.getHours(), d.getMinutes()], [9, 0], 'window start');
    d = AFE.sched.next({ mode: 'hourly', minute: 5 }, from);
    eq([d.getHours(), d.getMinutes()], [9, 5], 'hourly at :05');
    d = AFE.sched.next({ mode: 'monthly', dom: 'L', time: '18:00' }, from);
    eq([d.getMonth(), d.getDate(), d.getHours()], [10, 30, 18], 'last day of the month');
    d = AFE.sched.next({ mode: 'cron', cron: '0 7 * * 1-5' }, new Date(2026, 10, 27, 9, 0)); // Fri 9:00
    eq([d.getDay(), d.getHours()], [1, 7], 'cron weekdays 07:00 → Monday');
    d = AFE.sched.next({ mode: 'cron', cron: '*/20 * * * *' }, from);
    eq(d.getMinutes(), 20, 'cron */20');
    eq(AFE.sched.describe({ mode: 'daily', time: '07:00', days: [1, 2, 3, 4, 5] }), 'Mon–Fri at 07:00', 'describe');
    eq(AFE.sched.upcoming({ mode: 'interval', every: 60 }, from, 3).length, 3, 'upcoming');
    let threw = false; try { AFE.parseCron('bad'); } catch (e) { threw = true; } ok(threw, 'bad cron rejected');
});

test('normalize: old flow format and AI shorthand', () => {
    const old = { nodes: [{ id: 'n1', type: 'start', x: 80, y: 80, config: { inputs: [{ key: 'topic' }] } }, { id: 'n2', type: 'condition', x: 80, y: 200, config: { expr: 'topic.length > 3' } }, { id: 'n3', type: 'approve', x: 80, y: 300, config: { message: 'ok?' } }, { id: 'n4', type: 'end', x: 80, y: 400, config: {} }],
        edges: [{ id: 'e1', from: 'n1', to: 'n2' }, { id: 'e2', from: 'n2', to: 'n3', branch: 'true' }, { id: 'e3', from: 'n3', to: 'n4', branch: 'out' }] };
    const f = AFE.normalize(old);
    eq(f.nodes[1].config.mode, 'js', 'old condition expr → JS mode');
    eq(f.edges[2].branch, 'approved', 'old approval "out" → approved');
    const ai = AFE.normalize({ nodes: [{ id: 'a', type: 'start' }, { id: 'b', type: 'if', config: { rules: { rules: [{ left: '{x}', op: 'gt', right: '1' }] } } }, { id: 'c', type: 'llm', config: { prompt: 'hi' } }, { id: 'd', type: 'switch', config: { value: '{s}', cases: ['A', 'B'] } }, { id: 'e', type: 'end' }],
        edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', branch: 'yes' }, { from: 'b', to: 'e', branch: 'No' }, { from: 'c', to: 'd' }, { from: 'd', to: 'e', branch: 'B' }] });
    eq(ai.nodes.map(n => n.type), ['start', 'condition', 'agent', 'switch', 'end'], 'aliases');
    eq(ai.edges.map(e => e.branch), ['out', 'true', 'false', 'out', 'c:c2'], 'yes/no and case names → ports');
    ok(ai.nodes.every(n => isFinite(n.x) && isFinite(n.y)), 'laid out when positions are missing');
});

test('layout: left to right, Yes above No', () => {
    const s = N('start'), c = N('condition'), a = N('log'), b = N('log'), e = N('end');
    const f = flow([s, c, a, b, e], [E(s, c), E(c, a, 'true'), E(c, b, 'false'), E(a, e), E(b, e)]);
    AFE.layout(f);
    ok(s.x < c.x && c.x < a.x && a.x < e.x, 'columns grow to the right');
    ok(a.y < b.y, 'Yes branch above No branch');
    eq(a.x, b.x, 'branches in one column');
});

test('validate: errors and warnings', () => {
    const s = N('start'), q = N('query', { sql: 'DELETE FROM x' }), lone = N('log'), l = N('loop', { list: '{rows}' });
    const issues = AFE.validate(flow([s, q, lone, l], [E(s, q), E(q, l)]));
    ok(issues.some(i => i.level === 'error' && /SELECT/.test(i.msg)), 'write SQL in a read node');
    ok(issues.some(i => i.node === lone.id && /not connected/.test(i.msg)), 'unreachable node');
    ok(issues.some(i => i.node === l.id && /each/.test(i.msg)), 'loop without each');
    ok(AFE.validate(flow([N('log')], [])).some(i => /Start/.test(i.msg)), 'no start');
    ok(AFE.readOnly("SELECT 'delete' FROM dual") && !AFE.readOnly('SELECT 1 FROM dual; DROP TABLE x') && !AFE.readOnly('SELECT dbms_random.value FROM dual'), 'readOnly');
});

test('execute: if / else with rules, end output', async () => {
    const s = N('start', { inputs: [{ key: 'qty', type: 'number', default: '5' }] }), c = N('condition', { rules: { combine: 'and', rules: [{ left: '{qty}', op: 'gt', right: '10' }] } });
    const big = N('setvar', { assignments: [{ key: 'size', value: 'big' }] }), small = N('setvar', { assignments: [{ key: 'size', value: 'small {qty}' }] }), e = N('end', { output: '{size}' });
    const f = flow([s, c, big, small, e], [E(s, c), E(c, big, 'true'), E(c, small, 'false'), E(big, e), E(small, e)]);
    let r = await AFE.execute(f, { inputs: { qty: 50 }, adapters: quiet });
    eq([r.status, r.output], ['ok', 'big'], 'Yes road');
    r = await AFE.execute(f, { adapters: quiet });
    eq([r.status, r.output], ['ok', 'small 5'], 'No road with the default input');
    eq(r.trace.map(t => t.status), ['ok', 'ok', 'ok', 'ok'], 'trace');
});

test('execute: switch, AI router, extract, transform, guard', async () => {
    const s = N('start'), q = N('query', { sql: 'SELECT 1 FROM dual', outputVar: 'rows' });
    const t = N('transform', { input: '{rows}', op: 'group', by: 'STATUS', agg: 'count', outputVar: 'g' });
    const sw = N('switch', { value: '{g[0].STATUS}', cases: [{ id: 'f', name: 'Failed', value: 'FAILED' }, { id: 'o', name: 'OK', value: 'SUCCESS' }] });
    const router = N('classify', { text: 'the crate arrived broken', categories: [{ id: 'cmp', name: 'Complaint' }, { id: 'q', name: 'Question' }], outputVar: 'route' });
    const ex = N('extract', { text: 'Total 1,250.50 on 3 Dec 2026', fields: [{ key: 'amount', type: 'number' }, { key: 'date', type: 'date' }], outputVar: 'x' });
    const gd = N('guard', { value: '{x.amount}', checks: ['number', 'range'], min: '1', max: '1000' });
    const e1 = N('end', { output: 'pass' }), e2 = N('end', { output: '{$check.failed}' }), eo = N('end', { output: 'other' });
    const f = flow([s, q, t, sw, router, ex, gd, e1, e2, eo], [E(s, q), E(q, t), E(t, sw), E(sw, router, 'c:f'), E(sw, eo, 'default'), E(router, ex, 'c:cmp'), E(router, eo, 'other'), E(ex, gd), E(gd, e1, 'pass'), E(gd, e2, 'fail')]);
    const ad = {
        sql: async () => [{ STATUS: 'FAILED' }, { STATUS: 'FAILED' }, { STATUS: 'SUCCESS' }],
        ai: async (r) => r.purpose === 'router' ? { text: '{"category":"complaint","reason":"broken"}' } : { text: '```json\n{"amount":"1,250.50","date":"2026-12-03"}\n```' }
    };
    const r = await AFE.execute(f, { adapters: ad });
    eq(r.ctx.g[0], { STATUS: 'FAILED', COUNT: 2, ROWS: 2 }, 'group & count, biggest first');
    eq(r.ctx.route.category, 'Complaint', 'router matches without case');
    eq(r.ctx.x, { amount: 1250.5, date: '2026-12-03' }, 'extract coerces types');
    eq([r.status, r.output], ['ok', ['is outside 1–1000']], 'guard fail road');
});

test('execute: for each with collect, parallel, fan-out', async () => {
    const s = N('start'), l = N('loop', { list: '{items}', itemVar: 'it', collect: '{sq}', collectVar: 'out' });
    const body = N('code', { code: 'return vars.it * vars.it;', outputVar: 'sq' });
    const p = N('parallel'), a = N('setvar', { assignments: [{ key: 'a', value: 'A' }] }), b = N('setvar', { assignments: [{ key: 'b', value: 'B' }] });
    const fan1 = N('setvar', { assignments: [{ key: 'f1', value: '1' }] }), fan2 = N('setvar', { assignments: [{ key: 'f2', value: '{f1}2' }] });
    const e = N('end', { output: '{out|join:-} {a}{b}' });
    fan1.y = 0; fan2.y = 100;
    const f = flow([s, l, body, p, a, b, fan1, fan2, e], [E(s, l), E(l, body, 'each'), E(l, p, 'done'), E(p, a, 'branches'), E(p, b, 'branches'), E(p, fan1, 'done'), E(p, fan2, 'done'), E(fan2, e)]);
    const r = await AFE.execute(f, { inputs: { items: [1, 2, 3] }, adapters: { js: async (code, vars) => new Function('vars', code)(vars) } });
    eq(r.ctx.out, [1, 4, 9], 'collected');
    eq([r.ctx.a, r.ctx.b], ['A', 'B'], 'both parallel branches ran');
    eq(r.ctx.f2, '12', 'fan-out runs in order (top first)');
    eq(r.output, '1-4-9 AB', 'end output');
});

test('execute: retries, error port, continue, stop', async () => {
    let calls = 0;
    const s = N('start'), h = N('http', { url: 'https://x' }, { settings: { retries: 2, retryWait: 0.001, onError: 'branch' } });
    const okN = N('end', { output: 'ok' }), errN = N('end', { output: 'err: {$error}' });
    const f = flow([s, h, okN, errN], [E(s, h), E(h, okN), E(h, errN, 'error')]);
    let r = await AFE.execute(f, { adapters: { http: async () => { calls++; throw new Error('down'); } } });
    eq([calls, r.output], [3, 'err: down'], '1 try + 2 retries, then the error port');
    calls = 0;
    r = await AFE.execute(f, { adapters: { http: async () => { if (++calls < 2) throw new Error('blip'); return { status: 200, json: { a: 1 } }; } } });
    eq([calls, r.output, r.ctx.response], [2, 'ok', { a: 1 }], 'recovered on retry');
    h.settings = { onError: 'stop' };
    r = await AFE.execute(f, { adapters: { http: async () => { throw new Error('boom'); } } });
    eq([r.status, r.error, r.failedNode], ['failed', 'boom', h.id], 'stop fails the run');
    h.settings = { onError: 'continue' };
    r = await AFE.execute(f, { adapters: { http: async () => { throw new Error('boom'); } } });
    eq([r.status, r.output], ['ok', 'ok'], 'continue');
    h.settings = { timeout: 0.05 };
    r = await AFE.execute(f, { adapters: { http: () => new Promise(res => setTimeout(() => res({ status: 200 }), 500)) } });
    ok(r.status === 'failed' && /time limit/.test(r.error), 'node time limit');
});

test('execute: approval in a loop, resumed on another PC (frames)', async () => {
    const s = N('start'), l = N('loop', { list: '{orders}', itemVar: 'o', collect: '{o}:{$decision.decision}', collectVar: 'done' });
    const ap = N('approve', { title: 'Send {o}?' }), sent = N('setvar', { assignments: [{ key: 'last', value: '{o}' }] });
    const e = N('end', { output: '{done|join:,}' });
    const f = flow([s, l, ap, sent, e], [E(s, l), E(l, ap, 'each'), E(ap, sent, 'approved'), E(l, e, 'done')]);
    // run 1: the first approval is answered at once; the second "waits" → the page closes (detach) with a snapshot
    let saved = null, n = 0;
    const r1 = await AFE.execute(f, { inputs: { orders: ['A', 'B', 'C'] }, adapters: { human: async (task, snap) => { if (++n === 1) return { decision: 'approved', by: 'ana' }; saved = snap; throw { detach: true, waiting: task }; } } });
    eq(r1.status, 'waiting', 'run 1 stops while waiting');
    eq([saved.node, saved.frames.length, saved.frames[0].i], [ap.id, 1, 1], 'snapshot: the approval node, inside the loop at item 2');
    // run 2 on another PC: B is rejected, C approved
    const r2 = await AFE.execute(f, { resume: { ctx: saved.ctx, node: saved.node, frames: saved.frames, decision: { decision: 'rejected', by: 'bob' } }, adapters: { human: async () => ({ decision: 'approved', by: 'cy' }) } });
    eq([r2.status, r2.output], ['ok', 'A:approved,B:rejected,C:approved'], 'loop carried on after the resume');
    eq(r2.ctx.last, 'C', 'approved road ran for C');
});

test('execute: write with approval, rejected → fails; sub-flow; agent with tools', async () => {
    const s = N('start'), w = N('write', { sql: "UPDATE t SET a = {v|sql}", approve: true });
    const f = flow([s, w], [E(s, w)]);
    let ran = null;
    let r = await AFE.execute(f, { inputs: { v: "x'y" }, adapters: { human: async (t) => ({ decision: 'rejected', by: 'ana', comment: 'not today' }), write: async (q) => { ran = q; return { rowsAffected: 1 }; } } });
    eq([r.status, ran], ['failed', null], 'rejected write never runs');
    ok(/not today/.test(r.error), 'the reason is in the error');
    r = await AFE.execute(f, { inputs: { v: "x'y" }, adapters: { human: async () => ({ decision: 'approved' }), write: async (q) => { ran = q; return { rowsAffected: 1 }; } } });
    eq(ran, "UPDATE t SET a = 'x''y'", 'approved write runs with a safe literal');

    const sub = N('subflow', { flow: 'child', inputs: [{ key: 'n', value: '{v}' }], outputVar: 'res' }), e = N('end', { output: '{res.total}' });
    r = await AFE.execute(flow([s, sub, e], [E(s, sub), E(sub, e)]), { inputs: { v: 4 }, adapters: { subflow: async (key, inputs) => ({ status: 'ok', output: { total: inputs.n * 10 } }) } });
    eq(r.output, 40, 'sub-flow output');

    const ag = N('agent', { prompt: 'How many failed?', tools: ['sql'], maxSteps: 3, outputVar: 'ans' });
    let turn = 0;
    r = await AFE.execute(flow([s, ag], [E(s, ag)]), { adapters: {
        ai: async (req) => { turn++; return turn === 1 ? { text: '{"thought":"count","tool":"sql","input":"SELECT COUNT(*) N FROM wms_mra_interface_status"}', cost: 0.01 } : { text: '{"final":"There are ' + JSON.parse(req.messages[2].content.split('\n')[1])[0].N + ' failures."}', cost: 0.01 }; },
        sql: async () => [{ N: 7 }] } });
    eq([r.ctx.ans, turn], ['There are 7 failures.', 2], 'agent used the tool then answered');
    ok(Math.abs(r.cost - 0.02) < 1e-9, 'AI cost added up');
    eq(r.trace[1].sub.length, 1, 'tool steps kept in the trace');
});

test('execute: cancel, python wrap / parse, md2html, upstream vars', async () => {
    let stop = false;
    const s = N('start'), w = N('wait', { seconds: 5 }), e = N('end');
    setTimeout(() => { stop = true; }, 50);
    const r = await AFE.execute(flow([s, w, e], [E(s, w), E(w, e)]), { isCancelled: () => stop });
    eq(r.status, 'cancelled', 'cancel during a wait');
    const code = AFE.pythonWrap('result = {"n": len(vars["rows"])}');
    ok(code.indexOf('vars = _af_json.loads') > 0 && code.indexOf('__AF_RESULT__') > 0, 'python wrapper');
    eq(AFE.pythonParse('hello\n\n__AF_RESULT__{"n": 3}\n'), { result: { n: 3 }, stdout: 'hello\n' }, 'python result parsed');
    const h = AFE.md2html('# Title\n- **a**\n- b\n\n| x | y |\n|---|---|\n| 1 | 2 |');
    ok(h.indexOf('<h2') >= 0 && h.indexOf('<b>a</b>') > 0 && h.indexOf('<table') > 0, 'markdown → html');
    const q = N('query', { outputVar: 'rows' }), l = N('loop', { itemVar: 'it' }), lg = N('log');
    const vars = AFE.upstreamVars(flow([s, q, l, lg], [E(s, q), E(q, l), E(l, lg, 'each')]), lg.id, { rows: [{ ORDER_NUMBER: 1 }] }).map(v => v.v);
    ok(vars.indexOf('rows') >= 0 && vars.indexOf('it') >= 0 && vars.indexOf('rows[0].ORDER_NUMBER') >= 0 && vars.indexOf('$today') >= 0, 'variables a node can use');
});

test('catalog: every type has a default, ports and fields', () => {
    Object.keys(AFC.TYPES).forEach(t => {
        const n = AFC.newNode(t, 0, 0);
        ok(Array.isArray(AFC.ports(n)), t + ' ports');
        ok(typeof AFC.TYPES[t].summary(n.config, AFE) === 'string', t + ' summary');
        ok(AFC.TYPES[t].ai && AFC.TYPES[t].group, t + ' ai text + group');
    });
    const c = AFC.newNode('condition'); c.settings.onError = 'branch';
    eq(AFC.ports(c).map(p => p.id), ['true', 'false', 'error'], 'error port added');
    ok(AFC.aiCatalog().split('\n').length === Object.keys(AFC.TYPES).length, 'AI catalogue lists every type');
});

test('md2html: code fences, quotes, rules, task lists (formatted output)', () => {
    const h = AFE.md2html('Intro\n```python\nprint("<b>")\n**not bold**\n```\n> a quote\n> line 2\n\n---\n- [ ] todo\n- [x] done\n* * *\nEnd');
    ok(/<pre[^>]*><code>print\(&quot;&lt;b&gt;&quot;\)\n\*\*not bold\*\*<\/code><\/pre>/.test(h), 'fence kept as written, escaped, not read as Markdown');
    ok(/<blockquote[^>]*>a quote<br>line 2<\/blockquote>/.test(h), 'consecutive > lines = one quote');
    eq((h.match(/<hr/g) || []).length, 2, '--- and * * * are rules');
    ok(h.indexOf('☐ todo') > 0 && h.indexOf('☑ done') > 0, 'task list boxes');
    ok(/<p[^>]*>End<\/p>/.test(h), 'text after the blocks still a paragraph');
    const u = AFE.md2html('```\nnever closed\n# still code');
    ok(u.indexOf('# still code') > 0 && u.indexOf('<h2') < 0, 'an unclosed fence runs to the end');
});

test('store: text literals fit the column in BYTES (ORA-12899 on a 1,000-character description with dashes)', () => {
    const vm = require('vm'), fs = require('fs'), path = require('path');
    const box = { window: { AFH: {}, AFE: AFE } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../af-store.js'), 'utf8'), box);
    const S = box.window.AFS;
    eq(S.utf8Len('abc'), 3, 'ASCII = 1 byte');
    eq(S.utf8Len('é—€😀'), 2 + 3 + 3 + 4, 'é 2, em dash 3, euro 3, emoji 4');
    const desc = ('Checks the MRA tries — every 30 min · alerts Teams. ').repeat(30).slice(0, 1000);
    ok(desc.length === 1000 && S.utf8Len(desc) > 1000, 'the case: 1,000 characters, ' + S.utf8Len(desc) + ' bytes');
    const lit = S.lit(desc, 1000), inner = lit.slice(1, -1).replace(/''/g, "'");
    ok(S.utf8Len(inner) <= 1000, 'literal fits 1,000 bytes: ' + S.utf8Len(inner));
    ok(inner.endsWith('\u2026') && desc.indexOf(inner.slice(0, -1)) === 0, 'cut at a character boundary, … at the end');
    const emo = S.fit('ab😀😀😀', 9);
    ok(S.utf8Len(emo) <= 9 && !/[\ud800-\udbff]$/.test(emo.slice(0, -1)), 'never splits an emoji: ' + JSON.stringify(emo));
    eq(S.lit('short — fine', 1000), "'short — fine'", 'short text unchanged');
    eq(S.lit("O'Neil", 200), "'O''Neil'", 'quotes doubled');
    eq(S.fit('x'.repeat(10), 4), 'x\u2026', 'tiny column: one char + …');
});

test('MRA interface node: orders from rows, switch, approval, all done / some failed, safety limit', async () => {
    eq(AFE.mraOrders([{ ORDER_NUMBER: '78326003965', X: 1 }, { order_number: 78326003970 }, { ORDER_NUMBER: '78326003965' }]), ['78326003965', '78326003970'], 'rows → unique order numbers (any case, numbers too)');
    eq(AFE.mraOrders('78326003965, 78326003970\n78326003971;x y'), ['78326003965', '78326003970', '78326003971', 'x', 'y'], 'text split by commas / new lines / spaces');
    eq(AFE.mraOrders([{ TRX: 'S2V-1' }], 'trx'), ['S2V-1'], 'own column');
    eq(AFE.mraOrders([{ A: 'no order' }, { __cut: 5 }]), [], 'rows without an order number give none');
    eq(AFE.mraOrders("1'; DROP TABLE x--"), ['1\'', 'DROP', 'TABLE', 'x--'].filter(o => /^[A-Za-z0-9\-_/]{1,40}$/.test(o)), 'only safe tokens');
    ok(AFE.placeholderUrl('https://REPLACE-ME/wms/mra/interface') && AFE.placeholderUrl('https://example.com/x') && !AFE.placeholderUrl('https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/x'), 'placeholder addresses spotted');

    const calls = [], logs = [];
    const mra = async (req, onP) => {
        calls.push(req);
        const results = req.orders.map(o => ({ order: o, status: o.endsWith('0') ? 'FAILED' : o.endsWith('1') ? 'ALREADY_DONE' : 'INTERFACED', irn: o.endsWith('5') ? 'IRN' + o : null, message: o.endsWith('0') ? 'BRN missing' : 'ok' }));
        results.forEach((r, i) => onP && onP({ kind: 'done', i, order: r.order, status: r.status, irn: r.irn, message: r.message }));
        return { ok: true, instance: req.instance, total: results.length, interfaced: results.filter(r => r.status === 'INTERFACED').length, already: results.filter(r => r.status === 'ALREADY_DONE').length, failed: results.filter(r => r.status === 'FAILED').length, notSent: 0, results };
    };
    const s = N('start'), q = N('setvar', { assignments: [{ key: 'rows', value: '{in}' }] });
    const m = N('mra', { orders: '{rows}', approve: false, instance: 'LOGIN', tripId: '{trip}' }), ok1 = N('end', { output: 'ALL {mra.interfaced}' }), bad = N('end', { output: 'FAILED {mra.failedOrders|csv}' });
    const f = flow([s, q, m, ok1, bad], [E(s, q), E(q, m), E(m, ok1, 'out'), E(m, bad, 'failed')]);
    let r = await AFE.execute(f, { inputs: { in: [{ ORDER_NUMBER: '78326003965' }, { ORDER_NUMBER: '78326003971' }], trip: 8223 }, pod: 'TEST', adapters: { mra, mraSwitch: async () => 'Y' }, onEvent: (e) => { if (e.type === 'log') logs.push(e.level + ' ' + e.text); } });
    eq([r.status, r.output], ['ok', 'ALL 1'], 'all interfaced / already done → the "all done" road');
    eq([calls[0].instance, calls[0].tripId, calls[0].orders], ['TEST', '8223', ['78326003965', '78326003971']], 'instance = the login pod, trip and orders handed to the app');
    ok(logs.some(l => /^ok 78326003965 → INTERFACED · IRN IRN78326003965/.test(l)) && logs.some(l => /ALREADY_DONE/.test(l)), 'one green log line per order with the IRN');

    r = await AFE.execute(f, { inputs: { in: '78326003965, 78326003970' }, adapters: { mra, mraSwitch: async () => 'Y' } });
    eq([r.status, r.output], ['ok', "FAILED '78326003970'"], 'a failed order → the "some failed" road with failedOrders');

    const f2 = flow([s, q, m, ok1], [E(s, q), E(q, m), E(m, ok1, 'out')]);
    r = await AFE.execute(f2, { inputs: { in: '78326003970' }, adapters: { mra, mraSwitch: async () => 'Y' } });
    ok(r.status === 'failed' && /1 of 1 order\(s\) not interfaced: 78326003970 \(BRN missing\)/.test(r.error), 'failed road not connected → the node fails with the reason: ' + r.error);

    calls.length = 0;
    r = await AFE.execute(f, { inputs: { in: '78326003965' }, adapters: { mra, mraSwitch: async () => 'N' } });
    ok(r.status === 'failed' && /switched OFF/.test(r.error) && calls.length === 0, 'switch OFF → nothing sent');
    const mOff = N('mra', { orders: '{rows}', approve: false, respectSwitch: false });
    r = await AFE.execute(flow([s, q, mOff], [E(s, q), E(q, mOff)]), { inputs: { in: '78326003965' }, adapters: { mra, mraSwitch: async () => 'N' } });
    eq([r.status, calls.length], ['ok', 1], 'switch ignored when the node says so');

    calls.length = 0;
    const mAp = N('mra', { orders: '{rows}', approve: true, instance: 'PROD' });
    let asked = null;
    r = await AFE.execute(flow([s, q, mAp], [E(s, q), E(q, mAp)]), { inputs: { in: '78326003965' }, adapters: { mra, human: async (t) => { asked = t; return { decision: 'rejected', by: 'ana' }; } } });
    ok(r.status === 'failed' && calls.length === 0 && /Send 1 order\(s\) to MRA \(PROD\)/.test(asked.title) && /78326003965/.test(asked.message), 'approval asked with the list; rejected → nothing sent');
    r = await AFE.execute(flow([s, q, mAp], [E(s, q), E(q, mAp)]), { inputs: { in: '78326003965' }, adapters: { mra, human: async () => ({ decision: 'approved', by: 'ana' }) } });
    eq([r.status, calls.length, calls[0].approval], ['ok', 1, 'PERSON'], 'approved → sent, audited as approved by a person');

    const mBig = N('mra', { orders: '{rows}', approve: false, maxOrders: 2 });
    r = await AFE.execute(flow([s, q, mBig], [E(s, q), E(q, mBig)]), { inputs: { in: '1,2,3' }, adapters: { mra } });
    ok(r.status === 'failed' && /safety limit of 2/.test(r.error), 'more orders than the limit → refused');
    r = await AFE.execute(flow([s, q, mBig], [E(s, q), E(q, mBig)]), { inputs: { in: [] }, adapters: { mra } });
    eq(r.status, 'ok', 'no orders → nothing sent, the run carries on');
    r = await AFE.execute(flow([s, q, mBig], [E(s, q), E(q, mBig)]), { inputs: { in: '1' }, adapters: {} });
    ok(r.status === 'failed' && /needs the Gray/.test(r.error), 'outside the app: says it needs the app');

    const h = N('http', { method: 'POST', url: 'https://REPLACE-ME/wms/mra/interface' }, { title: 'Call MRA interface' });
    const iss = AFE.validate(flow([s, h], [E(s, h)])).filter(i => i.node === h.id);
    ok(iss.some(i => i.level === 'error' && /placeholder/.test(i.msg) && /MRA interface node/.test(i.msg)), 'validate: placeholder address flagged, MRA node suggested');
    const n2 = AFE.normalize({ nodes: [{ id: 's', type: 'start' }, { id: 'm', type: 'mra_interface', config: { orders: '{x}' } }, { id: 'a', type: 'end' }, { id: 'b', type: 'end' }], edges: [{ from: 's', to: 'm' }, { from: 'm', to: 'a', branch: 'success' }, { from: 'm', to: 'b', branch: 'failed' }] });
    eq([n2.nodes[1].type, n2.edges.map(e => e.branch).join(',')], ['mra', 'out,out,failed'], 'AI output: mra_interface type + success / failed roads');
});

test('templates: every starter flow is valid, laid out left to right', () => {
    global.window = global;
    require('../af-templates.js');
    const T = global.AF_TEMPLATES;
    ok(T.length >= 8, 'eight templates');
    T.forEach(t => {
        const f = AFE.normalize(JSON.parse(JSON.stringify(t.def)));
        eq(f.edges.length, t.def.edges.length, t.id + ': every connection kept');
        const errs = AFE.validate(f).filter(i => i.level === 'error');
        eq(errs.map(i => i.msg), [], t.id + ': no errors');
        const start = f.nodes.find(n => n.type === 'start');
        ok(f.nodes.every(n => n.x >= start.x), t.id + ': start is left-most');
        if (t.sched) ok(AFE.sched.next(t.sched, new Date(2026, 10, 24, 6, 0)) instanceof Date, t.id + ': schedule runs');
    });
    const tri = AFE.normalize(T.find(t => t.id === 'triage').def);
    ok(tri.edges.some(e => e.branch === 'c:cmp') && tri.edges.some(e => e.branch === 'other'), 'router roads by category name');
    const fc = AFE.normalize(T.find(t => t.id === 'fusion-check').def);
    ok(fc.edges.some(e => e.branch === 'error'), 'error road kept when the node routes errors');
});

(async () => {
    for (const [name, fn] of tests) {
        try { await fn(); } catch (e) { fail++; console.log('  ✗ ' + name + ' threw: ' + (e && e.stack || e)); }
    }
    console.log('Agent Flow engine: ' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})();
