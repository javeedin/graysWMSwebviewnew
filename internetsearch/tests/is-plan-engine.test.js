/* Internet Search · Buy & sell planner engine tests (node, no browser). Run: node internetsearch/tests/is-plan-engine.test.js */
'use strict';
const P = require('../is-plan-engine.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 400) : '')); } else console.log('ok   ' + name); }
const near = (a, b, eps) => a != null && Math.abs(a - b) <= (eps || 1e-9);

// ── money, the Indian way ──
check('parseAmount: lakh, crore, k, Indian commas, ₹, Rs', P.parseAmount('10 lakh') === 1e6 && P.parseAmount('10L') === 1e6 && P.parseAmount('1.5 cr') === 1.5e7 && P.parseAmount('50k') === 5e4 &&
    P.parseAmount('10,00,000') === 1e6 && P.parseAmount('₹2.5 L') === 2.5e5 && P.parseAmount('Rs 75,000') === 75000 && P.parseAmount('2 crores') === 2e7 && P.parseAmount(250000) === 250000);
check('parseAmount: words that are not amounts → null', P.parseAmount('abc') === null && P.parseAmount('') === null && P.parseAmount('10 lakh rupees please') === null);
check('parseTarget: an amount, or a % of the amount', P.parseTarget('5 lakh', 1e6) === 5e5 && P.parseTarget('50%', 1e6) === 5e5 && P.parseTarget('12.5 %', 8e5) === 1e5);
check('inr: lakh / crore short form, Indian grouping in full', P.inr(1e6) === '₹10 L' && P.inr(1.5e7) === '₹1.5 Cr' && P.inr(85000) === '₹85,000' && P.inr(1234567, true) === '₹12,34,567' && P.inr(-250000) === '−₹2.5 L' && P.inr(12345678) === '₹1.23 Cr',
    [P.inr(1e6), P.inr(1.5e7), P.inr(85000), P.inr(1234567, true), P.inr(-250000), P.inr(12345678)]);
check('months: in words', P.months(24) === '2 years' && P.months(19) === '1 year 7 months' && P.months(6) === '6 months' && P.months(1) === '1 month');

// ── what the goal needs ──
const g = P.needed({ amount: 1e6, target: 5e5, years: 2 });
check('needed: ₹10 L + ₹5 L in 2 years = 22.5 % a year (√1.5 − 1)', near(g.rate, Math.sqrt(1.5) - 1, 1e-9) && g.goal === 1.5e6 && g.n === 24, g);
const gs = P.needed({ amount: 1e6, target: 5e5, years: 2, monthly: 10000 });
check('needed with a monthly top-up: solved exactly, profit over everything put in', gs.invested === 1.24e6 && gs.goal === 1.74e6 && near(P.fv(1e6, 10000, gs.rate, 24), 1.74e6, 1e-3) && gs.rate < g.rate, gs);
check('fv: no growth = what you put in', P.fv(1e5, 1000, 0, 12) === 112000);
const tx = P.taxOn(5e5, 1.5e6, 24, P.TAX), ts = P.taxOn(5e5, 1.5e6, 6, P.TAX);
check('taxOn: long-term above the exemption, short-term on all of it, costs on the sale', near(tx.tax, (5e5 - 125000) * 0.125) && near(ts.tax, 5e5 * 0.2) && near(tx.cost, 1.5e6 * 0.0015) && near(tx.net, 5e5 - tx.tax - tx.cost) && P.taxOn(-1e4, 9e5, 24).tax === 0);

// ── prices → returns ──
const rnd = P.rng(7);
function walk(mu, vol, beta, bench, len) {
    const c = [100];
    for (let i = 1; i < (len || 500); i++) {
        const z = (rnd() + rnd() + rnd() + rnd() - 2) * 1.73, mr = bench ? Math.log(bench[i] / bench[i - 1]) : 0;
        c.push(c[i - 1] * Math.exp(mu / 250 + beta * mr + vol / Math.sqrt(250) * z));
    }
    return c;
}
const bench = walk(0.12, 0.15, 0, null);
const sA = walk(0.04, 0.18, 1, bench), sB = walk(0.0, 0.25, 1.3, bench), sC = walk(0.02, 0.3, 0.7, bench).map((v, i) => i < 120 ? null : v);
sB[200] = null; sB[201] = null;   // a gap
const al = P.alignReturns([sA, sB, sC], bench);
check('alignReturns: one window for all, gaps carried, days before a listing take the market', al.L === 499 && al.proxied[0] === 0 && al.proxied[1] === 0 && al.proxied[2] === 120 && al.lr[2][10] === al.rb[10], al.proxied);
check('alignReturns: a carried gap gives the whole move on the day it resumes', near(al.lr[1][200 - al.start] + al.lr[1][201 - al.start] + al.lr[1][202 - al.start], Math.log(sB[202] / sB[199]), 1e-12));
// a new listing: 56 days of its own, swinging about 2.5 × the market — the days before take the market's move × its own swings
const sN = walk(0.1, 0.45, 1, bench).map((v, i) => i < 500 - 56 ? null : v), sT = walk(0.1, 0.45, 1, bench).map((v, i) => i < 500 - 10 ? null : v);
const aN = P.alignReturns([sA, sN, sT], bench);
const kN = aN.scale[1], iPre = 100;
check('alignReturns: a new listing (56 days) takes the market × its own swings before it listed', aN.own[1] === 55 && aN.proxied[1] === 444 && kN > 1.5 && kN <= 3 && near(aN.lr[1][iPre], aN.rb[iPre] * kN, 1e-12) && aN.scale[0] === 1, { own: aN.own, scale: aN.scale });
check('alignReturns: under 15 days of its own, or a year of it, the plain market move', aN.scale[2] === 1 && aN.lr[2][iPre] === aN.rb[iPre] && al.scale[2] === 1);
const stN = P.stats(aN.lr[1], aN.rb);
check('stats of a new listing: swings near its own, not the calm market\'s', stN.vol > P.stats(aN.rb, aN.rb).vol * 1.5, stN);
const stA = P.stats(al.lr[0], al.rb), stB = P.stats(al.lr[1], al.rb);
check('stats: volatility, beta against the market, growth over the window, the worst fall', stA.vol > 0.15 && stA.vol < 0.4 && stA.beta > 0.8 && stA.beta < 1.25 && stB.beta > stA.beta && stA.maxDD < 0 && stA.days === 499, [stA, stB]);
const cv = P.covariance(al.lr);
check('covariance: symmetric, variances on the diagonal, correlated through the market', cv.cov[0][1] === cv.cov[1][0] && near(cv.cov[0][0], stA.vol * stA.vol, 1e-9) && cv.rbar > 0.2, cv.rbar);

// ── expected growth ──
const e1 = P.expReturn({ score: 80, conf: 'high', secScore: 70, beta: 1.1, cagrHist: 0.25 }, { market: 0.12 });
const e2 = P.expReturn({ score: 30, conf: 'high', secScore: 35, beta: 1.1, cagrHist: -0.1 }, { market: 0.12 });
const e3 = P.expReturn({ score: 80, conf: 'low', secScore: 70, beta: 1.1, cagrHist: 0.25 }, { market: 0.12 });
check('expReturn: a strong call in a strong sector expects more than a weak one; low confidence counts less', e1.mu > e2.mu && e3.mu < e1.mu && e3.mu > e2.mu && e1.parts.length === 4, [e1.mu, e2.mu, e3.mu]);
check('expReturn: the parts add up to the estimate', near(e1.parts.reduce((s, p) => s + p.v, 0), e1.mu, 1e-12));
check('expReturn: a stronger market view lifts every stock; kept within −15 % … +35 %', P.expReturn({ score: 60, conf: 'medium', beta: 1 }, { market: 0.15 }).mu > P.expReturn({ score: 60, conf: 'medium', beta: 1 }, { market: 0.09 }).mu &&
    P.expReturn({ score: 100, conf: 'high', secScore: 100, beta: 1.6, cagrHist: 3 }, { market: 0.3 }).mu === 0.35);

// ── growing sectors ──
const secs = [
    { k: 'it', n: 'IT', score: 72, call: 68, dir: 1, quad: 'Leading', season: 1, buys: 3 },
    { k: 'bank', n: 'Bank', score: 61, call: 55, dir: 1, quad: 'Improving', season: 0, buys: 2 },
    { k: 'metal', n: 'Metal', score: 34, call: 38, dir: -1, quad: 'Lagging', season: -1, buys: 0 },
    { k: 'pharma', n: 'Pharma', score: 56, call: 60, dir: -1, quad: 'Weakening', season: 0, buys: 1 },
    { k: 'auto', n: 'Auto', score: 52, call: 50, dir: 1, quad: 'Lagging', season: 0, buys: 1 }
];
const rk = P.rankSectors(secs, 'balanced');
check('rankSectors: strongest first, with reasons', rk[0].k === 'it' && rk[rk.length - 1].k === 'metal' && rk[0].why.length >= 5 && rk[0].strength > rk[1].strength, rk.map((s) => s.k + ':' + s.strength));
check('rankSectors: falling sectors without buy calls are not eligible; careful also skips lagging ones', !rk.filter((s) => s.k === 'metal')[0].eligible && rk.filter((s) => s.k === 'auto')[0].eligible && !P.rankSectors(secs, 'careful').filter((s) => s.k === 'auto')[0].eligible);

// ── stocks ──
const cand = (sym, k, score, tone, conf, vol) => ({ sym, n: sym, k, score, tone, conf, vol, price: 100 });
const cands = [cand('I1', 'it', 82, 2, 'high', 0.25), cand('I2', 'it', 71, 1, 'high', 0.3), cand('I3', 'it', 64, 1, 'medium', 0.35), cand('I4', 'it', 50, 0, 'high', 0.2),
    cand('B1', 'bank', 66, 1, 'medium', 0.22), cand('B2', 'bank', 61, 1, 'low', 0.5), cand('B3', 'bank', 30, -2, 'high', 0.3),
    cand('M1', 'metal', 40, -1, 'high', 0.4), cand('P1', 'pharma', 63, 1, 'high', 0.2), cand('A1', 'auto', 62, 1, 'medium', 0.9)];
const pkB = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'auto' });
check('pickStocks (balanced): buy calls in the growing sectors, best first, no sell or hold calls', pkB.picks.length >= 5 && pkB.picks[0].sym === 'I1' && !pkB.picks.some((p) => p.tone <= 0) && !pkB.picks.some((p) => p.k === 'metal'), pkB.picks.map((p) => p.sym));
const pkC = P.pickStocks(cands, P.rankSectors(secs, 'careful'), { risk: 'careful', mode: 'auto' });
check('pickStocks (careful): low-confidence and wild stocks are left out, with the reason', !pkC.picks.some((p) => p.sym === 'B2' || p.sym === 'A1') && pkC.skipped.some((x) => x.sym === 'B2' && /confidence/.test(x.why)), pkC);
const lowOnly = cands.map((c) => Object.assign({}, c, { conf: 'low' }));
const pkL = P.pickStocks(lowOnly, P.rankSectors(secs, 'careful'), { risk: 'careful', mode: 'auto' });
check('pickStocks (careful, earnings not read): price-only calls are taken, with a note to read the earnings', pkL.picks.length >= 3 && pkL.notes.some((x) => /price-only/.test(x)), pkL);
const pkS = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'stocks', stocks: ['I1', 'M1'] });
check('pickStocks (your stocks): exactly yours, a sell call is kept with a note', pkS.picks.map((p) => p.sym).join() === 'I1,M1' && pkS.notes.some((x) => /M1 has a Reduce call/.test(x)), pkS);
const pkX = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'sectors', sectors: ['bank', 'metal'], exclude: ['B1'] });
check('pickStocks (your sectors): only those sectors, a falling one noted, a left-out stock stays out', pkX.picks.every((p) => p.k === 'bank') && !pkX.picks.some((p) => p.sym === 'B1') && pkX.notes.some((x) => /Metal is not a growing sector/.test(x)), pkX);
const pkM = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'auto', maxStocks: 3 });
check('pickStocks: at most the number you ask for', pkM.picks.length === 3);

