/* Internet Search · hedging engine tests (node, no browser). Run: node internetsearch/tests/is-hedge-engine.test.js */
'use strict';
const H = require('../is-hedge-engine.js');
const P = require('../is-plan-engine.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 400) : '')); } else console.log('ok   ' + name); }
const near = (a, b, eps) => a != null && Math.abs(a - b) <= (eps || 1e-9);

// ── option prices ──
check('ncdf: 0 → 0.5, symmetric, tails', near(H.ncdf(0), 0.5, 1e-7) && near(H.ncdf(1.96), 0.975, 1e-4) && near(H.ncdf(-1) + H.ncdf(1), 1, 1e-7) && H.ncdf(-9) < 1e-12 + 1e-7);
const c0 = H.bs('call', 100, 100, 1, 0.05, 0.2, 0), p0 = H.bs('put', 100, 100, 1, 0.05, 0.2, 0);
check('bs: the textbook values (S = K = 100, T = 1, r = 5 %, σ = 20 %)', near(c0.price, 10.4506, 1e-3) && near(p0.price, 5.5735, 1e-3), [c0, p0]);
const cq = H.bs('call', 26000, 25000, 0.25, 0.065, 0.14, 0.012), pq = H.bs('put', 26000, 25000, 0.25, 0.065, 0.14, 0.012);
check('bs: put–call parity with a dividend yield', near(cq.price - pq.price, 26000 * Math.exp(-0.012 * 0.25) - 25000 * Math.exp(-0.065 * 0.25), 1e-6));
check('bs: deltas — call 0…1, put −1…0, put delta = call delta − e^(−qT)', cq.delta > 0 && cq.delta < 1 && pq.delta < 0 && near(cq.delta - pq.delta, Math.exp(-0.012 * 0.25), 1e-9));
check('bs: expired / no volatility = intrinsic', H.bs('put', 90, 100, 0, 0.05, 0.2).price === 10 && H.bs('call', 90, 100, 0, 0.05, 0.2).price === 0 && H.bs('put', 110, 100, 0.5, 0.05, 0).price === 0);
check('volAt: puts below the market dearer, calls above cheaper, at the money unchanged',
    near(H.volAt(0.15, 100, 95, 'put'), 0.165) && near(H.volAt(0.15, 100, 105, 'call'), 0.14625) && H.volAt(0.15, 100, 100, 'put') === 0.15 && H.volAt(0.15, 100, 105, 'put') === 0.15);
check('volFrom: India VIX first, else Nifty\'s swings × 1.15, else 15 %', H.volFrom({ vix: 13.2 }).sig === 0.132 && near(H.volFrom({ realized: 0.2 }).sig, 0.23) && H.volFrom({}).sig === 0.15 && /VIX/.test(H.volFrom({ vix: 13 }).src));
check('strike: rounded to 50', H.strike(24723) === 24700 && H.strike(24726) === 24750 && H.strike(24726, 100) === 24700);

// ── how big a hedge ──
const sz = H.sizing({ value: 1e6, beta: 1.1, cover: 1, spot: 26000, lot: 65 });
check('sizing: β × value → Nifty notional, a small plan rounds up to one lot and says it is over-hedged', near(sz.notional, 1.1e6) && sz.lots === 1 && sz.units === 65 && sz.coverActual > 1.5 && /makes money/.test(sz.note), sz);
const sz2 = H.sizing({ value: 1e7, beta: 0.9, cover: 0.5, spot: 26000, lot: 65 });
check('sizing: a big plan — lots for the cover asked', sz2.lots === Math.round(1e7 * 0.9 * 0.5 / 26000 / 65) && Math.abs(sz2.coverActual - 0.5) < 0.1, sz2);
check('sizing: lots override and no cover', H.sizing({ value: 1e6, beta: 1, cover: 1, spot: 26000, lots: 3 }).units === 195 && H.sizing({ value: 1e6, beta: 1, cover: 0, spot: 26000 }).lots === 0);
check('portBeta: weighted by the shares, cash left out, missing beta = 1', near(H.portBeta([0.5, 0.3, 0], [1.2, 0.8, 2]), (0.5 * 1.2 + 0.3 * 0.8) / 0.8) && near(H.portBeta([0.5, 0.5], [null, 1.4]), 1.2));

// ── the ways to protect ──
const ST = H.strategies({ spot: 26000, value: 1e6, beta: 1.1, sig: 0.13, cover: 1, months: 1 });
const by = k => ST.filter(s => s.k === k)[0], at = (s, m) => s.rows.filter(r => near(r.m, m, 1e-9))[0];
check('strategies: put, crash put, spread, collar, futures, cash', ['put', 'crash', 'spread', 'collar', 'fut', 'cash'].every(k => by(k)), ST.map(s => s.k));
const put = by('put');
check('protective put: strike 5 % below rounded to 50, costs a premium, keeps the upside', put.protectBelow === 24700 && put.cost > 0 && near(at(put, 0.2).hedge, -put.cost, 1e-6), put.legs);
check('protective put: below the strike every further fall is paid back (one lot over-hedges → a big fall makes money)', at(put, -0.3).totalPct > at(put, -0.1).totalPct && at(put, -0.3).totalPct > 0 && at(put, -0.3).unhedgedPct < -0.3);
check('protective put: breakeven = strike − premium a unit', near(put.breakeven, 24700 - put.legs[0].prem, 1e-9));
const sp = by('spread');
check('put spread: cheaper than the put, protects only down to the lower strike', sp.cost < put.cost && sp.protectTo === 22100 && at(sp, -0.3).totalPct < at(put, -0.3).totalPct, [sp.cost, put.cost, sp.protectTo]);
const col = by('collar');
check('collar: the call above pays for (almost all of) the put, the gain above it is given up', col.capAbove > 26000 && col.cost < put.cost * 0.3 && at(col, 0.2).totalPct < at(put, 0.2).totalPct, [col.capAbove, col.cost]);
const fu = by('fut');
check('short futures: no premium, a fall is matched, a rise is given up (margin needed)', fu.cost === 0 && at(fu, -0.2).hedge > 0 && at(fu, 0.2).hedge < 0 && fu.margin > 0 && near(at(fu, -0.1).hedge, -at(fu, 0.1).hedge + 2 * (fu.fair - 26000) * fu.units, 1e-6));
const ca = by('cash');
check('raise cash: sells part of the plan, cuts the fall and the rise in proportion, small costs', ca.sellValue === 5e5 && at(ca, -0.2).totalPct > at(ca, -0.2).unhedgedPct && at(ca, 0.2).totalPct < at(ca, 0.2).unhedgedPct && ca.costPct < 0.005);
check('crash put: 10 % below, three months, a smaller yearly cost than monthly puts', by('crash').protectBelow === 23400 && by('crash').months === 3 && by('crash').annualPct < put.annualPct);

// ── the market's state, the signal ──
function smooth(n0, len, mu, noise, seed) {
    let a = seed || 1; const r = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const c = [n0]; for (let i = 1; i < len; i++) c.push(c[i - 1] * Math.exp(mu / 252 + noise / Math.sqrt(252) * (r() - 0.5) * 3.4)); return c;
}
const up = smooth(20000, 520, 0.18, 0.04, 3);
const sUp = H.state(up), gUp = H.signal({ state: sUp, breadth: 0.75 });
check('state: averages, the high, the month', sUp.s50 < sUp.px && sUp.s200 < sUp.s50 && sUp.dd > -0.05 && sUp.r1m > 0 && sUp.turn.dir === 1, { s50: sUp.s50, s200: sUp.s200, dd: sUp.dd });
check('signal: a steady up-trend → Calm, no hedge', gUp.level.k === 'calm' && gUp.cover === 0 && gUp.score < 30, { score: gUp.score, r: gUp.reasons });
check('signal: the levels to watch while calm (50-day, 200-day, the turn level)', gUp.watch.length >= 2 && gUp.watch.some(w => /50-day/.test(w.t)) && gUp.watch.every(w => w.level > 0), gUp.watch);
const down = up.concat(smooth(up[up.length - 1], 90, -0.9, 0.05, 5).slice(1));
const vixD = down.map((v, i) => i < 520 ? 12 + (i % 40) / 20 : 30);
const sD = H.state(down, null, vixD), gD = H.signal({ state: sD, breadth: 0.2, weakShare: 0.6 });
check('signal: a crash with VIX at a 1-year high → Protect, cover 100 %', gD.level.k === 'protect' && gD.cover === 1 && gD.score >= 70, { score: gD.score });
check('signal: insurance dear when VIX is far above its median → a collar, not plain puts', gD.price.k === 'dear' && gD.pick === 'collar', gD.price);
check('signal: when to sell part of the plan (Protect + under the 200-day)', gD.exitPlan.tone === -2 && /selling part/.test(gD.exitPlan.t));
check('signal: when the hedge may come off (50-day, VIX median)', gD.off.some(t => /50-day/.test(t)) && gD.off.some(t => /VIX/.test(t)));
check('signal: every reason has its points and a sentence', gD.reasons.length >= 6 && gD.reasons.every(r => typeof r.t === 'string' && typeof r.pts === 'number'));
const gMid = H.signal({ state: Object.assign({}, sD, { vix: 13, vixMed: 13, vixPct: 0.5, vixJump: 0, px: sD.s200 * 0.99, dd: -0.11, r1m: -0.04, s50: sD.s200 * 1.01, s200Slope: 0.01, turn: { dir: 1, turnLevel: 1, since: 0.01 } }), breadth: 0.4 });
check('signal: a dip under the 200-day with fair insurance → Hedge part with puts on half', gMid.level.k === 'part' && gMid.pick === 'put' && gMid.cover === 0.5, { s: gMid.score, k: gMid.level.k, p: gMid.price.k });
const gCheap = H.signal({ state: Object.assign({}, sUp, { px: sUp.s50 * 0.99, vix: 10, vixMed: 13, vixPct: 0.1, dd: -0.11, r1m: -0.035 }), breadth: 0.42 });
check('signal: Watch with cheap insurance → an optional crash put on half', gCheap.level.k === 'watch' && gCheap.pick === 'crash' && gCheap.cover === 0.5 && gCheap.price.k === 'cheap', { s: gCheap.score, k: gCheap.level.k });

// ── when to take it off ──
const day0 = 20000, hPut = { k: 'put', legs: [{ side: 'buy', type: 'put', K: 24700 }], units: 65, expiry: day0 + 30, paid: 65 * 120 };
const ex1 = H.hedgeExit(hPut, { day: day0 + 10, spot: 23000, sig: 0.25, score: 72, s50: 25000 });
check('exit: doubled after a fall → take profit (sell half)', ex1.action.k === 'take' && ex1.pnl > 0 && ex1.itm, ex1);
const ex2 = H.hedgeExit(hPut, { day: day0 + 25, spot: 24200, sig: 0.2, score: 66, s50: 25000 });
check('exit: a few days left and the risk still high → roll it', ex2.advice.some(a => a.k === 'roll') && ex2.daysLeft === 5, ex2.advice);
const ex3 = H.hedgeExit(hPut, { day: day0 + 12, spot: 26800, sig: 0.11, score: 18, s50: 26000 });
check('exit: calm again and Nifty above its 50-day → close it', ex3.action.k === 'close', ex3.advice);
const ex4 = H.hedgeExit(hPut, { day: day0 + 31, spot: 24000, sig: 0.2, score: 40 });
check('exit: expired → settles at intrinsic', ex4.action.k === 'expired' && near(ex4.value, 65 * 700, 1e-6), ex4);
const ex5 = H.hedgeExit(hPut, { day: day0 + 5, spot: 25600, sig: 0.13, score: 45, s50: 25700 });
check('exit: nothing special → hold', ex5.action.k === 'hold' && ex5.daysLeft === 25, ex5.advice);
check('valueNow: a short future gains as Nifty falls', H.valueNow({ legs: [{ side: 'sell', type: 'fut', F: 26100 }], units: 65, expiry: day0 + 20 }, { day: day0, spot: 25000 }) > 0);

// ── the backtest ──
const long = smooth(8000, 3000, 0.1, 0.25, 11);
const bt = H.backtest(long, null, {});
check('backtest: monthly steps over the history, three strategies, costs a year', bt.n > 100 && bt.stats.none.costYr === 0 && bt.stats.always.costYr > bt.stats.signal.costYr && bt.stats.signal.costYr >= 0, bt.stats);
check('backtest: always hedged cuts the worst month', bt.stats.always.worst > bt.stats.none.worst, [bt.stats.always.worst, bt.stats.none.worst]);
const cut = long.slice(0, 2000), bt2 = H.backtest(cut, null, {});
check('backtest: no look-ahead — the scores before a day do not change when later prices change',
    bt2.rows.length > 10 && bt2.rows.slice(0, bt2.rows.length - 1).every((r, i) => r.score === bt.rows[i].score && r.cover === bt.rows[i].cover));
check('backtest: crashes counted with the cover at the time', bt.crashes.list.every(c => c.ret <= -0.07) && bt.crashes.caught <= bt.crashes.n);

// ── the hedge inside the plan's simulation ──
const lrB = new Float64Array(600), lrS = new Float64Array(600);
const rr = P.rng(5);
for (let i = 0; i < 600; i++) { const b = i % 150 >= 132 ? -0.011 + (rr() - 0.5) * 0.01 : (rr() - 0.5) * 0.025; lrB[i] = b; lrS[i] = 1.2 * b + (rr() - 0.5) * 0.01; }   // calm months and a sharp fall every ~7 months
const blS = P.blocks([lrS], [0.12]), blB = P.blocks([lrB], [0.12]);
const base = { bl: blS, w: [0.95], cash: 0.05, amount: 1e6, target: 3e5, months: 24, maxMonths: 36, paths: 1200, seed: 9 };
const s0 = P.simulate(base), sZero = P.simulate(Object.assign({}, base, { hedge: Object.assign(H.simHedge({ bR: blB.R, beta: 1.2, cover: 0 })) }));
check('simulate: a hedge of zero changes nothing (the same futures)', s0.pHit === sZero.pHit && s0.atH.p5 === sZero.atH.p5 && sZero.hedge === null);
const hp = H.simHedge({ bR: blB.R, beta: 1.2, cover: 1, sig: 0.15 }), sH = P.simulate(Object.assign({}, base, { hedge: hp }));
check('simHedge: a monthly put premium, ratio = β × cover', hp.prem > 0 && hp.prem < 0.02 && near(hp.ratio, 1.2) && hp.policy === 'always');
check('simulate with puts every month (a market with sharp falls): the worst 1 in 20 is better, premiums paid and payouts counted', sH.atH.p5 > s0.atH.p5 && near(sH.hedge.share, 1) && sH.hedge.paid > 0 && sH.hedge.got > 0, [sH.atH.p5, s0.atH.p5, sH.atH.p50, s0.atH.p50]);
const hT = H.simHedge({ bR: blB.R, beta: 1.2, cover: 1, sig: 0.15, policy: 'trend' }), sT = P.simulate(Object.assign({}, base, { hedge: hT }));
check('simulate, hedged only in a falling Nifty: hedged part of the time, costs less', sT.hedge.share > 0 && sT.hedge.share < 1 && sT.hedge.paid < sH.hedge.paid, sT.hedge);
const hs = H.simHedge({ bR: blB.R, beta: 1, cover: 1, sig: 0.15, kind: 'spread' }), hc = H.simHedge({ bR: blB.R, beta: 1, cover: 1, sig: 0.15, kind: 'collar' });
check('simHedge: a spread costs less than the put, a collar about nothing with a cap', hs.prem < hp.prem && hs.k2 > hs.k && Math.abs(hc.prem) < hp.prem * 0.3 && hc.kc > 0, [hs.prem, hc.prem, hc.kc]);

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
