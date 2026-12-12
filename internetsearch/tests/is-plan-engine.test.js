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

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