// ── weights ──
const pj = P.project([0.5, 0.5, 0.2, 0.1], [0.3, 0.3, 0.3, 0.3], ['a', 'a', 'b', 'c'], 0.45, 0.95);
check('project: within the caps per stock and per sector, invested as far as they allow', pj.every((v) => v <= 0.3 + 1e-9) && pj[0] + pj[1] <= 0.45 + 1e-9 && near(pj.reduce((s, v) => s + v, 0), 0.95, 1e-6), pj);
const picks = pkB.picks.map((p, i) => Object.assign({}, p, { mu: 0.1 + 0.02 * (i % 3), k: p.k }));
const L5 = picks.map((p, i) => [sA, sB, sC][i % 3]);
const cv5 = P.covariance(P.alignReturns(L5, bench).lr);
const alB = P.allocate(picks, cv5.cov, { risk: 'balanced' });
const sumW = alB.w.reduce((s, v) => s + v, 0);
check('allocate: weights add up to all but the cash, every stock within its cap, every sector within its cap', near(sumW + alB.cash, 1, 1e-6) && near(alB.cash, P.RISK.balanced.cash, 1e-6) && alB.w.every((v) => v <= alB.cap + 1e-9) &&
    Object.values(picks.reduce((o, p, i) => { o[p.k] = (o[p.k] || 0) + alB.w[i]; return o; }, {})).every((v) => v <= alB.capS + 1e-9), alB);
check('allocate: no tiny positions (each 2 % or more)', alB.w.every((v) => v === 0 || v >= 0.02 - 1e-9), alB.w);
const two = P.allocate([{ score: 70, vol: 0.2, mu: 0.15, k: 'x' }, { score: 60, vol: 0.3, mu: 0.12, k: 'x' }], [[0.04, 0.02], [0.02, 0.09]], { risk: 'balanced' });
check('allocate: too few stocks for the limits — the limits are raised (and said), nothing extra left in cash', near(two.cash, 0.05, 1e-6) && two.notes.length === 1 && two.cap > 0.15, two);
const ca = P.allocate(picks, cv5.cov, { risk: 'careful' }), bo = P.allocate(picks, cv5.cov, { risk: 'bold' });
check('allocate: careful keeps more cash than bold', ca.cash > bo.cash);
const pf = P.portfolio(alB.w, picks.map((p) => p.mu), cv5.cov, alB.cash);
check('portfolio: expected growth = weighted growth + cash interest; risk below the riskiest stock', near(pf.mu, alB.w.reduce((s, w, i) => s + w * picks[i].mu, 0) + alB.cash * P.TAX.cashRate, 1e-9) && pf.vol < Math.sqrt(Math.max(...picks.map((p, i) => cv5.cov[i][i]))));

