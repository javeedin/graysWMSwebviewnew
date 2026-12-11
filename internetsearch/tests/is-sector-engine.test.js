/* Internet Search · sector engine tests (node, no browser). Run: node internetsearch/tests/is-sector-engine.test.js */
'use strict';
const X = require('../is-sector-engine.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 300) : '')); } else console.log('ok   ' + name); }
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-9);

// ── synthetic trading days (weekdays) and price paths ──
function days(count, startIso) {
    const out = []; let d = X.dayOf(Date.parse((startIso || '2024-12-02') + 'T03:45:00Z'));
    while (out.length < count) { if (X.isoDow(d) < 5) out.push(d); d++; }
    return out;
}
function path(len, fn) { const c = []; let v = 1000; for (let i = 0; i < len; i++) { v = fn(v, i); c.push(+v.toFixed(4)); } return c; }
function rng(seed) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5; }; }
const N = 500, D = days(N);
const r1 = rng(7), r2 = rng(11), r3 = rng(19);
const bench = path(N, (v) => v * (1 + 0.0003 + r1() * 0.01));
// outperformance that keeps accelerating = gaining strength (Leading)
const strong = path(N, (v, i) => v * (1 + 0.0003 + r1() * 0.006 + (i > 300 ? 0.0005 + (i - 300) * 0.00003 : 0.0005)));
const weak = path(N, (v, i) => v * (1 + 0.0003 + r2() * 0.006 - (i > 300 ? 0.0005 + (i - 300) * 0.00003 : 0.0005)));
// lagging for most of the history, then turning up in the last 6 weeks
const turning = path(N, (v, i) => v * (1 + 0.0003 + r3() * 0.006 + (i < 470 ? -0.0015 : 0.0005 + (i - 470) * 0.0002)));

// dates in India time
check('dayOf: a 09:15 IST candle is its own day', X.dayStr(X.dayOf(Date.parse('2026-12-11T03:45:00Z'))) === '2026-12-11');
check('dayOf: 23:30 UTC is already the next day in India', X.dayStr(X.dayOf(Date.parse('2026-12-10T23:30:00Z'))) === '2026-12-11');
check('isoDow: 11 Dec 2026 is a Friday', X.isoDow(X.dayOf(Date.parse('2026-12-11T03:45:00Z'))) === 4);

// series
const s1 = X.fromPoints([{ t: Date.parse('2026-12-10T04:00:00Z'), v: 10 }, { t: Date.parse('2026-12-10T09:00:00Z'), v: 11 }, { t: Date.parse('2026-12-11T04:00:00Z'), v: 12 }, { t: 0, v: null }]);
check('fromPoints: last close of each day', s1.c.join() === '11,12' && s1.d.length === 2, s1);
const s2 = X.mergeSeries(s1, { d: [s1.d[1], s1.d[1] + 1], c: [12.5, 13] }, 2);
check('mergeSeries: newer wins, oldest trimmed', s2.c.join() === '12.5,13' && s2.d[0] === s1.d[1], s2);
const al = X.alignTo([1, 2, 3, 4, 12, 13], { d: [2, 4], c: [5, 6] });
check('alignTo: null before start, carries over gaps ≤ 5 days, null after a long gap', al.join() === ',5,5,6,,' , al);
const bi = X.basketIndex([[null, 10, 11, 12], [null, 20, 20, 30], [null, null, 5, 5]]);
check('basketIndex: starts at 100 when 60 % trade, equal weight', bi[0] === null && bi[1] === 100 && near(bi[2], 100 * (1.1 + 1) / 2) && near(bi[3], 100 * (1.2 + 1.5) / 2), bi);

// indicators
const sm = X.smaArr([1, 2, 3, 4, 5], 3);
check('smaArr: window average, null until full', sm[1] === null && sm[2] === 2 && sm[4] === 4, sm);
check('smaArr: nulls before the start are skipped', X.smaArr([null, null, 3, 6, 9], 2)[3] === 4.5);
check('rsiArr: only rises → 100', X.rsiArr(path(30, (v) => v + 1), 14)[29] === 100);
const zz = X.rsiArr(path(60, (v, i) => v + (i % 2 ? 1 : -1)), 14)[59];
check('rsiArr: alternating → about 50', zz > 40 && zz < 60, zz);
const we = X.weekEnds(D);
check('weekEnds: Fridays plus the last day', we.slice(0, -1).every((i) => X.isoDow(D[i]) === 4) && we[we.length - 1] === N - 1, we.slice(0, 5));

