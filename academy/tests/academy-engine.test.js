/* Fusion Academy · engine + content checks (node academy/tests/academy-engine.test.js, run in CI).
 * Loads the engine and every content file the page loads, then checks the content is consistent (ACE.validate),
 * every lab / check / trace query is read-only and fully parameterised, and the engine and simulators compute right. */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
global.window = global;
const dir = path.join(__dirname, '..');
require(path.join(dir, 'academy-engine.js'));
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="(content\/[^"]+)"/g)].map(m => m[1]);
assert.ok(scripts.length >= 9, 'index.html loads the content files');
scripts.forEach(s => require(path.join(dir, s)));
const A = global.ACADEMY, E = global.ACE;
let n = 0;
function t(name, fn) { try { fn(); n++; } catch (e) { console.error('FAIL ' + name + ': ' + e.message); process.exitCode = 1; } }

t('six courses in order', () => {
    assert.deepStrictEqual(A.courses.map(c => c.id), ['pdh', 'inv', 'po', 'cst', 'sco', 'scfo']);
    A.courses.forEach(c => { assert.ok(c.lessons.length >= 3, c.id + ' has lessons'); assert.ok(c.scenario && c.scenario.steps.length >= 3, c.id + ' has a scenario'); });
});
t('content is consistent', () => { const errs = E.validate(A); assert.deepStrictEqual(errs, []); });
t('every lesson is substantial', () => {
    A.courses.forEach(c => c.lessons.forEach(l => {
        assert.ok(E.plain(l.body).length > 1200, l.id + ' body is long enough');
        assert.ok((l.quiz || []).length >= 4, l.id + ' has 4+ questions');
        assert.ok((l.pitfalls || []).length >= 2, l.id + ' has 2+ exceptions');
        assert.ok((l.labs || []).length >= 2, l.id + ' has 2+ labs');
        assert.ok((l.cards || []).length >= 4, l.id + ' has 4+ flashcards');
        assert.ok((l.tables || []).length >= 3, l.id + ' names 3+ tables');
    }));
});
t('every glossary term used in a lesson is defined', () => {
    const keys = Object.keys(A.glossaryTerms).map(k => k.toLowerCase());
    A.courses.forEach(c => c.lessons.forEach(l => String(l.body).replace(/\{\{g:([^}|]+)/g, (m, k) => { assert.ok(keys.includes(k.trim().toLowerCase()), l.id + ' uses undefined term ' + k); return m; })));
});
t('every scenario step has exactly one right choice and feedback', () => {
    A.courses.forEach(c => c.scenario.steps.forEach((s, i) => {
        assert.strictEqual(s.choices.filter(x => x.ok).length, 1, c.id + ' scenario step ' + i);
        s.choices.forEach(x => assert.ok(x.t && x.fb, c.id + ' scenario step ' + i + ' feedback'));
    }));
});
t('quiz answers are spread (not always the same option)', () => {
    const counts = {}; E.pool(A.courses).forEach(q => { counts[q.a] = (counts[q.a] || 0) + 1; });
    assert.ok(Object.keys(counts).length >= 3, 'answers use at least 3 positions');
});
t('maps reference lanes and lessons that exist, and edges join steps', () => {
    A.maps.forEach(m => { const ids = m.steps.map(s => s.id); (m.edges || []).forEach(e => { assert.ok(ids.includes(e[0]) && ids.includes(e[1]), m.id + ' edge ' + e.join('→')); }); if (m.trace) assert.ok(A.traces.some(x => x.id === m.trace), m.id + ' trace ' + m.trace); });
});
t('line map: every lesson is a station, every line runs through its own lessons', () => {
    const ids = []; A.courses.forEach(c => c.lessons.forEach(l => ids.push(l.id)));
    ids.forEach(id => assert.ok(A.lineMap.stations[id], 'station for ' + id));
    A.courses.forEach(c => c.lessons.forEach(l => assert.ok(A.lineMap.lines[c.id].includes(l.id), c.id + ' line passes ' + l.id)));
});

// ── engine ──
t('markdown is escaped and renders the supported markup', () => {
    const h = E.md('## Head\nText with **bold**, `code` and <script>x</script> and {{t:egp_system_items_b}}.\n\n> [!WARN] Careful\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- one\n- two\n\n```sql\nSELECT 1 FROM dual\n```');
    assert.ok(h.includes('<h2 id="s-head">Head</h2>'));
    assert.ok(h.includes('<b>bold</b>') && h.includes('<code>code</code>'));
    assert.ok(!h.includes('<script>') && h.includes('&lt;script&gt;'));
    assert.ok(h.includes('data-t="EGP_SYSTEM_ITEMS_B"'));
    assert.ok(h.includes('class="callout warn"') && h.includes('<table class="mdt">') && h.includes('<ul><li>one</li>'));
    assert.ok(h.includes('class="sqlblk"') && h.includes('Run on my pod'));
});
t('read-only guard', () => {
    assert.ok(E.readOnly('SELECT * FROM dual').ok);
    assert.ok(E.readOnly('with x as (select 1 a from dual) select * from x').ok);
    assert.ok(E.readOnly("SELECT 'delete me' AS t FROM dual").ok, 'words inside strings are fine');
    assert.ok(!E.readOnly('DELETE FROM x').ok);
    assert.ok(!E.readOnly('SELECT 1 FROM dual; DROP TABLE x').ok);
    assert.ok(!E.readOnly('SELECT dbms_random.value FROM dual').ok);
    assert.ok(!E.readOnly('BEGIN NULL; END;').ok);
});
t('placeholders', () => {
    const f = E.fill("a = {{P_X}} AND b IN ({{IDS}}) AND c IN ({{S:str}}) AND n = {{N:num}}", { P_X: "o'k", IDS: ['1', '2', 'x', '2'], S: ['a', "b'c"], N: '12' });
    assert.strictEqual(f.sql, "a = 'o''k' AND b IN (1, 2) AND c IN ('a', 'b''c') AND n = 12");
    assert.deepStrictEqual(E.fill('x IN ({{K}})', { K: [] }).empty, ['K']);
    assert.deepStrictEqual(E.fill('{{Q}}', {}).missing, ['Q']);
    assert.strictEqual(E.fill('n = {{N:num}}', { N: '1; drop' }).sql, 'n = NULL');
});
t('tables of a query', () => { assert.deepStrictEqual(E.tablesOf("SELECT 'from x' FROM fusion.po_headers_all h JOIN po_lines_all l ON 1=1 LEFT JOIN dual d ON 1=1"), ['PO_HEADERS_ALL', 'PO_LINES_ALL']); });
t('quiz score, exam pick and result', () => {
    const qs = [{ a: 0, o: ['x', 'y'] }, { a: 1, o: ['x', 'y'] }];
    assert.deepStrictEqual(E.score(qs, [0, 0]), { right: 1, total: 2, pct: 50, wrong: [1] });
    const pool = E.pool(A.courses), ex = E.examPick(pool, 30, 42);
    assert.strictEqual(ex.length, 30);
    assert.strictEqual(new Set(ex.map(q => q.id)).size, 30, 'no question twice');
    assert.ok(new Set(ex.map(q => q.course)).size === 6, 'spread over the six courses');
    ex.forEach(q => { const orig = pool.find(p => p.id === q.id); assert.strictEqual(q.o[q.a], orig.o[orig.a], 'answer follows the shuffle'); });
    assert.deepStrictEqual(E.examPick(pool, 10, 7).map(q => q.id), E.examPick(pool, 10, 7).map(q => q.id), 'same seed, same exam');
    const r = E.examResult(ex, ex.map(q => q.a)); assert.strictEqual(r.pct, 100); assert.strictEqual(r.grade, 'Distinction');
});
t('flashcards: Leitner boxes', () => {
    const now = Date.parse('2026-10-29T08:00:00Z');
    let s = E.cardAnswer(null, true, now); assert.strictEqual(s.box, 1); assert.strictEqual(s.due, now + 86400000);
    s = E.cardAnswer(s, true, now); assert.strictEqual(s.box, 2);
    s = E.cardAnswer(s, false, now); assert.strictEqual(s.box, 1); assert.strictEqual(s.due, now);
    const cards = E.allCards(A.courses); assert.ok(cards.length >= 100, 'a real deck');
    const st = {}; st[cards[0].id] = { box: 3, due: now + 1000 };
    assert.ok(!E.cardsDue(cards, st, now).some(c => c.id === cards[0].id), 'not due yet');
});
t('progress and next lesson', () => {
    const p = {}; p['pdh-model'] = { done: 1 };
    const pr = E.progress(A.courses, p); assert.strictEqual(pr.done, 1); assert.strictEqual(pr.per.pdh.done, 1);
    assert.strictEqual(E.nextLesson(A.courses, p), 'pdh-items');
    assert.strictEqual(E.nextLesson(A.courses, p, A.paths.find(x => x.id === 'cost')), 'inv-txns');
});
t('search finds lessons, errors, tables and terms', () => {
    const idx = E.index(A);
    assert.strictEqual(E.search(idx, 'cost profile')[0].kind === 'lesson' || E.search(idx, 'cost profile').some(d => d.id === 'cst-foundations'), true);
    assert.ok(E.search(idx, 'EGP_SYSTEM_ITEMS_B').some(d => d.kind === 'table'));
    assert.ok(E.search(idx, 'receipts interface').some(d => d.kind === 'pitfall'));
    assert.ok(E.search(idx, 'valuation unit').some(d => d.kind === 'term'));
});
t('pasted tables', () => {
    const p = E.parseTable('Item\tSub\tQty\nA1\tSTORES\t12\n"x"\t\t3');
    assert.deepStrictEqual(p.cols, ['ITEM', 'SUB', 'QTY']); assert.strictEqual(p.rows.length, 2);
    const c = E.parseTable('item,qty\n"B, 2",5'); assert.strictEqual(c.rows[0].ITEM, 'B, 2');
    assert.strictEqual(E.csv(['A'], [{ A: 'x,y' }]), 'A\n"x,y"');
});

// ── simulators ──
t('perpetual average cost', () => {
    const r = E.sim.avgCost([{ type: 'receipt', qty: 100, cost: 10 }, { type: 'receipt', qty: 100, cost: 12 }, { type: 'issue', qty: 50 }]);
    assert.strictEqual(r.avg, 11); assert.strictEqual(r.onhand, 150); assert.strictEqual(r.value, 1650);
    const n = E.sim.avgCost([{ type: 'receipt', qty: 100, cost: 10 }, { type: 'issue', qty: 150 }, { type: 'receipt', qty: 100, cost: 12 }]);
    assert.strictEqual(n.onhand, 50); assert.strictEqual(n.avg, 12); assert.strictEqual(n.value, 600); assert.strictEqual(n.variance, 100);
    const i = E.sim.avgCost([{ type: 'receipt', qty: 100, cost: 10 }, { type: 'issue', qty: 60 }, { type: 'ipv', qty: 100, cost: 1 }]);
    assert.strictEqual(i.value, 440); assert.strictEqual(i.avg, 11); assert.strictEqual(i.variance, 60);
});
t('standard cost variances', () => {
    const r = E.sim.stdCost(10, [{ type: 'receipt', qty: 100, cost: 10.6 }, { type: 'issue', qty: 40 }, { type: 'update', qty: 0, cost: 11 }]);
    assert.strictEqual(r.ppv, 60); assert.strictEqual(r.adjustment, 60); assert.strictEqual(r.value, 660); assert.strictEqual(r.std, 11);
});
t('cycle count tolerances', () => {
    let r = E.sim.cycleCount({ sys: 100, count: 98, unitCost: 5, qtyNeg: 5, valNeg: 100, approval: 'OUT_OF_TOLERANCE' });
    assert.ok(r.inTolerance && !r.needsApproval);
    r = E.sim.cycleCount({ sys: 100, count: 90, unitCost: 5, qtyNeg: 5, valNeg: 100 }); assert.ok(!r.inQty && r.needsApproval);
    r = E.sim.cycleCount({ sys: 100, count: 98, unitCost: 100, qtyNeg: 5, valNeg: 100 }); assert.ok(r.inQty && !r.inValue && r.needsApproval, 'value tolerance alone fails it');
    r = E.sim.cycleCount({ sys: 100, count: 100, unitCost: 5, approval: 'ALWAYS' }); assert.ok(!r.needsApproval, 'nothing to approve when it matches');
});
t('item attributes', () => {
    const all = {}; E.sim.ITEM_ATTRS.forEach(a => { all[a[0]] = true; });
    assert.ok(E.sim.itemCan(all).can.filter(x => x.ok).length >= 8);
    const exp = E.sim.itemCan({ purchased: true, purchasable: true });
    assert.ok(exp.can.find(x => /expense/.test(x.label)).ok && !exp.can.find(x => /stock subinventory/.test(x.label)).ok);
    assert.ok(E.sim.itemCan({ customerOrderable: true }).warnings.length);
});
t('transfer pricing entries balance', () => {
    const r = E.sim.transfer({ qty: 10, cost: 80, markup: 25, method: 'MARKUP' });
    assert.strictEqual(r.price, 100); assert.strictEqual(r.margin, 200);
    ['sell', 'buy', 'elim'].forEach(k => { const d = r[k].reduce((s, x) => s + x.dr, 0), c = r[k].reduce((s, x) => s + x.cr, 0); assert.strictEqual(Math.round(d * 100), Math.round(c * 100), k + ' balances'); });
    const fx = E.sim.transfer({ qty: 1, cost: 100, method: 'FIXED', price: 120, rate: 0.5 }); assert.strictEqual(fx.recvValue, 60);
});
t('stock reconciliation', () => {
    const r = E.sim.reconcile([{ I: 'A', Q: 10 }, { I: 'B', Q: 5 }, { I: 'C', Q: 1 }], [{ I: 'A', Q: 10 }, { I: 'B', Q: 7 }, { I: 'D', Q: 2 }], x => x.I, x => x.Q, x => x.Q);
    assert.deepStrictEqual(r.map(x => x.key + ':' + x.status), ['B:DIFFERENT', 'C:ONLY_EXTERNAL', 'D:ONLY_FUSION', 'A:MATCH']);
    assert.strictEqual(r[0].diff, -2);
});

const counts = A.courses.map(c => c.lessons.length).reduce((a, b) => a + b, 0);
console.log('academy engine: ' + n + ' checks passed · ' + A.courses.length + ' courses · ' + counts + ' lessons · ' + E.pool(A.courses).length + ' questions · ' + E.allCards(A.courses).length + ' cards · ' + Object.keys(A.glossaryTerms).length + ' terms · ' + A.maps.length + ' maps · ' + A.traces.length + ' traces');
