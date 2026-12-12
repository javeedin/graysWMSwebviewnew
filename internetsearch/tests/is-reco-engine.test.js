/* Internet Search · stock recommendation engine tests (node, no browser). Run: node internetsearch/tests/is-reco-engine.test.js */
'use strict';
const R = require('../is-reco-engine.js');
const X = require('../is-sector-engine.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 400) : '')); } else console.log('ok   ' + name); }
const near = (a, b, eps) => a != null && Math.abs(a - b) <= (eps || 1e-9);

// ── a company page shaped like Screener.in's ──
const Q = ['Jun 2024', 'Sep 2024', 'Dec 2024', 'Mar 2025', 'Jun 2025', 'Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026'];
const row = (label, vals, plus) => '<tr class="stripe"><td class="text">' + (plus ? '<button class="button-plain" onclick="Company.showSchedule(\'' + label + '\', \'quarters\', this)">' + label + '&nbsp;<span class="blue-icon">+</span></button>' : label) + '</td>' + vals.map((v) => '<td class="">' + v + '</td>').join('') + '</tr>';
const head = (cols) => '<thead><tr><th class="text"></th>' + cols.map((c) => '<th class="">' + c + '</th>').join('') + '</tr></thead>';
const ratio = (name, val) => '<li class="flex flex-space-between" data-source="default"><span class="name">' + name + '</span><span class="nowrap value">' + val + '</span></li>';
const num = (v) => '<span class="number">' + v + '</span>';
function page(o) {
    return '<html><body><div class="company-info"><h1 class="h2 shrink-text">' + o.name + '</h1>' +
        '<div class="company-profile"><div class="about"><p>' + (o.about || 'Makes things.') + '</p></div></div>' +
        '<div class="company-ratios"><ul id="top-ratios">' + ratio('Market Cap', '₹ ' + num('1,23,456') + ' Cr.') + ratio('Current Price', '₹ ' + num('1,234')) + ratio('High / Low', '₹ ' + num('1,500') + ' / ' + num('900')) +
        ratio('Stock P/E', num(o.pe)) + ratio('Book Value', '₹ ' + num('250')) + ratio('Dividend Yield', num('1.20') + ' %') + ratio('ROCE', num(o.roce) + ' %') + ratio('ROE', num(o.roe) + ' %') + ratio('Face Value', '₹ ' + num('1.00')) + '</ul></div></div>' +
        '<div class="pros"><p class="title">Pros</p><ul><li>Company is almost debt free.</li><li>Good return on equity &amp; dividend</li></ul></div>' +
        '<div class="cons"><p class="title">Cons</p><ul>' + (o.cons || ['Stock is trading at 6 times its book value']).map((c) => '<li>' + c + '</li>').join('') + '</ul></div>' +
        '<section id="quarters" class="card card-large"><h2>Quarterly Results</h2><div class="responsive-holder"><table class="data-table responsive-text-nowrap">' + head(Q) + '<tbody>' +
        row('Sales', o.sales, 1) + row('Expenses', o.sales.map(() => '1,000'), 1) + row('Operating Profit', o.sales.map(() => '500')) + row('OPM %', o.opm.map((v) => v + '%')) + row('Net Profit', o.profit, 1) + row('EPS in Rs', o.profit.map(() => '12.50')) +
        '<tr><td class="text">Raw PDF</td>' + Q.map(() => '<td><a href="#">PDF</a></td>').join('') + '</tr></tbody></table></div></section>' +
        '<section id="profit-loss" class="card card-large"><table class="data-table">' + head(['Mar 2024', 'Mar 2025', 'Mar 2026', 'TTM']) + '<tbody>' + row('Sales', ['10,000', '11,000', '12,500', '13,000'], 1) + row('Net Profit', ['1,000', '1,200', '1,450', '1,500'], 1) + '</tbody></table>' +
        '<div class="flex-row"><table class="ranges-table"><tr><th colspan="2">Compounded Sales Growth</th></tr><tr><td>10 Years:</td><td>11%</td></tr><tr><td>5 Years:</td><td>10%</td></tr><tr><td>3 Years:</td><td>13%</td></tr><tr><td>TTM:</td><td>6%</td></tr></table>' +
        '<table class="ranges-table"><tr><th colspan="2">Compounded Profit Growth</th></tr><tr><td>10 Years:</td><td>12%</td></tr><tr><td>5 Years:</td><td>' + o.p5 + '%</td></tr><tr><td>3 Years:</td><td>' + o.p3 + '%</td></tr><tr><td>TTM:</td><td>9%</td></tr></table>' +
        '<table class="ranges-table"><tr><th colspan="2">Stock Price CAGR</th></tr><tr><td>5 Years:</td><td>14%</td></tr><tr><td>1 Year:</td><td>-8%</td></tr></table></div></section>' +
        '<section id="balance-sheet" class="card card-large"><table class="data-table">' + head(['Mar 2025', 'Mar 2026']) + '<tbody>' + row('Equity Capital', ['100', '100']) + row('Reserves', ['4,900', '5,900']) + row('Borrowings', o.borrow, 1) + '</tbody></table></section>' +
        '<section id="shareholding" class="card card-large"><div id="quarterly-shp"><table class="data-table">' + head(Q.slice(-6)) + '<tbody>' + row('Promoters', o.prom.map((v) => v + '%'), 1) + row('FIIs', o.fii.map((v) => v + '%'), 1) + row('DIIs', o.dii.map((v) => v + '%'), 1) + row('Public', ['20%', '20%', '20%', '20%', '20%', '20%'], 1) + '</tbody></table></div></section>' +
        '</body></html>';
}
const good = page({ name: 'Good Growth Ltd', pe: '22.5', roe: '24.1', roce: '28.0', p5: '18', p3: '22', borrow: ['500', '600'],
    sales: ['1,000', '1,050', '1,100', '1,150', '1,200', '1,270', '1,350', '1,420', '1,500'], profit: ['100', '104', '108', '112', '118', '128', '140', '152', '165'], opm: [20, 20, 21, 21, 21, 22, 22, 23, 23],
    prom: [50, 50.2, 50.4, 50.6, 50.8, 51], fii: [10, 10.3, 10.6, 11, 11.5, 12], dii: [8, 8.2, 8.4, 8.6, 8.9, 9.2] });
const weak = page({ name: 'Weak Ltd', pe: '61', roe: '5.2', roce: '6.0', p5: '-4', p3: '-10', borrow: ['9,000', '12,000'],
    sales: ['1,000', '990', '970', '960', '950', '930', '900', '880', '860'], profit: ['80', '70', '55', '40', '30', '10', '-5', '-12', '-20'], opm: [18, 17, 16, 15, 14, 12, 10, 9, 8],
    prom: [55, 54, 53, 52, 51, 49], fii: [12, 11.5, 11, 10.5, 10, 9], dii: [9, 8.8, 8.5, 8, 7.6, 7], cons: ['Promoters have pledged 32% of their holding.', 'Poor sales growth'] });

// parsing
const fg = R.parseScreener(good, 'https://www.screener.in/company/GOOD/consolidated/');
check('parseScreener: the name and the top ratios (Indian number grouping, ₹, %, Cr.)', fg.name === 'Good Growth Ltd' && fg.ratios.mcap === 123456 && fg.ratios.price === 1234 && fg.ratios.high === 1500 && fg.ratios.low === 900 && fg.ratios.pe === 22.5 && fg.ratios.roe === 24.1 && fg.ratios.dy === 1.2, fg.ratios);
check('parseScreener: quarterly results — columns, sales, net profit, OPM, EPS (the "+" of expandable rows dropped)', fg.q.labels.length === 9 && fg.q.labels[8] === 'Jun 2026' && fg.q.sales[8] === 1500 && fg.q.profit[0] === 100 && fg.q.opm[8] === 23 && fg.q.eps[0] === 12.5 && !fg.q.bank, fg.q);
check('parseScreener: compounded growth as fractions (3 / 5 / 10 years, TTM)', near(fg.growth.sales['3'], 0.13) && near(fg.growth.profit['5'], 0.18) && near(fg.growth.profit.ttm, 0.09) && near(fg.growth.cagr['1'], -0.08), fg.growth);
check('parseScreener: balance sheet and shareholding', fg.bs.borrow[1] === 600 && fg.bs.reserves[1] === 5900 && fg.shp.promoters[5] === 51 && fg.shp.fii.length === 6 && fg.shp.labels[0] === Q[3], { bs: fg.bs, shp: fg.shp.labels });
check('parseScreener: pros, cons and the about text (entities decoded)', fg.pros.length === 2 && /& dividend/.test(fg.pros[1]) && fg.cons.length === 1 && /Makes things/.test(fg.about));
let threw = ''; try { R.parseScreener('<html><body>Page not found</body></html>'); } catch (e) { threw = e.message; }
check('parseScreener: a page that is not a company page is refused', /Not a company page/.test(threw), threw);
const bankHtml = good.replace(/>Sales&nbsp;/g, '>Revenue&nbsp;').replace('OPM %', 'Financing Margin %').replace('Operating Profit', 'Financing Profit');
const fb = R.parseScreener(bankHtml);
check('parseScreener: a bank — revenue, financing margin', fb.q.bank && fb.q.sales[8] === 1500 && fb.q.opm[8] === 23);
const ts = { timeseries: { result: [
    { meta: { symbol: ['X.NS'], type: ['quarterlyTotalRevenue'] }, timestamp: [1], quarterlyTotalRevenue: [{ asOfDate: '2025-06-30', reportedValue: { raw: 1.2e10 } }, { asOfDate: '2025-09-30', reportedValue: { raw: 1.3e10 } }] },
    { meta: { symbol: ['X.NS'], type: ['quarterlyNetIncome'] }, timestamp: [1], quarterlyNetIncome: [{ asOfDate: '2025-06-30', reportedValue: { raw: 1e9 } }, null, { asOfDate: '2025-09-30', reportedValue: { raw: 1.1e9 } }] },
    { meta: { symbol: ['X.NS'], type: ['trailingPeRatio'] }, timestamp: [1], trailingPeRatio: [{ asOfDate: '2025-09-30', reportedValue: { raw: 31.4 } }] }] } };
const fy = R.parseYahooTs(ts, 'u');
check('parseYahooTs: quarterly revenue and profit in crore, trailing P/E', fy.src === 'yahoo' && fy.q.labels.join() === 'Jun 2025,Sep 2025' && fy.q.sales[1] === 1300 && fy.q.profit[0] === 100 && fy.ratios.pe === 31.4, fy);

// earnings metrics
const mg = R.fundMetrics(fg), mw = R.fundMetrics(R.parseScreener(weak));
check('fundMetrics: year-on-year growth of the latest quarter (Jun 2026 vs Jun 2025)', near(mg.salesYoY, 1500 / 1200 - 1) && near(mg.profitYoY, 165 / 118 - 1) && mg.qLabel === 'Jun 2026', mg);
check('fundMetrics: quarter on quarter, acceleration, margin change, quarters in a row', near(mg.profitQoQ, 165 / 152 - 1) && mg.accel > 0 && mg.opmChg === 2 && mg.streak === 5, { accel: mg.accel, streak: mg.streak });
check('fundMetrics: ratios as fractions, debt from the balance sheet', near(mg.roe, 0.241) && near(mg.roce, 0.28) && near(mg.de, 600 / 6000) && near(mg.profit3y, 0.22));
check('fundMetrics: promoter change over a year, FII + DII over two quarters', near(mg.promChg, 51 - 50.2, 1e-9) && near(mg.instChg, (12 + 9.2) - (11 + 8.6), 1e-9), { p: mg.promChg, i: mg.instChg });
check('fundMetrics: a loss — profit growth from a loss, loss-making, pledge from the cons', mw.loss && mw.profitYoY < 0 && mw.pledge && mw.streak === 0 && near(mw.opmChg, -6), mw);
check('growth: a profit that turns into a loss counts as −100 %, and is named in words', R.growth([5, -3], 1, 1) === -1 && mw.toLoss && R.profitText(mw) === 'profit → loss' && /Turned to a loss/.test(R.profitText(mw, true)) && R.profitText(mg) === 'profit +40%' && R.profitText({ profitYoY: 0.5, bothLoss: true }) === 'loss narrower');
check('growth: a loss that turns into a profit counts as +100 %', R.growth([-10, 5], 1, 1) === 1 && near(R.growth([-10, -5], 1, 1), 0.5) && R.growth([0, 5], 1, 1) === null && R.growth([5, null], 1, 1) === null);

// price metrics
function days(count) { const out = []; let d = X.dayOf(Date.parse('2024-01-01T03:45:00Z')); while (out.length < count) { if (X.isoDow(d) < 5) out.push(d); d++; } return out; }
function rng(seed) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5; }; }
function path(len, fn, seed) { const r = rng(seed || 3), c = []; let v = 100; for (let i = 0; i < len; i++) { v = v * (1 + fn(i) + r() * 0.012); c.push(+v.toFixed(3)); } return c; }
const N = 400, bench = path(N, () => 0.0004, 5), sect = path(N, () => 0.0006, 7);
const up = path(N, (i) => 0.0018 + (i > 330 ? 0.001 : 0), 11), down = path(N, (i) => -0.0016, 13);
const tu = R.techMetrics(up, sect, bench), td = R.techMetrics(down, sect, bench);
check('techMetrics: returns, strength vs Nifty and vs its sector, averages, RSI', tu.r3m > 0.05 && tu.rsN3m > 0 && tu.rsS3m > 0 && tu.above200 && tu.golden && tu.rsi > 50 && td.above200 === false && td.rsN3m < 0, { r3m: tu.r3m, rsN: tu.rsN3m, rsi: tu.rsi });
check('techMetrics: 52-week range, volatility, the move under way, support', tu.fromHigh > -0.08 && tu.vol > 0.02 && tu.vol < 0.5 && tu.cur && tu.cur.dir > 0 && (tu.support == null || tu.support < tu.price) && td.cur && td.cur.dir < 0, { fh: tu.fromHigh, vol: tu.vol });
check('techMetrics: too little history = nothing', R.techMetrics([1, 2, 3], null, null) === null);