// ── the simulation ──
const bl = P.blocks(al.lr, [0.15, 0.12, 0.2]);
check('blocks: every 21-day stretch, re-centred on each stock\'s expected growth', bl.S === al.L - 20 && bl.n === 3 &&
    [0, 1, 2].every((i) => { let s = 0; for (let k = 0; k < bl.S; k++) s += Math.log(1 + bl.R[k * 3 + i]); return near(Math.exp(s / bl.S * 12) - 1, [0.15, 0.12, 0.2][i], 1e-9); }));
const noCost = Object.assign({}, P.TAX, { cost: 0 });
const one = P.simulate({ bl, w: [1, 0, 0], cash: 0, amount: 1e6, target: 5e5, months: 24, maxMonths: 36, paths: 4000, seed: 3, tax: noCost });
check('simulate: a typical future grows at the expected rate (within simulation error)', Math.abs((Math.pow(one.atH.p50 / 1e6, 0.5) - 1) - 0.15) < 0.03, one.atH.p50);
const sim = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 5e5, months: 24, maxMonths: 48, paths: 3000, seed: 11 });
const sim2 = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 5e5, months: 24, maxMonths: 48, paths: 3000, seed: 11 });
check('simulate: the same seed gives the same futures', sim.pHit === sim2.pHit && sim.atH.p50 === sim2.atH.p50 && sim.bands.p50.join() === sim2.bands.p50.join());
check('simulate: bands in order every month, month 0 = what you put in less the buying cost', sim.bands.p5.every((v, i) => v <= sim.bands.p25[i] && sim.bands.p25[i] <= sim.bands.p50[i] && sim.bands.p50[i] <= sim.bands.p75[i] && sim.bands.p75[i] <= sim.bands.p95[i]) &&
    near(sim.bands.p50[0], 1e6 * (1 - P.TAX.cost), 1));
check('simulate: the chance of having reached the goal only grows with time; the date\'s chance is on that curve', sim.hit.every((v, i) => !i || v >= sim.hit[i - 1]) && sim.pHit === sim.hit[24] && sim.hit[0] === 0);
check('simulate: "touched by the date" ≥ "still above it on the date"', sim.pHit >= sim.pAt - 1e-9);
check('simulate: stay invested = the first month the chance reaches the level', sim.holdFor(0.3) === sim.hit.findIndex((v) => v >= 0.3) && (sim.holdFor(0.99) === null || sim.hit[sim.holdFor(0.99)] >= 0.99));
check('simulate: falls on the way are drops (negative), 1 in 10 worse than the typical one', sim.dd.med < 0 && sim.dd.p10 <= sim.dd.med);
const easy = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 1e5, months: 24, maxMonths: 48, paths: 2000, seed: 5 });
const hard = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 2e6, months: 24, maxMonths: 48, paths: 2000, seed: 5 });
check('simulate: a smaller goal is more likely, and is reached sooner', easy.pHit > sim.pHit && sim.pHit > hard.pHit && (easy.medHit || 99) <= (sim.medHit || 99), [easy.pHit, sim.pHit, hard.pHit]);
const longer = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 5e5, months: 36, maxMonths: 60, paths: 3000, seed: 11 });
check('simulate: more time = a better chance', longer.pHit > sim.pHit, [sim.pHit, longer.pHit]);
const taxed = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 5e5, months: 24, maxMonths: 48, paths: 3000, seed: 11, afterTax: true });
check('simulate: a goal after tax is harder to reach', taxed.pHit < sim.pHit);
const shocked = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, target: 5e5, months: 24, maxMonths: 48, paths: 3000, seed: 11, shock: { size: -0.2, months: 3, beta: [1, 1.2, 0.8] } });
check('simulate: a 20 % market fall at the start lowers the chance and the typical value at 3 months', shocked.pHit < sim.pHit && shocked.bands.p50[3] < sim.bands.p50[3] * 0.9, [shocked.bands.p50[3], sim.bands.p50[3]]);
const sip = P.simulate({ bl, w: [0.4, 0.3, 0.25], cash: 0.05, amount: 1e6, monthly: 20000, target: 5e5, months: 24, maxMonths: 48, paths: 2000, seed: 11 });
check('simulate: top-ups add to what you put in each month', sip.invested[12] === 1e6 + 12 * 20000 && sip.bands.p50[24] > sim.bands.p50[24] && sip.cagr.p50 === null);
check('verdict: bands of the chance', P.verdict(0.8).k === 'likely' && P.verdict(0.6).k === 'possible' && P.verdict(0.3).k === 'stretch' && P.verdict(0.1).k === 'unlikely');

// ── reality check ──
const days = [], nc = [];
for (let i = 0; i < 3000; i++) { days.push(18000 + Math.floor(i * 7 / 5)); nc.push(100 * Math.pow(1.12, i / 250)); }
const rc = P.rollingCagr(days, nc, 2);
check('rollingCagr: a steady 12 % a year shows 12 % in every 2-year period', rc.n > 100 && Math.abs(rc.p50 - Math.pow(1.12, 365.25 / 350) + 1) < 0.02 && rc.share(0.25) === 0 && rc.share(0.05) === 1, rc.p50);

// ── what if ──
const vs = P.variants({ amount: 1e6, target: 5e5, years: 2, monthly: 0, risk: 'balanced', market: 'normal' }, sim);
check('variants: longer, shorter, top-up, other risk levels, market views, a shock', ['y+1', 'y-1', 'sip', 'risk-careful', 'risk-bold', 'mkt-c', 'mkt-s', 'shock'].every((k) => vs.some((v) => v.k === k)) &&
    vs.filter((v) => v.k === 'y+1')[0].inp.years === 3 && vs.filter((v) => v.k === 'sip')[0].inp.monthly === 10000, vs.map((v) => v.k));
const vs2 = P.variants({ amount: 1e6, target: 2e6, years: 2, monthly: 0, risk: 'balanced', market: 'normal' }, hard);
check('variants: a hard goal offers a smaller goal and a bigger amount', vs2.some((v) => v.k === 't70' && v.inp.target < 2e6) && vs2.some((v) => v.k === 'amt' && v.inp.amount > 1e6), vs2.map((v) => v.k + ':' + JSON.stringify(v.inp)));

// ── buying and selling ──
const od = P.orders(1e6, [{ sym: 'A', n: 'A', k: 'x', price: 1234.5 }, { sym: 'B', n: 'B', k: 'y', price: 333 }], [0.6, 0.35]);
check('orders: whole shares at today\'s prices, the rest in cash', od.rows[0].qty === 486 && od.rows[1].qty === 1051 && near(od.invested + od.cash, 1e6, 1e-6) && od.cash > 50000, od);
check('buySchedule: all now, or 40 / 30 / 30 over six weeks', P.buySchedule('now', 100).length === 1 && P.buySchedule('steps', 100).map((x) => x.d + ':' + x.share).join() === '100:0.4,121:0.3,142:0.3');
const ex = P.exitFor({ price: 200, vol: 0.3, plan: { stop: 180, target: 240, entry: 190 } }, 0.2, 2, 'balanced');
const ex2 = P.exitFor({ price: 200, vol: 0.3, plan: null }, 0.2, 2, 'careful');
check('exitFor: the call\'s stop and target, the price that meets the goal on its own, a trailing stop by risk level', ex.stop === 180 && ex.target === 240 && ex.entry === 190 && near(ex.goalPrice, 200 * 1.44, 1e-9) && near(ex.trail, 0.18) && ex2.trail < ex.trail && ex2.stop < 200 && ex2.target === null);