// metrics
const B = X.prep(bench), PS = X.prep(strong), PW = X.prep(weak);
const ms = X.metricsAt(PS, B, N - 1), mw = X.metricsAt(PW, B, N - 1);
check('metrics: strong sector beats Nifty over 3 months', ms.rs3m > 0.05, ms.rs3m);
check('metrics: weak sector trails Nifty', mw.rs3m < -0.05, mw.rs3m);
check('metrics: strong sector above 50 & 200-day, golden', ms.above50 && ms.above200 && ms.golden, ms);
check('metrics: strong sector in stage 2, weak in stage 4', ms.stage === 2 && mw.stage === 4, [ms.stage, mw.stage]);
check('metrics: 52-week high and distance', near(ms.fromHi, ms.price / ms.hi52 - 1) && ms.fromHi <= 0);
check('metrics: returns 1D … 1Y present', ['chg1d', 'r1w', 'r1m', 'r3m', 'r6m', 'r1y'].every((k) => ms[k] != null));
check('metrics: RS line above its average for the strong sector', ms.rsLineUp === true);

// rotation graph
const inp = (c, members) => ({ days: D, bench: bench, c: c, members: members || [] });
const As = X.analyse(inp(strong), { live: true }), Aw = X.analyse(inp(weak), { live: true }), At = X.analyse(inp(turning), { live: true });
check('rrg: strong outperformer is Leading', As.rot.q === 'Leading', As.rot);
check('rrg: weak underperformer is Lagging', Aw.rot.q === 'Lagging', Aw.rot);
check('rrg: lagger turning up shows momentum ≥ 100 (Improving or Leading)', At.rot.y >= 100 && (At.rot.q === 'Improving' || At.rot.q === 'Leading'), At.rot);
check('rrg: tail of 8 points', As.rot.tail.length === 8);
check('quadrant: four corners', X.quadrant({ x: 101, y: 101 }) === 'Leading' && X.quadrant({ x: 101, y: 99 }) === 'Weakening' && X.quadrant({ x: 99, y: 99 }) === 'Lagging' && X.quadrant({ x: 99, y: 101 }) === 'Improving');
check('heading: direction of the last step', X.heading([{ x: 99, y: 99 }, { x: 100, y: 101 }]) === 'up-right' && X.heading([{ x: 101, y: 101 }, { x: 100, y: 99 }]) === 'down-left');
const Ad = X.analyse(inp(strong), { live: true, rrg: 'daily' });
check('rrg: daily mode works too', Ad.rot && Ad.rot.q, Ad.rot);

// score
check('score: strong sector scores well above the weak one', As.score >= 65 && Aw.score <= 35, [As.score, Aw.score]);
check('score: outlook labels follow the score', As.outlook.k === 'strong' && Aw.outlook.k === 'avoid', [As.outlook, Aw.outlook]);
check('score: no members → no breadth factor, weights rescale', !As.factors.breadth && Object.keys(As.factors).length === 5);
check('score: reasons in words', As.plus.length && As.plus[0].why.length > 10 && Aw.minus.length, [As.plus, Aw.minus]);
check('outlookOf: bands', X.outlookOf(70).k === 'strong' && X.outlookOf(58).k === 'positive' && X.outlookOf(45).k === 'neutral' && X.outlookOf(35).k === 'weak' && X.outlookOf(34).k === 'avoid' && X.outlookOf(null).k === 'na');

// breadth with members
const mem = [strong, strong.map((v) => v * 1.01), weak].map((c, i) => ({ s: 'M' + i + '.NS', n: 'Member ' + i, c: c }));
const Am = X.analyse(inp(strong, mem), { live: true });
check('breadth: 2 of 3 members above their 50-day', Am.br.n === 3 && Am.br.a50 === 2, Am.br);
check('breadth: factor present and history kept', Am.factors.breadth && Am.brHist.length === 15);
const L = X.leaders(Am);
check('leaders: ranked by 3-month strength vs the sector, weak member last', L.length === 3 && L[2].s === 'M2.NS', L.map((x) => x.s));

