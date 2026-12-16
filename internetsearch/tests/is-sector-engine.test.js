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

// movements — turning points
check('turnThreshold: a calm series gets the floor', X.turnThreshold(path(300, (v) => v * 1.0001), 'normal') === 0.03);
const vol = path(300, (v, i) => v * (1 + (i % 2 ? 0.012 : -0.011) + (i % 7 === 0 ? 0.004 : 0)));
const tv = X.turnThreshold(vol, 'normal');
check('turnThreshold: a volatile series gets a bigger one, broad > normal > fine', tv > 0.05 && X.turnThreshold(vol, 'broad') > tv && X.turnThreshold(vol, 'fine') < tv, tv);
check('turnThreshold: capped at 25 % and a number works as the multiplier', X.turnThreshold(vol, 50) === 0.25 && X.turnThreshold(vol, 1) < tv);
const r23 = rng(23), noisy = path(300, (v) => v * (1 + r23() * 0.03)), tn = X.turnThreshold(noisy, 'normal'), spike = noisy.slice(); spike[299] = spike[298] * 1.25;
check('turnThreshold: one huge day does not change it (robust spread)', Math.abs(X.turnThreshold(spike, 'normal') - tn) / tn < 0.03, [tn, X.turnThreshold(spike, 'normal')]);
// 100 → 130 (i 20) → 105 (i 40) → 140 (i 70) → 135 (i 75): with a 10 % turn the last dip is not a turn
const zz2 = [];
for (let i = 0; i <= 75; i++) zz2.push(i <= 20 ? 100 + 1.5 * i : i <= 40 ? 130 - 1.25 * (i - 20) : i <= 70 ? 105 + (35 / 30) * (i - 40) : 140 - (i - 70));
const sw = X.swings(zz2, 0.1);
check('swings: pivots L, H, L at the real extremes', sw.pivots.map((p) => p.kind + p.i).join(' ') === 'L0 H20 L40', sw.pivots);
check('swings: each turn is confirmed after it, once the move against it reaches the threshold', sw.pivots.every((p) => p.at > p.i) && zz2[sw.pivots[1].at] <= 130 * 0.9 && zz2[sw.pivots[1].at - 1] > 130 * 0.9, sw.pivots);
check('swings: finished legs up then down with their size and length', sw.legs.length === 2 && sw.legs[0].dir === 1 && near(sw.legs[0].ret, 0.3) && sw.legs[1].dir === -1 && sw.legs[1].len === 20, sw.legs);
check('swings: the move under way — up from i 40, extreme at i 70, a 5 % dip is not a turn', sw.cur.dir === 1 && sw.cur.i0 === 40 && sw.cur.ext === 70 && sw.cur.len === 35 && !sw.cur.done, sw.cur);
check('swings: the turn level is 10 % under the high and its distance from today', near(sw.cur.turnLevel, 126) && near(sw.cur.turnDist, 126 / 135 - 1) && near(sw.cur.fromExt, 135 / 140 - 1), sw.cur);
const rw = path(500, (v) => v * (1 + r2() * 0.03));
const fullSw = X.swings(rw, 0.06);
let noPeek = true;
for (const k of [120, 200, 333, 410, 470]) {
    const part = X.swings(rw.slice(0, k), 0.06), known = fullSw.pivots.filter((p) => p.at < k);
    if (JSON.stringify(part.pivots) !== JSON.stringify(known)) noPeek = false;
}
check('swings: never look ahead — a turn known on day k is the same with or without the later days', noPeek && fullSw.pivots.length >= 6, fullSw.pivots.length);
check('swings: a first partial leg runs into the first turn', X.swings([100, 102, 95, 90, 99, 110], 0.1).legs[0].partial === true && X.swings([100, 102, 95, 90, 99, 110], 0.1).legs[0].dir === 1);
check('swings: no turn yet → no current move', X.swings([100, 101, 102, 101], 0.1).cur === null);
const dA = X.dirAt(sw, zz2.length);
check('dirAt: up, down, up by the legs', dA[0] === 0 && dA[10] === 1 && dA[30] === -1 && dA[60] === 1 && dA[75] === 1);
// how long moves last
const sv = X.survival([{ len: 5, done: true }, { len: 10, done: true }, { len: 10, done: true }, { len: 20, done: true }]);
check('survival: Kaplan–Meier steps', X.survAt(sv, 4) === 1 && near(X.survAt(sv, 5), 0.75) && near(X.survAt(sv, 12), 0.25) && X.survAt(sv, 20) === 0);
const svc = X.survival([{ len: 5, done: true }, { len: 8, done: false }, { len: 10, done: true }]);
check('survival: a move still running counts as "at least"', near(X.survAt(svc, 5), 2 / 3) && near(X.survAt(svc, 9), 2 / 3) && X.survAt(svc, 10) === 0);
const pool = [10, 15, 20, 25, 30, 35, 40, 45, 50].map((len, k) => ({ dir: 1, len: len, ret: 0.1 + k * 0.025, thr: 0.05, done: true }));
const curL = { dir: 1, len: 20, v0: 100, v1: 110, vExt: 112, retExt: 0.12, thr: 0.05 };
const life = X.trendLife(curL, pool.concat([{ dir: -1, len: 3, ret: -0.1, thr: 0.05, done: true }]), pool.slice(0, 3));
check('trendLife: 6 of 9 earlier up-moves ran longer than 20 sessions', near(life.longer, 6 / 9) && life.n === 9, life);
check('trendLife: chance of 10 more sessions given its age', near(life.p10, (4 / 9) / (6 / 9)), life.p10);
check('trendLife: median remaining 15 sessions, typical length 30', life.med === 15 && life.medLen === 30, [life.med, life.medLen]);
check('trendLife: target at the typical size (+20 %) and the share of it done', near(life.target, 120) && near(life.used, 0.6) && !life.reached, [life.target, life.used]);
check('trendLife: its own past up-moves', life.ownN === 3 && life.ownMedLen === 15, life);
check('trendLife: older than every past move → stretched', X.trendLife(Object.assign({}, curL, { len: 60 }), pool).stretched === true);
check('trendLife: too few moves → says so', X.trendLife(curL, pool.slice(0, 3)).few === true);
// health of the move under way
const swS = X.swings(strong, X.turnThreshold(strong, 'normal'));
const hS = X.legHealth(swS.cur, As, X.trendLife(swS.cur, swS.legs, swS.legs));
check('legHealth: score 0–100, a verdict and signals in words', hS && hS.score >= 0 && hS.score <= 100 && hS.verdict && hS.signals.length >= 5 && hS.signals.every((x) => x.text.length > 10 && [-1, 0, 1].includes(x.s)), hS);
const atHigh = { dir: 1, i0: 450, i1: N - 1, len: N - 1 - 450, thr: 0.05, ext: N - 1, fromExt: 0, turnLevel: strong[N - 1] * 0.95, retExt: 0.1 };
const nearTurn = Object.assign({}, atHigh, { fromExt: -0.045, ext: N - 10 });
const roomOf = (h) => h.signals.filter((x) => x.k === 'room')[0];
check('legHealth: at the high → room is for, close to the turn level → against', roomOf(X.legHealth(atHigh, As)).s === 1 && roomOf(X.legHealth(nearTurn, As)).s === -1);
check('legHealth: on the line against Nifty it skips the breadth signal', !X.legHealth(atHigh, Am, null, { c: strong.map((v, i) => v / bench[i]) }).signals.some((x) => x.k === 'breadth'));
// why a turn happened
const N2 = 360, rS = rng(5), rB = rng(9), rD = rng(3);
const flatB = path(N2, (v) => v * (1 + rB() * 0.004));
const own = path(N2, (v, i) => v * (1 + rS() * 0.004 + (i < 300 ? -0.002 : i <= 312 ? 0.012 : 0.001)));
const leader = own.map((v, i) => v * (i > 300 ? 1 + (i - 300) * 0.01 : 1)), lag = own.map((v, i) => v * (i > 300 ? 1 - (i - 300) * 0.002 : 1));
const drvUp = path(N2, (v, i) => v * (1 + rD() * 0.002 + (i > 300 && i <= 310 ? 0.01 : 0)));
const pS = X.swings(own, 0.05).pivots.filter((p) => p.kind === 'L' && p.i >= 290 && p.i <= 305)[0];
const cs = X.shiftCause({ days: days(N2), c: own, bench: flatB, members: [{ s: 'A', n: 'Alpha', c: leader }, { s: 'B', n: 'Beta', c: own }, { s: 'C', n: 'Gamma', c: lag }],
    drivers: [{ s: 'BZ=F', n: 'Brent crude', rel: 1, why: 'test', c: drvUp }], peers: [{ k: 'x', n: 'Metal', pivots: [{ i: pS ? pS.i + 2 : 0, kind: 'L' }] }, { k: 'y', n: 'IT', pivots: [{ i: 10, kind: 'L' }] }] }, pS || { i: 300, kind: 'L', at: 302 });