// ── tracking a saved plan ──
const plan = { amount: 1e6, monthly: 0, target: 3e5, start: 20000, holdFor: 18, cash: 20000, bands: sim.bands,
    holdings: [{ sym: 'A', n: 'Alpha', qty: 100, buy: 5000, exit: { stop: 4500, target: 6000, trail: 0.15 } }, { sym: 'B', n: 'Beta', qty: 900, buy: 500, exit: { stop: 450, target: null, trail: 0.15 } }] };
const tk = P.track(plan, { A: 6100, B: 440 }, { A: 6200, B: 560 }, 20000 + 61, { B: { tone: -1, secDir: -1 } });
check('track: value now, profit against what was put in, months since the start', near(tk.value, 20000 + 100 * 6100 + 900 * 440) && near(tk.gain, tk.value - 1e6) && near(tk.months, 61 / 30.4375, 1e-9));
check('track: sell signals — target reached, stop hit, call turned, sector turned', ['target', 'stop', 'call', 'sector'].every((k) => tk.signals.some((s) => s.k === k)) && tk.signals.filter((s) => s.k === 'stop')[0].sym === 'B', tk.signals.map((s) => s.k));
check('track: where it stands against the plan\'s futures', tk.pos && ['ahead', 'on', 'behind', 'far'].indexOf(tk.pos.k) >= 0 && tk.band && tk.band.p25 <= tk.band.p75);
const tk2 = P.track(Object.assign({}, plan, { holdings: [Object.assign({}, plan.holdings[0], { sold: 7000 })], cash: 600000 }), { A: 5000 }, { A: 7000 }, 20000 + 400, {});
check('track: a sold stock counts at its sale price; the goal reached is the first signal; past the planned time is flagged', near(tk2.value, 600000 + 700000) && tk2.signals[0].k === 'goal' && near(tk2.realized, 200000));
const tk3 = P.track(Object.assign({}, plan, { cash: 0 }), { A: 4000, B: 400 }, { A: 5000, B: 500 }, 20000 + 600, {});
check('track: well behind the plan and past its time', tk3.signals.some((s) => s.k === 'time') && tk3.pos.tone < 0);
const tk4 = P.track(Object.assign({}, plan, { holdings: [{ sym: 'A', n: 'Alpha', qty: 100, buy: 5000, exit: { stop: 4000, trail: 0.15 } }] }), { A: 5200 }, { A: 6500 }, 20010, {});
check('track: the trailing stop fires after a rise and a fall from the high', tk4.signals.some((s) => s.k === 'trail'));
const tk0 = P.track(Object.assign({}, plan, { holdings: [{ sym: 'A', n: 'Alpha', qty: 196, buy: 5000, exit: { stop: 4000 } }], cash: 20000 }), { A: 5000 }, { A: 5000 }, 20000, {});
check('track: on the first day the plan is "On track", not ahead', tk0.pos.k === 'on' && tk0.months === 0, tk0.pos);
check('inr: a rounding crumb below zero shows no minus', P.inr(-0.3) === '₹0' && P.inr(-0.6) === '−₹1');
check('bandAt: between two months', near(P.bandAt({ p5: [0, 10] }, 0.25).p5, 2.5));


// ── sector modes, added stocks ──
const pk1 = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'one', sectors: ['it', 'bank'] });
check('pickStocks (one sector): only the first sector you chose, its recommended stocks (more than the usual 2–3), a note that it is all in one sector', pk1.picks.every((p) => p.k === 'it') && pk1.picks.length === 3 && pk1.notes.some((x) => /All in one sector/.test(x)), pk1.picks.map((p) => p.sym));
const pkA = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'all' });
const secA = pkA.picks.map((p) => p.k);
check('pickStocks (all sectors): one stock — the best — in every sector with a buy call; the note says which have none and where no stock passed', new Set(secA).size === secA.length && ['it', 'bank', 'pharma'].every((k) => secA.indexOf(k) >= 0) && secA.indexOf('metal') < 0 && secA.indexOf('auto') < 0 &&
    pkA.picks.filter((p) => p.k === 'it')[0].sym === 'I1' && pkA.notes.some((x) => /best stock in each of 3 sectors.*1 sector has no buy call today.*Auto: no stock passed/.test(x)), [pkA.picks.map((p) => p.sym), pkA.notes]);
const pkAd = P.pickStocks(cands, rk, { risk: 'balanced', mode: 'auto', maxStocks: 3, add: ['A1', 'M1', 'ZZ.NS', 'I1'], boost: { A1: 1 } });
check('pickStocks: stocks you add come on top of the planner\'s (not counted in the most), boosters marked, a sell call noted, unknown ones noted, no duplicates',
    pkAd.picks.length === 5 && pkAd.picks.filter((p) => p.sym === 'A1')[0].booster && pkAd.picks.filter((p) => p.sym === 'I1').length === 1 && pkAd.notes.some((x) => /M1 has a Reduce call/.test(x)) && pkAd.notes.some((x) => /ZZ \(added by you\)/.test(x)), [pkAd.picks.map((p) => p.sym), pkAd.notes]);
const ss = P.sectorStocks(cands, 'bank', { risk: 'careful', exclude: ['B1'] });
check('sectorStocks: the sector\'s stocks best first, with why one is not used', ss.map((x) => x.sym).join() === 'B1,B2,B3' && ss[0].why === 'left out by you' && /swings|confidence/.test(ss[1].why) && /Sell/.test(ss[2].why), ss);

// ── your own mix ──
const base = [0.3, 0.2, 0.25, 0.2];
const ad = P.adjust(base, { 0: 0.4 }, 0.95);
check('adjust: the share you set stays, the others share the rest in the planner\'s proportions', near(ad.w[0], 0.4) && near(ad.w[1] / ad.w[2], 0.2 / 0.25, 1e-5) && near(ad.w.reduce((s, v) => s + v, 0), 0.95, 1e-6) && near(ad.cash, 0.05, 1e-6), ad);
const ad2 = P.adjust(base, { 0: 0.6, 1: 0.6 }, 0.9);
check('adjust: shares that add up to more than the money in shares are scaled down, said in a note', near(ad2.w[0], 0.45) && near(ad2.w[1], 0.45) && ad2.w[2] === 0 && ad2.scaled && /scaled down/.test(ad2.notes[0]), ad2);
const ad3 = P.adjust(base, { 0: 0.1, 1: 0.1, 2: 0.1, 3: 0.1 }, 0.95);
check('adjust: every share set → the rest stays in cash, said', near(ad3.cash, 0.6, 1e-6) && /more stays in cash/.test(ad3.notes[0]), ad3);
const ad4 = P.adjust([0, 0, 0.5], { 2: 0.3 }, 0.9);
check('adjust: stocks the planner gave nothing share the rest equally', near(ad4.w[0], 0.3) && near(ad4.w[1], 0.3), ad4);
const sl = P.sectorLocks([0.1, 0.3, 0.2], ['it', 'it', 'bank'], 'it', 0.2);
check('sectorLocks: a sector\'s new share split by its stocks\' proportions', near(sl[0], 0.05) && near(sl[1], 0.15) && sl[2] === undefined, sl);
const mn = P.mixNotes([0.3, 0.1, 0.25], ['it', 'it', 'bank'], ['TCS', 'INFY', 'HDFC'], 0.15, 0.3, 0.35);
check('mixNotes: a stock and a sector above the limits, a lot of cash', mn.length === 4 && /TCS holds 30\.0%/.test(mn[0]) && mn.some((x) => /it holds 40\.0%/.test(x)) && /in cash/.test(mn[3]), mn);