// triggers
const tri = (A, id) => A.triggers.filter((x) => x.id === id)[0];
const brk = path(300, (v, i) => i < 299 ? v * (1 + 0.0002 * Math.sin(i / 7)) : v * 1.08);
const Ab = X.analyse({ days: D.slice(0, 300), bench: bench.slice(0, 300), c: brk, members: [] }, { live: true });
check('trigger: a jump above the 3-month high is a buy signal', tri(Ab, 'breakout').status === 'met', tri(Ab, 'breakout'));
check('trigger: breakout carries its level', tri(Ab, 'breakout').level > 0);
check('trigger: weak sector — pullback is not applicable', tri(Aw, 'pullback50').status === 'na');
check('trigger: weak sector — oversold dip not applicable outside an uptrend', tri(Aw, 'oversold').status === 'na');
check('trigger: strong sector — golden cross in place', ['on', 'met'].indexOf(tri(As, 'golden').status) >= 0);
check('trigger: weak sector — reclaiming the 200-day is not yet', ['far', 'near'].indexOf(tri(Aw, 'reclaim200').status) >= 0 && tri(Aw, 'reclaim200').level > 0);
// a dip to the 50-day average inside an uptrend
const dip = path(300, (v, i) => i < 280 ? v * 1.003 : v * 0.993);
const Adp = X.analyse({ days: D.slice(0, 300), bench: bench.slice(0, 300), c: dip, members: [] }, { live: true });
const pb = tri(Adp, 'pullback50');
check('trigger: a pullback in an uptrend is met or near', ['met', 'near'].indexOf(pb.status) >= 0, [pb.status, Adp.m.price, Adp.m.s50]);
check('trigger: an oversold dip in an uptrend', ['met', 'near'].indexOf(tri(Adp, 'oversold').status) >= 0, Adp.m.rsi);
check('trigger: every trigger has a status in the list', As.triggers.every((x) => X.STATUS[x.status]));
check('trigger: breadth thrust needs members', !tri(As, 'breadth') && tri(Am, 'breadth'));

// no look-ahead: the score on a past day does not change when later prices are added
const t0 = 380, Wf = X.weekEnds(D).filter((i) => i <= t0);
const full = X.analyse({ days: D, bench: bench, c: strong, members: mem, W: Wf }, { at: t0, lite: true });
const cut = X.analyse({ days: D.slice(0, t0 + 1), bench: bench.slice(0, t0 + 1), c: strong.slice(0, t0 + 1), members: mem.map((m) => ({ s: m.s, n: m.n, c: m.c.slice(0, t0 + 1) })), W: Wf }, { at: t0, lite: true });
check('no look-ahead: same score with or without the future', full.score === cut.score && full.rot.q === cut.rot.q, [full.score, cut.score]);

// evidence
const ev = X.evidence(inp(strong), 21, As.score);
check('evidence: buckets add up to the samples', ev.samples === ev.buckets.high.n + ev.buckets.mid.n + ev.buckets.low.n && ev.samples > 50, ev);
check('evidence: hit rates between 0 and 1', ['high', 'mid', 'low'].every((k) => ev.buckets[k].hitRate == null || (ev.buckets[k].hitRate >= 0 && ev.buckets[k].hitRate <= 1)));
check('evidence: today\'s bucket named', ev.now === 'high');

// drivers
check('corr: a series with itself is 1', near(X.corr(bench, bench, 120), 1, 1e-9));
check('corr: a mirror image is negative', X.corr(bench, bench.map((v, i) => i ? 2 * bench[0] - v + 2000 : v), 120) < -0.9);
check('corr: too few points → null', X.corr([1, 2, 3], [1, 2, 3], 120) === null);
const rising = path(N, (v) => v * 1.002);
const dv = X.driverView({ s: 'INR=X', rel: 1, why: 'x' }, strong, rising);
check('driverView: a rising driver helps when the rule says rising helps', dv.helps === true && dv.r1m > 0);
check('driverView: mixed drivers have no verdict', X.driverView({ s: 'BZ=F', rel: 0 }, strong, rising).helps === null);
check('driverView: hurting when the rule says rising hurts', X.driverView({ s: 'BZ=F', rel: -1 }, strong, rising).helps === false);