check('shiftCause: found the turn up near session 300', !!pS, X.swings(own, 0.05).pivots.slice(-4));
check('shiftCause: a flat Nifty → sector-specific, ranked first among the kind reasons', cs.kind === 'sector' && cs.reasons.some((r) => r.k === 'sector') && /Sector-specific/.test(cs.headline), [cs.kind, cs.share, cs.headline]);
check('shiftCause: the leading stock first, with how many joined', cs.members.list[0].n === 'Alpha' && cs.members.with >= 2 && cs.members.n === 3, cs.members);
check('shiftCause: a driver that moved unusually and the right way is a reason', cs.drivers[0].fits === true && cs.reasons.some((r) => r.k === 'driver' && /Brent crude/.test(r.text)), cs.drivers);
check('shiftCause: a peer turning within a week, not one long before', cs.peers.length === 1 && cs.peers[0] === 'Metal', cs.peers);
check('shiftCause: events carry text and the biggest day', cs.events.every((e) => e.text && e.i >= 0) && cs.events.some((e) => e.k === 'bigday' || e.k === 'cross50' || e.k === 'rsline'), cs.events.map((e) => e.k));
const mkt = flatB.map((v, i) => v * (i < 300 ? Math.pow(0.998, i) : Math.pow(0.998, 300) * Math.pow(1.012, Math.min(i, 312) - 300)));
const mSec = mkt.map((v, i) => v * (1 + 0.002 * Math.sin(i)));
const pM = X.swings(mSec, 0.05).pivots.filter((p) => p.kind === 'L' && p.i >= 290 && p.i <= 305)[0];
const cm = X.shiftCause({ days: days(N2), c: mSec, bench: mkt, members: [] }, pM || { i: 300, kind: 'L', at: 303 });
check('shiftCause: moving with Nifty → market-wide', cm.kind === 'market' && cm.beta > 0.8 && /Market-wide/.test(cm.headline), [cm.kind, cm.beta, cm.share]);
const topC = path(300, (v, i) => i <= 290 ? v * (1.004 + 0.0005 * Math.sin(i)) : v * 0.985);
const ct = X.shiftCause({ days: days(300), c: topC, bench: path(300, (v) => v * 1.0002), members: [] }, { i: 290, kind: 'H', at: 293 });
check('shiftCause: a top at a 52-week high with an overbought RSI', ct.events.some((e) => e.k === 'hi52') && ct.events.some((e) => e.k === 'rsi' && /overbought/.test(e.text)), ct.events.map((e) => e.short));
// market-wide turns
const mt = X.marketTurns([{ k: 'a', pivots: [{ i: 100, kind: 'L' }] }, { k: 'b', pivots: [{ i: 101, kind: 'L' }, { i: 150, kind: 'H' }] }, { k: 'c', pivots: [{ i: 103, kind: 'L' }] }, { k: 'd', pivots: [{ i: 160, kind: 'L' }] }, { k: 'e', pivots: [] }], 200, 5, 0.35);
check('marketTurns: 3 of 5 sectors turning up within a week is one market turn', mt.length === 1 && mt[0].kind === 'L' && mt[0].i === 101 && mt[0].n === 3 && near(mt[0].share, 0.6), mt);
// score over time
const ss = X.scoreSeries({ days: D, c: strong, bench: bench, members: [] }, N - 60, 5);
check('scoreSeries: points every 5 sessions ending today, scores 0–100', ss.length >= 12 && ss[ss.length - 1].i === N - 1 && ss.every((p) => p.s >= 0 && p.s <= 100 && p.q), ss.length);
// turn alerts
const mvA = (dir) => ({ m: { price: 1 }, mvs: { 'abs:normal': { cur: { dir: dir } }, 'rel:fine': { cur: null } } });
let ta = X.alertEval({ type: 'turnUp' }, mvA(-1), 1);
check('alert: turn up — no fire while down', !ta.hit && ta.alert.prev === false);
ta = X.alertEval(ta.alert, mvA(1), 2);
check('alert: turn up fires when the movement flips up', ta.hit);
check('alert: turn on the line against Nifty with no move yet → no data', X.alertCond({ type: 'turnDown', mode: 'rel', sens: 'fine' }, mvA(1)) === null);
check('alertLabel: turn alerts in words', X.alertLabel({ type: 'turnDown', mode: 'rel', sens: 'broad' }) === 'Turns down against Nifty (broad swings)' && X.alertLabel({ type: 'turnUp' }) === 'Turns up');
const ml = X.movementLine(X.SECTORS[0], sw, life, hS, days(76), 'abs');
check('movementLine: direction, dates, turn level, history and health', /UP-move since \d{4}-\d\d-\d\d/.test(ml) && /turn level/.test(ml) && /median 30 sessions/.test(ml) && /health \d+\/100/.test(ml), ml);
check('dShort: day in words', X.dShort(X.dayOf(Date.parse('2026-03-05T06:00:00Z'))) === '5 Mar 26');