// ── boosters ──
const bc = [Object.assign(cand('H1', 'it', 75, 1, 'high', 0.42), { beta: 1.45, ret3: 0.18, cagrHist: 0.3, secScore: 70 }),
    Object.assign(cand('H2', 'it', 70, 1, 'medium', 0.4), { beta: 1.3, ret3: 0.1, secScore: 70 }),
    Object.assign(cand('H3', 'it', 68, 1, 'medium', 0.4), { beta: 1.25, ret3: 0.05, secScore: 70 }),
    Object.assign(cand('L1', 'bank', 80, 2, 'high', 0.2), { beta: 0.7, ret3: 0.1 }),
    Object.assign(cand('S1', 'auto', 70, -1, 'high', 0.5), { beta: 1.5 }),
    Object.assign(cand('Q1', 'bank', 56, 0, 'high', 0.4), { beta: 1.3 }),
    Object.assign(cand('Q2', 'bank', 62, 0, 'high', 0.4), { beta: 1.35, ret3: 0.3, secScore: 60 }),
    Object.assign(cand('IN', 'it', 90, 2, 'high', 0.4), { beta: 1.6 })];
const bo1 = P.boosters(bc, { IN: 1 }, { market: 0.12, portMu: 0.13 });
check('boosters: high beta and / or faster than the plan, buy calls (or a strong Hold), not already in the plan, at most 2 a sector, best first, with reasons',
    bo1[0].sym === 'H1' && bo1[0].kind === 'both' && bo1.map((x) => x.sym).sort().join() === 'H1,H2,Q2' && bo1[0].mu > 0.14 && bo1[0].why.some((w) => /Beta 1\.45/.test(w.t)) && bo1[0].why.some((w) => /Up 18% in 3 months/.test(w.t)) && bo1[0].boost > bo1[1].boost, bo1.map((x) => x.sym + ':' + x.kind + ':' + x.boost));
const bo2 = P.boosters(bc.concat([Object.assign(cand('G1', 'pharma', 80, 2, 'high', 0.25), { beta: 0.95, cagrHist: 0.4, secScore: 75 }), Object.assign(cand('G2', 'fmcg', 70, 1, 'high', 0.2), { beta: 0.6, cagrHist: 0.5 })]), { IN: 1 }, { market: 0.12, portMu: 0.13 });
check('boosters: a fast grower that moves with the market counts as "growth"; a low-beta one does not', bo2.some((x) => x.sym === 'G1' && x.kind === 'growth') && !bo2.some((x) => x.sym === 'G2'), bo2.map((x) => x.sym + ':' + x.kind));
const sw = P.swapFor({ sym: 'H1', k: 'it' }, [{ sym: 'I1', k: 'it', mu: 0.2 }, { sym: 'I2', k: 'it', mu: 0.12 }, { sym: 'B1', k: 'bank', mu: 0.08 }]);
const sw2 = P.swapFor({ sym: 'Z', k: 'auto' }, [{ sym: 'I1', k: 'it', mu: 0.2 }, { sym: 'B1', k: 'bank', mu: 0.08 }, { sym: 'X', k: 'bank', mu: 0.01, booster: true }]);
check('swapFor: the slowest grower of the same sector, else of the plan (never another booster)', sw === 1 && sw2 === 1, [sw, sw2]);

// ── the trade book ──
const D0 = 20089;   // 1 Jan 2025
const tbX = P.buyTrades(1e6, [{ sym: 'A', n: 'A', k: 'x', qty: 600, price: 1000 }, { sym: 'B', n: 'B', k: 'y', qty: 800, price: 500 }], D0, P.TAX);
check('buyTrades: the money in, then whole-share buys whose cost (0.15 %) fits — the largest gives up a share when it does not',
    tbX[0].side === 'DEPOSIT' && tbX[0].amount === 1e6 && tbX.filter((x) => x.side === 'BUY').length === 2 && tbX[1].qty === 598 && tbX[2].qty === 800 && tbX[1].why === 'Plan buy', tbX);
const tb = P.buyTrades(1e6, [{ sym: 'A', n: 'A', k: 'x', qty: 600, price: 1000 }, { sym: 'B', n: 'B', k: 'y', qty: 700, price: 500 }], D0, P.TAX);
let bk = P.book(tb, P.TAX);
check('book: cash after buys and costs, shares and what they cost', near(bk.cash, 1e6 - 600000 - 350000 - 900 - 525, 1e-6) && bk.pos.A.qty === 600 && near(bk.pos.A.avg, 1000) && bk.deposits === 1e6 && bk.nBuy === 2 && bk.start === D0, bk);
const tr2 = tb.concat([{ day: D0 + 100, side: 'BUY', sym: 'A', n: 'A', qty: 100, price: 1200, cost: 0 }, { day: D0 + 400, side: 'SELL', sym: 'A', n: 'A', qty: 650, price: 1500, cost: 0 },
    { day: D0 + 120, side: 'SELL', sym: 'B', n: 'B', qty: 700, price: 450, cost: 0 }]);
bk = P.book(tr2, P.TAX);
// A: 600 bought day 0 at 1000 (held 400 d → long-term: 600 × 500 = 300,000) + 50 of the day-100 lot at 1200 (300 d → short-term 50 × 300 = 15,000); B: −35,000 short-term (FY 2025)
check('book: sales use the oldest shares first; long-term after 365 days; realized gains', bk.pos.A.qty === 50 && near(bk.pos.A.avg, 1200) && near(bk.realized, 300000 + 15000 - 35000) && near(bk.fy[2025].lt, 300000) && near(bk.fy[2025].st, 15000 - 35000), bk.fy);
check('book: tax per financial year — a short-term loss offsets long-term gains, the exemption once', near(bk.tax, (300000 + 15000 - 35000 - 125000) * 0.125), bk.tax);
check('fyOf: April–March', P.fyOf(D0) === 2024 && P.fyOf(D0 + 100) === 2025);
check('bookValue: cash + shares at today\'s prices (a missing price counts at cost)', near(P.bookValue(bk, { A: 2000 }), bk.cash + 50 * 2000) && near(P.bookValue(bk, {}), bk.cash + 50 * 1200));