// alerts
const inQ = (q) => ({ m: { chg1d: 0, price: 1 }, triggers: [], rot: { q: q }, score: 50 });
let a = { type: 'quadrant', quadrant: 'Leading' };
let r = X.alertEval(a, inQ('Improving'), 1);
check('alert: no fire on the first look', !r.hit && r.alert.prev === false);
r = X.alertEval(r.alert, inQ('Leading'), 1);
check('alert: fires when the condition becomes true', r.hit && r.alert.fires === 1);
r = X.alertEval(r.alert, inQ('Leading'), 1);
check('alert: fires once', !r.hit);
r = X.alertEval(X.alertEval(r.alert, inQ('Weakening'), 2).alert, inQ('Leading'), 2);
check('alert: re-arms after going false', r.hit && r.alert.fires === 2);
check('alert: created while already true does not fire', !X.alertEval({ type: 'quadrant', quadrant: 'Leading' }, inQ('Leading'), 1).hit);
const mk = (chg) => ({ m: { chg1d: chg, price: 1 }, triggers: [], rot: null, score: 50 });
let mv = X.alertEval({ type: 'moveUp', v: 2 }, mk(0.03), 10);
check('alert: a move already happening when created does not fire', !mv.hit);
mv = X.alertEval(mv.alert, mk(0.035), 10);
check('alert: day move fires at most once a day', !mv.hit);
mv = X.alertEval(mv.alert, mk(0.025), 11);
check('alert: day move fires the next day', mv.hit);
check('alert: falls by — condition', X.alertCond({ type: 'moveDown', v: 2 }, mk(-0.021)) === true && X.alertCond({ type: 'moveDown', v: 2 }, mk(-0.01)) === false);
check('alert: score up / down', X.alertCond({ type: 'scoreUp', v: 60 }, As) === true && X.alertCond({ type: 'scoreDown', v: 40 }, Aw) === true);
check('alert: trigger alert reads the trigger status', X.alertCond({ type: 'trigger', trig: 'breakout' }, Ab) === true);
check('alert: missing data → null, nothing changes', X.alertEval({ type: 'rsTurn' }, { m: { rs1m: null } }, 1).on === null);
check('alertLabel: in words', X.alertLabel({ type: 'moveDown', v: 3 }) === 'Down ≥ 3% in a day' && X.alertLabel({ type: 'quadrant', quadrant: 'Improving' }) === 'Enters Improving');

// the sector list
const keys = X.SECTORS.map((s) => s.k), drv = X.DRIVERS.map((d) => d.s);
check('sectors: unique keys', new Set(keys).size === keys.length);
check('sectors: every basket has 4+ stocks with NSE symbols', X.SECTORS.every((s) => s.basket.length >= 4 && s.basket.every((m) => /\.NS$/.test(m.s) && m.n)), X.SECTORS.filter((s) => s.basket.some((m) => !/\.NS$/.test(m.s))).map((s) => s.k));
check('sectors: drivers name known symbols with a rule', X.SECTORS.every((s) => s.drivers.every((d) => drv.indexOf(d.s) >= 0 && [1, 0, -1].indexOf(d.rel) >= 0 && d.why)));
check('sectors: catalysts, risks and a news query', X.SECTORS.every((s) => s.catalysts.length && s.risks.length && s.q && s.short.length <= 8));
check('sectors: NSE sectors have an index symbol, themes a basket only', X.SECTORS.every((s) => s.g === 'sector' ? s.idx.length >= 1 : s.idx.length === 0));
check('sectors: symbols with & and - kept', X.SECTORS.some((s) => s.basket.some((m) => m.s === 'M&M.NS')) && X.SECTORS.some((s) => s.basket.some((m) => m.s === 'BAJAJ-AUTO.NS')));

// text
const line = X.sectorLine(X.SECTORS[3], As);
check('sectorLine: level, returns, rotation and score', /IT: level/.test(line) && /growth score \d+\/100/.test(line) && /rotation (Leading|Weakening|Improving|Lagging) \(/.test(line), line);
check('triggerLines: only met / near triggers', X.triggerLines(X.SECTORS[3], Ab).every((l) => /Buy signal now|Close/.test(l)));
check('pc / num: formatting', X.pc(0.0123) === '+1.2%' && X.pc(-0.5, 0) === '−50%' && X.num(1234567.891) === '1,234,567.89');

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