// the call
const ctxGood = { secScore: 74, secName: 'IT', quad: 'Leading', secDir: 1, season: { tone: 1, text: 'December is usually up (4/5)' }, secPe: 28 };
const ctxBad = { secScore: 28, secName: 'Metal', quad: 'Lagging', secDir: -1, season: { tone: -1, text: 'September is usually down (1/5)' }, secPe: 14 };
const rg = R.recommend(tu, mg, ctxGood), rw = R.recommend(td, mw, ctxBad);
check('recommend: strong earnings, trend, value and sector → a buy call with high confidence', rg.call.tone > 0 && rg.score >= 60 && rg.conf.k === 'high' && rg.conf.pct === 100, { s: rg.score, c: rg.call.k, parts: Object.keys(rg.parts).map((k) => k + ':' + rg.parts[k].s) });
check('recommend: falling profit, a loss, stretched P/E, downtrend, weak sector → a sell call', rw.call.tone < 0 && rw.score < 40, { s: rw.score, c: rw.call.k, parts: Object.keys(rw.parts).map((k) => k + ':' + rw.parts[k].s) });
check('recommend: every part says why, good and bad marked', rg.parts.earn.why.some((w) => /Profit \+40% year on year in the Jun 2026 quarter/.test(w.t) && w.g === 1) && rw.parts.value.why.some((w) => /making a loss/.test(w.t) && w.g === -1) && rw.parts.own.why.some((w) => /pledged/.test(w.t)), rg.parts.earn.why);
check('recommend: valuation against the sector median P/E', rg.parts.value.why.some((w) => /P\/E 22\.5 against 28\.0 for its sector \(median\) — cheaper/.test(w.t)), rg.parts.value.why);
check('recommend: a buy has a plan — stop under the price, target above, reward / risk', rg.plan.stop < tu.price && rg.plan.stop >= tu.price * 0.85 && rg.plan.target > tu.price && rg.plan.rr > 0 && /stop/.test(rg.plan.text), rg.plan);
const hot = Object.assign({}, tu, { s20: tu.price * 0.9, rsi: 76, support: tu.price * 0.95, cur: Object.assign({}, tu.cur, { turnLevel: tu.price * 0.96 }) }), ph = R.recommend(hot, mg, ctxGood).plan;
check('recommend: a stretched buy waits for the 20-day average — the stop is under that entry, the target above today\'s price', ph.entry === hot.s20 && ph.stop < ph.entry && ph.stop >= ph.entry * 0.85 && ph.target > hot.price && ph.rr > 0 && /pullback towards .* from here\); stop .*\(−/.test(ph.text), ph);
check('recommend: a sell says to avoid, and what would turn it', /Avoid new buying/.test(rw.plan.text) && rw.change.some((c) => /turn the price up|200-day|turning positive/.test(c)), { plan: rw.plan.text, change: rw.change });
check('recommend: what would change a buy call', rg.change.some((c) => /stop/.test(c)) && rg.change.some((c) => /Profit growth turning negative/.test(c)));
check('recommend: flags — loss-making and pledged shares', rw.flags.some((f) => f.k === 'loss') && rw.flags.some((f) => f.k === 'pledge'));
let ry = null, ryErr = ''; try { ry = R.recommend(tu, R.fundMetrics(fy), ctxGood); } catch (e) { ryErr = e.message; }
check('recommend: Yahoo figures (no ratios, no balance sheet, no shareholding) — a call, the parts without data left out', ry && ry.parts.qual.s === null && ry.parts.own.s === null && ry.parts.value.s != null && ry.conf.k !== 'high', ryErr || (ry && ry.parts));
const rp = R.recommend(tu, null, ctxGood);
check('recommend: price only (earnings not read) — lower confidence, never "Strong", flagged', rp.conf.k === 'low' && rp.call.k !== 'sbuy' && rp.flags.some((f) => f.k === 'nofund') && rp.parts.earn.s === null, rp.conf);
check('recommend: the summary names the strong and weak parts', /^(Strong buy|Buy) — strong on/.test(rg.summary) && /weak on/.test(rw.summary), [rg.summary, rw.summary]);
check('recommend: overbought flag on a buy', R.recommend(Object.assign({}, tu, { rsi: 81 }), mg, ctxGood).flags.some((f) => f.k === 'hot'));
check('lin: 0–100 between two points, either direction, clamped', R.lin(5, 0, 10) === 50 && R.lin(-1, 0, 10) === 0 && R.lin(0.5, 2, 0) === 75 && R.lin(null, 0, 1) === null);