// ── drift and rebalancing ──
const tgt = { A: 0.6, B: 0.35 };
const b0 = P.book(tb, P.TAX), dr0 = P.drift(b0, { A: 1000, B: 500 }, tgt);
check('drift: on the day of the buy the mix is close to the plan', dr0.max < 0.01, dr0);
const dr1 = P.drift(b0, { A: 1600, B: 400 }, tgt);
check('drift: after A rose 60 % and B fell, A is well above its share', dr1.max > 0.1 && dr1.rows.filter((r) => r.sym === 'A')[0].drift > 0.1, dr1);
const rb = P.rebalance(tb, { A: 1600, B: 400 }, tgt, { day: D0 + 200, threshold: 0.02, t: P.TAX });
const rbA = rb.rows.filter((r) => r.sym === 'A')[0], rbB = rb.rows.filter((r) => r.sym === 'B')[0];
const bAfter = P.book(tb.concat(rb.trades), P.TAX), dAfter = P.drift(bAfter, { A: 1600, B: 400 }, tgt);
check('rebalance: sells what grew above its share, buys what fell below, back within a point of the plan, cash never below zero',
    rbA.side === 'SELL' && rbB.side === 'BUY' && rb.trades[0].side === 'SELL' && dAfter.max < 0.01 && rb.cashAfter >= 0 && bAfter.cash >= -1e-6 && rb.costs > 0 && rb.turnover > 0, [rb.rows, dAfter.max, rb.cashAfter]);
const rb0 = P.rebalance(tb, { A: 1600, B: 400 }, tgt, { day: D0 + 200, threshold: 0, t: P.TAX }), d0r = P.drift(P.book(tb.concat(rb0.trades), P.TAX), { A: 1600, B: 400 }, tgt);
check('rebalance: the cash whole shares leave over is spent a share at a time — every stock and the cash within half a share of the mix', d0r.rows.every((r) => Math.abs(r.drift) * d0r.value <= 1600 / 2 + 1) && Math.abs(d0r.cash.now - d0r.cash.target) * d0r.value <= 1600 && rb0.cashAfter >= 0, [d0r, rb0.cashAfter]);
check('rebalance: the tax estimate of the sales (short-term, within the year)', rb.taxEst > 0 && near(rb.taxEst, rbA.tq * 600 * 0.2, 1), rb.taxEst);
const rbC = P.rebalance(tb.concat([{ day: D0 + 5, side: 'DEPOSIT', amount: 200000, why: 'Top-up' }]), { A: 1000, B: 500 }, tgt, { day: D0 + 10, threshold: 0.02, t: P.TAX });
const dC = P.drift(P.book(tb.concat([{ day: D0 + 5, side: 'DEPOSIT', amount: 200000, why: 'Top-up' }]), P.TAX), { A: 1000, B: 500 }, tgt);
check('rebalance: extra cash (a top-up) goes to the stocks below their share even within the threshold; the cash gap counts in the drift',
    dC.max > 0.1 && near(dC.cash.target, 0.05, 1e-9) && rbC.trades.filter((x) => x.side === 'BUY').length === 2 && rbC.rows.every((r) => !r.side || r.side === 'BUY') && rbC.cashAfter < 0.07 * rbC.value, [dC, rbC.rows, rbC.cashAfter]);
const rbS = P.rebalance(tb, { A: 1010, B: 495 }, tgt, { day: D0 + 10, threshold: 0.02 });
check('rebalance: nothing to do when every stock is within the threshold', rbS.trades.length === 0, rbS.rows);
const rbX = P.rebalance(tb, { A: 1000, B: 500, C: 250 }, { A: 0.6, C: 0.35 }, { day: D0 + 10, threshold: 0.02, meta: { C: { n: 'Charlie', k: 'z' } } });
check('rebalance: a stock leaving the mix is sold in full, a new one is bought with that money', rbX.trades.some((x) => x.side === 'SELL' && x.sym === 'B' && x.qty === 700) && rbX.trades.some((x) => x.side === 'BUY' && x.sym === 'C' && x.n === 'Charlie' && x.qty > 1300), rbX.trades);

// ── the value every day, against Nifty ──
const rdays = [D0 - 1, D0, D0 + 1, D0 + 2, D0 + 3];
const px = { A: [990, 1000, 1100, 1100, 1200], B: [500, 500, 450, null, 500] }, nifty = [100, 100, 110, 105, 120];
const rp = P.replay(tb.concat([{ day: D0 + 2, side: 'DEPOSIT', amount: 10000, why: 'Top-up' }]), rdays, (s, i) => px[s][i], (i) => nifty[i]);
check('replay: starts on the first trade day, the closes carried forward over a gap', rp.length === 4 && rp[0].day === D0 && near(rp[1].v, b0.cash + 600 * 1100 + 700 * 450) && near(rp[2].v, b0.cash + 10000 + 600 * 1100 + 700 * 450), rp);
check('replay: the same money in Nifty on the same days', near(rp[1].nifty, 1e6 * 1.1) && near(rp[3].nifty, (1e6 / 100 + 10000 / 105) * 120) && rp[3].dep === 1010000, rp.map((x) => x.nifty));

// ── tracking with a book ──
const tkB = P.track({ amount: 1e6, monthly: 10000, target: 3e5, start: D0, holdFor: 18, bands: sim.bands, cash: b0.cash, deposits: 1e6, topups: 0, drift: 0.07, realizedBook: 5000,
    holdings: [{ sym: 'A', n: 'A', qty: 598, buy: 1000, exit: { stop: 800 } }, { sym: 'B', n: 'B', qty: 800, buy: 500, exit: { stop: 400 } }] }, { A: 1000, B: 500 }, { A: 1000, B: 500 }, D0 + 70, {});
check('track (book): invested = the money actually put in, booked gains counted, drift and a missed top-up flagged', near(tkB.invested, 1e6) && tkB.realized === 5000 && tkB.signals.some((s) => s.k === 'rebalance' && /7 points/.test(s.t)) && tkB.signals.some((s) => s.k === 'topup' && /2 months/.test(s.t)), tkB.signals);
const tkR = P.track({ amount: 1e6, target: 3e5, start: D0, bands: sim.bands, cash: 0, lastRebal: D0, holdings: [] }, {}, {}, D0 + 95, {});
check('track (book): three months since the mix was set → check it', tkR.signals.some((s) => s.k === 'rebalance' && /Three months/.test(s.t)), tkR.signals);

// ── why: where the growth comes from ──
const eA = P.expReturn({ score: 70, conf: 'medium', secScore: 60, beta: 1.3, cagrHist: 0.4 }, { market: 0.12, rf: 0.065 }), eB = P.expReturn({ score: 40, conf: 'low', secScore: 45, beta: 0.8 }, { market: 0.12, rf: 0.065 });
check('expReturn: the split adds up to the expected growth (with and without its own history)',
    near(Object.keys(eA.split).reduce((a, k) => a + eA.split[k], 0), eA.mu, 1e-12) && near(Object.keys(eB.split).reduce((a, k) => a + eB.split[k], 0), eB.mu, 1e-12) && eA.split.tilt > 0 && eB.split.tilt < 0, [eA.split, eB.split]);
const gbr = P.growthBridge([{ split: eA.split }, { split: eB.split }], [0.6, 0.35], { cash: 0.05, cashRate: 0.065, vol: 0.25, typical: 0.13, years: 2 });
check('growthBridge: the rows add up to the plan\'s average growth; swings, costs and the rest lead to the typical growth',
    near(gbr.rows.reduce((a, r) => a + r.v, 0), gbr.mean, 1e-12) && near(gbr.mean, 0.6 * eA.mu + 0.35 * eB.mu + 0.05 * 0.065, 1e-12) && gbr.drag < 0 && gbr.costs < 0 &&
    near(gbr.mean + gbr.drag + gbr.costs + gbr.other, 0.13, 1e-12) && gbr.rows[0].k === 'mkt' && gbr.rows.some(r => r.k === 'cash'), gbr);