// the sector list
const keys =X.SECTORS.map((s) => s.k), drv = X.DRIVERS.map((d) => d.s);
check('sectors: unique keys', new Set(keys).size === keys.length);
check('sectors: every basket has 4+ stocks with NSE symbols', X.SECTORS.every((s) => s.basket.length >= 4 && s.basket.every((m) => /\.NS$/.test(m.s) && m.n)), X.SECTORS.filter((s) => s.basket.some((m) => !/\.NS$/.test(m.s))).map((s) => s.k));
check('sectors: drivers name known symbols with a rule', X.SECTORS.every((s) => s.drivers.every((d) => drv.indexOf(d.s) >= 0 && [1, 0, -1].indexOf(d.rel) >= 0 && d.why)));
check('sectors: catalysts, risks and a news query', X.SECTORS.every((s) => s.catalysts.length && s.risks.length && s.q && s.short.length <= 8));
check('sectors: NSE sectors have an index symbol, themes a basket only', X.SECTORS.every((s) => s.g === 'sector' ? s.idx.length >= 1 : s.idx.length === 0));
check('sectors: symbols with & and - kept', X.SECTORS.some((s) => s.basket.some((m) => m.s === 'M&M.NS')) && X.SECTORS.some((s) => s.basket.some((m) => m.s === 'BAJAJ-AUTO.NS')));