// the sector
const sc = R.sectorCall(70, [{ rec: rg, fm: mg }, { rec: rg, fm: mg }, { rec: rw, fm: mw }]);
check('sectorCall: earnings breadth (profit up, margins up), buys / sells, the call', sc && sc.breadth.n === 3 && near(sc.breadth.profitUp, 2 / 3) && sc.breadth.buys === 2 && sc.breadth.sells === 1 && ['over', 'neutral'].indexOf(sc.k) >= 0 && sc.why.length === 4, sc);
check('sectorCall: weak sector with weak earnings is Underweight', R.sectorCall(25, [{ rec: rw, fm: mw }, { rec: rw, fm: mw }]).k === 'under');
check('sectorPe: median P/E of the profitable ones', R.sectorPe([mg, mw, { pe: 30 }, { pe: 10 }, null]) === 22.5);

// track record
const snaps = [{ trade_day: '2026-10-01', sym: 'A', call: 'buy', price: 100 }, { trade_day: '2026-10-02', sym: 'A', call: 'buy', price: 101 }, { trade_day: '2026-10-01', sym: 'B', call: 'sell', price: 50 },
    { trade_day: '2026-12-08', sym: 'C', call: 'buy', price: 10 }];
const tr = R.trackRecord(snaps, { A: 120, B: 45, C: 11 }, () => 1000, 1050, '2026-12-12', 20);
check('trackRecord: each call counted once from its first day, against Nifty; too recent ones left out', tr.buy.n === 1 && near(tr.buy.avg, 1.2 / 1.05 - 1) && tr.buy.hit === 1 && tr.sell.n === 1 && tr.sell.hit === 1, tr);

// for the AI
const ln = R.recoLine('Good Growth', 'GOOD.NS', tu, mg, rg);
check('recoLine: call, score, parts, the quarter, the plan', /Good Growth \(GOOD\.NS\): (Strong buy|Buy), score \d+\/100 \(high confidence\)/.test(ln) && /Jun 2026 quarter: sales \+25% YoY, profit \+40% YoY/.test(ln) && /plan: /.test(ln), ln);

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