// ── hedges in the trade book ──
const hb0 = [{ day: 20000, side: 'DEPOSIT', amount: 1e6, why: 'Start' }, { day: 20000, side: 'BUY', sym: 'A', n: 'A', qty: 100, price: 9000, cost: 0 },
    { day: 20010, side: 'HEDGE_OPEN', hid: 'h1', k: 'put', n: 'Protective put', legs: [{ side: 'buy', type: 'put', K: 24700 }], units: 65, paid: 6500, cost: 40, expiry: 20040 }];
const hbk = P.book(hb0, P.TAX);
check('book: a hedge opened takes its premium and costs from the cash and stays open', near(hbk.cash, 1e6 - 9e5 - 6540, 1e-6) && hbk.openHedges.length === 1 && hbk.hedgePL === 0 && hbk.hedgeTax === 0, { cash: hbk.cash, open: hbk.openHedges.length });
const hb1 = P.book(hb0.concat([{ day: 20030, side: 'HEDGE_CLOSE', hid: 'h1', value: 26000, cost: 40 }]), P.TAX);
check('book: closing it brings its value back; profit = value − premium − costs; taxed as F&O income at the slab rate',
    near(hb1.cash, 1e6 - 9e5 - 6540 + 25960, 1e-6) && hb1.openHedges.length === 0 && near(hb1.hedgePL, 26000 - 6500 - 80, 1e-6) && near(hb1.hedgeTax, (26000 - 6580) * 0.3, 1e-6) && near(hb1.tax, hb1.stockTax + hb1.hedgeTax, 1e-9), hb1);
const hb2 = P.book(hb0.concat([{ day: 20030, side: 'HEDGE_CLOSE', hid: 'h1', value: 0, cost: 0 }]), Object.assign({}, P.TAX, { fo: 0.2 }));
check('book: a hedge that expired worthless is a loss, no tax; closing twice counts once', hb2.hedgePL === -6540 && hb2.hedgeTax === 0 &&
    P.book(hb0.concat([{ day: 20030, side: 'HEDGE_CLOSE', hid: 'h1', value: 100, cost: 0 }, { day: 20031, side: 'HEDGE_CLOSE', hid: 'h1', value: 9999, cost: 0 }])).hedgePL === 100 - 6540);
check('bookValue: the open hedges\' value on top', near(P.bookValue(hbk, { A: 9100 }, 8000), hbk.cash + 100 * 9100 + 8000, 1e-6) && near(P.bookValue(hbk, { A: 9100 }), hbk.cash + 910000, 1e-6));
const rph = P.replay(hb0.concat([{ day: 20030, side: 'HEDGE_CLOSE', hid: 'h1', value: 26000, cost: 40 }]), [20000, 20010, 20020, 20030], () => 9000, () => 100, (h, i) => i === 2 ? 15000 : null);
check('replay: an open hedge at its value that day (else what it cost), then the cash from closing it',
    near(rph[1].v, 1e6 - 6540 + 6500, 1e-6) && near(rph[2].v, 1e6 - 6540 + 15000, 1e-6) && near(rph[3].v, 1e6 - 6540 + 25960, 1e-6), rph.map(r => r.v));

// ── backtest: had you bought it on a past day ──
check('addMonths: the last day of a shorter month', P.addMonths(Date.UTC(2024, 0, 31) / 864e5, 1) === Date.UTC(2024, 1, 29) / 864e5 && P.addMonths(Date.UTC(2024, 10, 15) / 864e5, 3) === Date.UTC(2025, 1, 15) / 864e5);
check('xirr: 10 % in a year; flows on the way; nothing to solve → null', near(P.xirr([{ day: 0, amount: -100 }, { day: 365, amount: 110 }]), 0.1, 1e-7) &&
    (() => { const r = P.xirr([{ day: 0, amount: -100 }, { day: 180, amount: -100 }, { day: 365, amount: 230 }]); let v = 0; [[0, -100], [180, -100], [365, 230]].forEach(([d, a]) => { v += a / Math.pow(1 + r, d / 365); }); return Math.abs(v) < 1e-6 && r > 0.1; })() &&
    P.xirr([{ day: 0, amount: -100 }]) === null && P.xirr([{ day: 0, amount: 100 }, { day: 10, amount: 50 }]) === null);
const BD0 = Date.UTC(2023, 0, 2) / 864e5, bdays = Array.from({ length: 400 }, (_, i) => BD0 + i);
const zt = Object.assign({}, P.TAX, { cost: 0, cashRate: 0 });
const lin = bdays.map((_, i) => 100 + i * 100 / 399), flat = bdays.map(() => 50);
const b1 = P.backtest({ days: bdays, px: { A: lin, B: flat }, bench: lin, w: { A: 0.5, B: 0.5 }, amount: 100000, start: 0, how: 'once', t: zt, meta: { A: { n: 'Alpha' } } });
check('backtest once: bought on the day in the mix, value at the end, its gain per stock', b1.buys === 2 && near(b1.value, 500 * 200 + 1000 * 50, 1e-6) && near(b1.gain, 50000, 1e-6) && near(b1.ret, 0.5, 1e-9) &&
    b1.stocks[0].n === 'Alpha' && b1.stocks[0].qty === 500 && near(b1.stocks[0].avg, 100) && near(b1.stocks[0].ret, 1) && b1.stocks[1].ret === 0 && b1.deposits === 100000, b1);
check('backtest once: Nifty twin (the same buys in Nifty) and Nifty with all the money; money-weighted return a year', near(b1.niftyOnce.value, 200000, 1e-6) && near(b1.nifty.value, 50000 * 2 + 50000 * 2, 1e-6) &&
    near(b1.xirr, Math.pow(1.5, 365 / 399) - 1, 1e-6) && b1.maxDD === 0 && b1.worst.gain === 0, [b1.nifty, b1.niftyOnce, b1.xirr]);
// a stock that halves and comes back: averaging buys cheaper
const vee = bdays.map((d, i) => i < 31 ? 100 : i < 200 ? 50 : 100);
const vOnce = P.backtest({ days: bdays, px: { A: vee }, bench: vee, w: { A: 1 }, amount: 100000, start: 0, how: 'once', t: zt });
const vMon = P.backtest({ days: bdays, px: { A: vee }, bench: vee, w: { A: 1 }, amount: 100000, start: 0, how: 'monthly', n: 2, t: zt });
check('backtest monthly: two monthly buys at 100 and 50 → average cost 66.7, value 150,000 where buying once is back at 100,000', near(vOnce.value, 100000) && vMon.buys === 2 && near(vMon.stocks[0].avg, 100000 / 1500, 1e-9) && near(vMon.value, 150000) &&
    near(vMon.stocks[0].avgCut, 100000 / 1500 / 100 - 1, 1e-9) && vMon.done.k === 2 && vOnce.maxDD < -0.49, [vOnce.value, vMon.value, vMon.stocks[0]]);