// seasonality: the same month in every year
{
    const SD = days(1700, '2020-01-01');
    // flat all year, except May (+5 % across the month) and September (−3 % in 4 of the years, +1 % in the others)
    const SC = []; let v = 1000;
    for (let i = 0; i < SD.length; i++) {
        const dt = new Date(SD[i] * 86400000), m = dt.getUTCMonth(), y = dt.getUTCFullYear();
        const inM = SD.filter((d) => { const q = new Date(d * 86400000); return q.getUTCFullYear() === y && q.getUTCMonth() === m; }).length;
        if (m === 4) v *= Math.pow(1.05, 1 / inM);
        if (m === 8) v *= Math.pow(y === 2022 ? 1.01 : 0.97, 1 / inM);
        SC.push(v);
    }
    const today = SD[SD.length - 1];
    const tab = X.monthTable(SD, SC, today);
    const may = tab.list.filter((x) => x.m === 4);
    check('monthTable: May is +5 % every year, measured from the close before it', may.length >= 5 && may.every((x) => near(x.ret, 0.05, 1e-6)), may.map((x) => x.ret));
    check('monthTable: a quiet month is 0 %, the path starts above 0 on its first day for May', near(tab.by['2021-2'].ret, 0, 1e-9) && tab.by['2021-4'].path[0] > 0 && near(tab.by['2021-4'].path[tab.by['2021-4'].path.length - 1], 0.05, 1e-6));
    check('monthTable: the first month has no close before it and is left out', !tab.by['2020-0'] && !!tab.by['2020-1']);
    const lastM = tab.list[tab.list.length - 1];
    check('monthTable: the month today is in is not complete', !lastM.complete && tab.list[tab.list.length - 2].complete);
    const sm = X.seasonMonth(tab, 4, 5);
    check('seasonMonth: May over the last 5 complete years — 5 of 5 up, +5 % average, strong tailwind', sm.st.n === 5 && sm.st.hits === 5 && near(sm.st.avg, 0.05, 1e-6) && sm.st.label.k === 'tail2', sm.st);
    const ty = X.seasonYears(4, 5, today);
    check('seasonMonth: the years are the latest complete ones, oldest first (= seasonYears)', sm.cells.map((x) => x.y).join() === ty.join() && ty[4] === 2026, sm.cells.map((x) => x.y));
    check('seasonMonth: the usual path climbs to about the month result', near(sm.st.avgPath[sm.st.avgPath.length - 1], 0.05, 0.005) && sm.st.avgPath[0] > 0 && sm.st.avgPath[0] < 0.01 && sm.st.loPath.every((q, k) => q <= sm.st.avgPath[k] + 1e-12 && sm.st.hiPath[k] >= sm.st.avgPath[k] - 1e-12));
    const sep = X.seasonMonth(tab, 8, 4);
    check('seasonMonth: September — down 3 of 4, headwind; best and worst years named', sep.st.hits === 1 && sep.st.label.k === 'head' && sep.st.best.y === 2022 && near(sep.st.best.ret, 0.01, 1e-6) && near(sep.st.worst.ret, -0.03, 1e-6), sep.st);
    check('seasonMonth: 3 years of a flat month = mixed', X.seasonMonth(tab, 2, 3).st.label.k === 'mixed');
    check('seasonLabel: 3 of 5 up needs 0.5 %+ on average to be a tailwind', X.seasonLabel({ n: 5, hits: 3, avg: 0.003 }).k === 'mixed' && X.seasonLabel({ n: 5, hits: 3, avg: 0.01 }).k === 'tail' && X.seasonLabel({ n: 5, hits: 2, avg: -0.003 }).k === 'mixed');
    check('seasonLabel: fewer than 3 years = too few', X.seasonLabel({ n: 2, hits: 2, avg: 0.05 }).k === 'few' && X.seasonLabel({ n: 5, hits: 1, avg: -0.02 }).k === 'head2');
    // this month while it runs: where it is against the usual path at the same day
    const curM = X.ymOf(today) % 12, run = X.seasonMonth(tab, curM, 5);
    check('seasonMonth: the running month is shown, not counted', run.cur && run.cur.y === Math.floor(X.ymOf(today) / 12) && run.cells.every((x) => x.y < run.cur.y) && run.cur.day >= 1, run.cur);
    check('seasonMonth: running month vs the usual path at that day', run.cur.usual != null && near(run.cur.gap, run.cur.ret - run.cur.usual, 1e-12));
    const yr = X.seasonYear(tab, 5);
    check('seasonYear: twelve months, May the best', yr.length === 12 && yr.reduce((b, x) => (x.st.avg > b.st.avg ? x : b)).month === 4);
    const yd = X.dayOf(Date.parse('2026-12-11T03:45:00Z'));
    check('seasonYears: May in Dec 2026 = 2022…2026; December = 2021…2025', X.seasonYears(4, 5, yd).join() === '2022,2023,2024,2025,2026' && X.seasonYears(11, 5, yd).join() === '2021,2022,2023,2024,2025');
    const ln = X.seasonLine({ n: 'Bank' }, sm, 'abs');
    check('seasonLine: years up, average, each year and the label', /Bank in May, last 5 years: up 5 of 5, average \+5\.0%/.test(ln) && /2022 \+5\.0%, 2023/.test(ln) && /Strong tailwind/.test(ln), ln);
    // vs Nifty: a sector that only matches the market has no seasonal lead
    const rel = X.relOf(SC, SC.map((q) => q * 2));
    check('relOf: the line against Nifty', rel.every((q) => near(q, 50, 1e-9)) && X.relOf([1, null], [2, 2])[1] === null);
    // baskets that chain daily returns: a member that joins later does not jump the index
    const a = [100, 110, 121, 121, 133.1], a2 = [10, 11, 12.1, 12.1, 13.31], b = [null, null, 50, 55, 60.5];
    const ci = X.chainIndex([a, a2, b], 0.4);
    check('chainIndex: starts once 2 members trade, a late member joins without a jump', ci[0] === 100 && near(ci[1], 110) && near(ci[2], 121) && near(ci[3], 121 * (1 + 0.1 / 3)) && near(ci[4], ci[3] * 1.1, 1e-9), ci);
    check('chainIndex: nothing before enough members trade', X.chainIndex([[null, 1, 2], [null, null, 4], [null, 3, 3]], 0.6)[0] === null && X.chainIndex([[null, 1, 2], [null, null, 4], [null, 3, 3]], 0.6)[1] === 100);
    const sp = X.spliceArr([10, 11, 12, 13, 14], [null, null, 120, 140, 150]);
    check('spliceArr: the later series wins, the earlier one is scaled to meet it', sp.join() === [100, 110, 120, 140, 150].join(), sp);
    check('spliceArr: either side missing', X.spliceArr(null, [1, 2]).join() === '1,2' && X.spliceArr([1, 2], null).join() === '1,2' && X.spliceArr([1, 2], [null, null]).join() === '1,2');
}

// text
const line = X.sectorLine(X.SECTORS[3], As);
check('sectorLine: level, returns, rotation and score', /IT: level/.test(line) && /growth score \d+\/100/.test(line) && /rotation (Leading|Weakening|Improving|Lagging) \(/.test(line), line);
check('triggerLines: only met / near triggers', X.triggerLines(X.SECTORS[3], Ab).every((l) => /Buy signal now|Close/.test(l)));
check('pc / num: formatting', X.pc(0.0123) === '+1.2%' && X.pc(-0.5, 0) === '−50%' && X.num(1234567.891) === '1,234,567.89');

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