check('backtest monthly: the twin puts each buy in Nifty the same day; deep fall measured on the growth, not the money added', near(vMon.nifty.value, 150000) && vMon.maxDD > -0.5 && vMon.trades.filter(x => x.side === 'BUY').every(x => x.why === 'Monthly buy'));
const vAll = P.backtest({ days: bdays, px: { A: vee }, bench: vee, w: { A: 1 }, amount: 100000, start: 0, how: 'monthly', n: 0, t: zt });
check('backtest monthly: "every month to the end" = one buy a month in the window', vAll.done.of === 14 && vAll.done.k === 14 && vAll.buys === 14, vAll.done);
const v24 = P.backtest({ days: bdays, px: { A: vee }, bench: vee, w: { A: 1 }, amount: 100000, start: 0, how: 'monthly', n: 24, t: zt });
check('backtest monthly: buys that fall after the end leave the money in cash — and say so', v24.done.k === 14 && v24.done.of === 24 && v24.cash > 100000 * 10 / 24 - 1 && v24.notes.some(x => /14 of the 24/.test(x)), v24.notes);
// average down: 100 → 85 → 70 → 100
const dipP = bdays.map((d, i) => i < 50 ? 100 : i < 100 ? 85 : i < 150 ? 70 : 100);
const dOnce = P.backtest({ days: bdays, px: { A: dipP }, bench: dipP, w: { A: 1 }, amount: 120000, start: 0, how: 'once', t: zt });
const dDip = P.backtest({ days: bdays, px: { A: dipP }, bench: dipP, w: { A: 1 }, amount: 120000, start: 0, how: 'dips', dip: 0.1, first: 0.5, more: 3, t: zt });
const dBuys = dDip.trades.filter(x => x.side === 'BUY');
check('backtest dips: half at the start, more each time it closes another 10 % below the last buy — the cost falls, the gain is bigger', dBuys.length === 3 && dBuys[0].price === 100 && dBuys[1].price === 85 && dBuys[2].price === 70 &&
    dBuys.slice(1).every(x => x.why === 'Bought more on a dip') && dDip.stocks[0].avg < 90 && dDip.gain > dOnce.gain && near(dOnce.gain, 0, 1e-6), dBuys);
check('backtest dips: the third more-buy never came — that money is reported as never used', near(dDip.unused, 20000, 1e-6) && dDip.notes.some(x => /never used/.test(x)), [dDip.unused, dDip.notes]);
const dRest = P.backtest({ days: bdays, px: { A: dipP }, bench: dipP, w: { A: 1 }, amount: 120000, start: 0, how: 'dips', dip: 0.1, first: 0.5, more: 3, rest: 6, t: zt });
check('backtest dips: after 6 months the money not used is put in', dRest.unused === 0 && dRest.trades.some(x => x.why === 'The rest put in'), dRest.trades.filter(x => x.side === 'BUY').map(x => x.why));
const left = P.backtest({ days: bdays.slice(0, 40), px: { A: bdays.slice(0, 40).map((d, i) => i === 1 ? 30 : 100) }, bench: flat.slice(0, 40), w: { A: 1 }, amount: 1050, start: 0, how: 'once', t: zt });
check('backtest: what whole shares leave over waits for the next buy — never spent on a later dip by itself', left.buys === 1 && left.stocks[0].qty === 10 && near(left.cash, 50), [left.buys, left.cash]);
const dWait = P.backtest({ days: bdays, px: { A: dipP }, bench: dipP, w: { A: 1 }, amount: 120000, start: 0, how: 'dips', dip: 0.1, first: 0.5, more: 3, rest: 24, t: zt });
check('backtest dips: the rest not in yet at the end is "still waiting", not "never used"; the counts of dip buys', dWait.waiting && dWait.dipBuys === 2 && dWait.notes.some(x => /still waiting in cash/.test(x)) && !dDip.waiting && dRest.restAt != null, dWait.notes);
const small = P.backtest({ days: bdays, px: { A: bdays.map(() => 5000), B: bdays.map(() => 5000) }, bench: flat, w: { A: 0.5, B: 0.5 }, amount: 24000, start: 0, how: 'monthly', n: 12, t: zt });
check('backtest monthly: small buys that whole shares do not fit — the cash left over is said', small.leftover > 0 && small.notes.some(x => /whole shares did not fit/.test(x)) && small.stocks.every(s => s.buys >= 1 && s.buys < 12), [small.leftover, small.stocks.map(s => s.buys)]);
// a stock that starts trading later, costs, cash earning, top-ups, tax
const late = bdays.map((d, i) => i < 10 ? null : 200);
const bLate = P.backtest({ days: bdays, px: { A: flat, C: late }, bench: flat, w: { A: 0.5, C: 0.4 }, amount: 100000, monthly: 10000, start: 0, how: 'once', t: Object.assign({}, P.TAX, { cost: 0.001, cashRate: 0.05 }), meta: { C: { n: 'Late Co' } } });
const cBuy = bLate.trades.find(x => x.side === 'BUY' && x.sym === 'C');
check('backtest: a stock listed later is bought the day it trades; top-ups each month; costs; the cash earns', cBuy.day === bdays[10] && cBuy.why === 'Bought when it listed' && bLate.notes.some(x => /Late Co first traded/.test(x)) &&
    bLate.deposits === 100000 + 13 * 10000 && bLate.costs > 0 && bLate.trades.filter(x => x.why === 'Top-up' && x.side === 'DEPOSIT').length === 13 && bLate.cash > 10000, [bLate.deposits, bLate.costs, bLate.cash, bLate.notes]);
const up2 = Array.from({ length: 800 }, (_, i) => 100 + i / 4), days2 = Array.from({ length: 800 }, (_, i) => BD0 + i);
const btT = P.backtest({ days: days2, px: { A: up2 }, bench: up2, w: { A: 1 }, amount: 1e6, start: 0, how: 'once', t: Object.assign({}, P.TAX, { cost: 0, cashRate: 0 }) });
check('backtest: after tax if sold at the end — long-term above the exemption', near(btT.afterTax.tax, (btT.gain - 125000) * 0.125, 1e-3) && near(btT.afterTax.value, btT.value - btT.afterTax.tax, 1e-6), btT.afterTax);
check('backtest: a window with nothing in it → null', P.backtest({ days: bdays, px: {}, bench: flat, w: {}, amount: 0, start: 5, end: 3 }) === null);
// every start day
const sc = P.startCurve({ days: days2, px: { A: up2 }, bench: up2, w: { A: 1 }, n: 12 });
check('startCurve: in a market that only rises, buying once beats averaging from (almost) every start; Nifty the same as the stock', sc.rows.length > 100 && sc.stats.onceBeat > 0.95 && near(sc.rows[0].once, 300 / 100 - 1 + 0.75 / 100 * 0 , 0.01) && near(sc.rows[0].nifty, sc.rows[0].once, 1e-9) && sc.stats.onceUp === 1, sc.stats);
const dn = Array.from({ length: 800 }, (_, i) => i < 400 ? 200 - i * 0.3 : 80 + (i - 400) * 0.05);
const sc2 = P.startCurve({ days: days2, px: { A: dn }, bench: dn, w: { A: 1 }, n: 12 });
check('startCurve: in a falling market averaging does better for the early starts', sc2.rows[0].avg > sc2.rows[0].once && sc2.stats.onceBeat < 0.9 && sc2.stats.worst.once < 0, [sc2.rows[0], sc2.stats.onceBeat]);

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
