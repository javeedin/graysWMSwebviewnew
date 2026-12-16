/*
 * Internet Search — stock recommendation engine (no DOM, no host): runs in the page (window.ISRE) and in node (tests).
 *   - reads a company's fundamentals from its Screener.in page (HTML: top ratios, quarterly results, profit & loss,
 *     compounded growth, balance sheet, shareholding, pros / cons) or from Yahoo's fundamentals time series (JSON);
 *   - earnings metrics: sales / profit growth year on year and quarter on quarter, acceleration, margin change,
 *     quarters of profit growth in a row, loss-making, P/E, ROE, ROCE, debt to equity, promoter / FII / DII change;
 *   - price metrics: returns, strength against Nifty and against its sector, 50 / 200-day averages, RSI, distance from
 *     the 52-week high, volatility, the move under way;
 *   - a 0–100 score from six parts (earnings momentum, quality, valuation against the sector, trend & strength,
 *     ownership flow, the sector), each with its reasons → a call (Strong buy · Buy · Hold · Reduce · Sell), how sure
 *     it is (how much data was there), an entry / stop / target plan and what would change the call;
 *   - the sector's call (Overweight · Neutral · Underweight) from its score, its earnings breadth and its stocks' scores;
 *   - the track record of earlier calls against Nifty.
 * Information, not investment advice: every rule is plain arithmetic on public data and says so in its text.
 */
(function (root, factory) {
    var node = typeof module === 'object' && module.exports;
    var api = factory(node ? require('./is-sector-engine.js') : root.ISXE);
    if (node) module.exports = api;
    else root.ISRE = api;
})(typeof self !== 'undefined' ? self : this, function (X) {
    'use strict';

    // ─────────────── reading a company page ───────────────
    var ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', rsquo: '\'', lsquo: '\'', ndash: '–', mdash: '—', hellip: '…', rupee: '₹' };
    function text(h) {
        return String(h == null ? '' : h).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
            .replace(/&(#x?[0-9a-f]+|\w+);/gi, function (m, e) {
                if (ENT[e] != null) return ENT[e];
                if (/^#x/i.test(e)) return String.fromCharCode(parseInt(e.slice(2), 16));
                if (/^#\d+$/.test(e)) return String.fromCharCode(+e.slice(1));
                return m;
            }).replace(/\s+/g, ' ').trim();
    }
    function num(t) {
        if (t == null) return null;
        var s = String(t).replace(/Cr\.?|₹|Rs\.?|,|%|\s/gi, '').replace(/−|–/g, '-');
        if (s === '' || s === '-' || s === '--') return null;
        var v = parseFloat(s);
        return isFinite(v) ? v : null;
    }
    function sectionOf(html, id) {
        var i = html.search(new RegExp('<section[^>]*\\bid=["\']' + id + '["\']', 'i'));
        if (i < 0) return '';
        var j = html.indexOf('<section', i + 8);
        return html.slice(i, j < 0 ? html.length : j);
    }
    function tablesOf(h) { return String(h || '').match(/<table[\s\S]*?<\/table>/gi) || []; }
    function cleanLabel(s) { return String(s || '').replace(/\s*\+\s*$/, '').replace(/\s+/g, ' ').trim(); }
    /** A table as {head: [column labels], rows: [{label, cells: [text]}]} — the first row of header cells is the head. */
    function parseTable(t) {
        var out = { head: [], rows: [] };
        (t.match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach(function (r) {
            var cells = [];
            r.replace(/<t([hd])\b[^>]*>([\s\S]*?)<\/t[hd]>/gi, function (m, k, c) { cells.push({ th: k.toLowerCase() === 'h', t: text(c) }); return m; });
            if (!cells.length) return;
            if (!out.head.length && cells.slice(1).every(function (c) { return c.th; }) && cells.length > 1) { out.head = cells.map(function (c) { return c.t; }); return; }
            out.rows.push({ label: cleanLabel(cells[0].t), cells: cells.slice(1).map(function (c) { return c.t; }) });
        });
        return out;
    }
    function rowVals(tb, re) {
        for (var i = 0; i < tb.rows.length; i++) if (re.test(tb.rows[i].label)) return tb.rows[i].cells.map(num);
        return null;
    }
    var RATIOS = [[/^market cap/, 'mcap'], [/^current price/, 'price'], [/^high \/ low/, 'hl'], [/^stock p\/e|^p\/e$/, 'pe'], [/^book value/, 'bv'], [/^dividend yield/, 'dy'],
        [/^roce/, 'roce'], [/^roe/, 'roe'], [/^face value/, 'fv'], [/^debt to equity/, 'de'], [/^industry pe/, 'indPe'], [/^peg/, 'peg']];
    /** Fundamentals from a Screener.in company page (consolidated or standalone). Throws when the page is not a company page. */
    function parseScreener(html, url) {
        html = String(html || '');
        if (!/id=["']top-ratios["']|id=["']quarters["']/i.test(html)) throw new Error('Not a company page (the address may be wrong or the site changed).');
        var f = { src: 'screener', url: url || '', name: text((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || ''), ratios: {}, q: null, a: null, growth: {}, bs: null, shp: null, pros: [], cons: [], about: '' };
        var ul = (html.match(/<ul[^>]*id=["']top-ratios["'][\s\S]*?<\/ul>/i) || [''])[0];
        (ul.match(/<li[\s\S]*?<\/li>/gi) || []).forEach(function (li) {
            var n = text((li.match(/class=["'][^"']*\bname\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1] || '').toLowerCase();
            var nums = [];
            li.replace(/class=["'][^"']*\bnumber\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi, function (m, v) { nums.push(num(text(v))); return m; });
            RATIOS.forEach(function (r) {
                if (!r[0].test(n)) return;
                if (r[1] === 'hl') { f.ratios.high = nums[0]; f.ratios.low = nums[1]; } else f.ratios[r[1]] = nums[0];
            });
        });
        var qs = sectionOf(html, 'quarters'), qt = tablesOf(qs)[0];
        if (qt) {
            var tb = parseTable(qt), bank = tb.rows.some(function (r) { return /^financing (profit|margin)/i.test(r.label); });
            f.q = { labels: tb.head.slice(1), sales: rowVals(tb, /^(sales|revenue)$/i), profit: rowVals(tb, /^net profit$/i), opm: rowVals(tb, /^(opm|financing margin) %$/i), eps: rowVals(tb, /^eps in rs$/i),
                gnpa: rowVals(tb, /^gross npa %$/i), bank: bank };
        }
        var pl = sectionOf(html, 'profit-loss'), pts = tablesOf(pl);
        if (pts.length) {
            var at = parseTable(pts[0]);
            f.a = { labels: at.head.slice(1), sales: rowVals(at, /^(sales|revenue)$/i), profit: rowVals(at, /^net profit$/i), eps: rowVals(at, /^eps in rs$/i) };
            pts.slice(1).forEach(function (t) {
                var g = parseTable(t), title = (g.head[0] || (g.rows[0] && !g.rows[0].cells.length ? g.rows[0].label : '') || '').toLowerCase(), key = /sales/.test(title) ? 'sales' : /profit/.test(title) ? 'profit' : /stock price|cagr/.test(title) ? 'cagr' : /return on equity/.test(title) ? 'roe' : null;
                if (!key) return;
                var o = {};
                g.rows.forEach(function (r) { var m = r.label.match(/^(\d+)\s*years?|^ttm|^last year/i); if (m && r.cells.length) o[m[1] || (/ttm/i.test(r.label) ? 'ttm' : '1')] = num(r.cells[0]) == null ? null : num(r.cells[0]) / 100; });
                f.growth[key] = o;
            });
        }
        var bsT = tablesOf(sectionOf(html, 'balance-sheet'))[0];
        if (bsT) { var b = parseTable(bsT); f.bs = { labels: b.head.slice(1), borrow: rowVals(b, /^borrowings$/i), equity: rowVals(b, /^equity capital$/i), reserves: rowVals(b, /^reserves$/i) }; }
        var shT = tablesOf(sectionOf(html, 'shareholding'))[0];
        if (shT) {
            var s = parseTable(shT);
            f.shp = { labels: s.head.slice(1), promoters: rowVals(s, /^promoters$/i), fii: rowVals(s, /^fiis$/i), dii: rowVals(s, /^diis$/i), govt: rowVals(s, /^government$/i), public: rowVals(s, /^public$/i) };
        }
        ['pros', 'cons'].forEach(function (k) {
            var m = html.match(new RegExp('<div[^>]*class=["\'][^"\']*\\b' + k + '\\b[^"\']*["\'][\\s\\S]*?<\\/ul>', 'i'));
            if (m) f[k] = (m[0].match(/<li[\s\S]*?<\/li>/gi) || []).map(text).filter(Boolean).slice(0, 8);
        });
        var ab = html.match(/<div[^>]*class=["'][^"']*\babout\b[^"']*["'][\s\S]*?<\/div>/i);
        if (ab) f.about = text(ab[0]).slice(0, 600);
        if (!(f.q && (f.q.sales || f.q.profit)) && f.ratios.pe == null && f.ratios.mcap == null) throw new Error('The company page has no results or ratios.');
        return f;
    }
    function qLabel(iso) { var d = new Date(iso + 'T00:00:00Z'); return isFinite(d) ? X.MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() : iso; }
    /** Fundamentals from Yahoo's fundamentals-timeseries answer (quarterly revenue, net income, EPS, trailing P/E, market cap). */
    function parseYahooTs(j, url) {
        var res = j && j.timeseries && j.timeseries.result || [], by = {};
        res.forEach(function (r) {
            var t = r && r.meta && r.meta.type && r.meta.type[0];
            if (!t || !r[t]) return;
            by[t] = r[t].filter(function (x) { return x && x.asOfDate && x.reportedValue && x.reportedValue.raw != null; }).map(function (x) { return { d: x.asOfDate, v: +x.reportedValue.raw }; });
        });
        var dates = [];
        ['quarterlyTotalRevenue', 'quarterlyNetIncome', 'quarterlyDilutedEPS'].forEach(function (k) { (by[k] || []).forEach(function (x) { if (dates.indexOf(x.d) < 0) dates.push(x.d); }); });
        dates.sort();
        if (!dates.length && !by.trailingPeRatio) throw new Error('No figures in the answer.');
        var col = function (k, sc) { var m = {}; (by[k] || []).forEach(function (x) { m[x.d] = x.v / (sc || 1); }); return dates.map(function (d) { return m[d] != null ? m[d] : null; }); };
        var last = function (k) { var a = by[k] || []; return a.length ? a[a.length - 1].v : null; };
        var sales = col('quarterlyTotalRevenue', 1e7), profit = col('quarterlyNetIncome', 1e7);
        return { src: 'yahoo', url: url || '', name: '', ratios: { pe: last('trailingPeRatio'), mcap: last('trailingMarketCap') != null ? last('trailingMarketCap') / 1e7 : null },
            q: { labels: dates.map(qLabel), sales: sales, profit: profit, opm: null, eps: col('quarterlyDilutedEPS'), bank: false }, a: null, growth: {}, bs: null, shp: null, pros: [], cons: [], about: '' };
    }

    // ─────────────── earnings and price metrics ───────────────
    function mean(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
    function lastIdx(a) { if (!a) return -1; for (var i = a.length - 1; i >= 0; i--) if (a[i] != null) return i; return -1; }
    /** Growth of a[i] over a[i − k]: a loss that turned into a profit counts as +100 %, a smaller loss as the share it shrank by. */
    function growth(a, i, k) {
        var j = i - k;
        if (!a || j < 0 || a[i] == null || a[j] == null) return null;
        if (a[j] > 0) return a[i] < 0 ? -1 : a[i] / a[j] - 1;
        if (a[j] < 0) return a[i] > 0 ? 1 : (a[i] - a[j]) / Math.abs(a[j]);
        return null;
    }
    function fundMetrics(f, fin) {
        if (!f) return null;
        var q = f.q || {}, s = q.sales || [], p = q.profit || [], o = q.opm || [], L = Math.max(lastIdx(s), lastIdx(p)), R = f.ratios || {};
        var m = { src: f.src, quarters: L + 1, qLabel: (q.labels || [])[L] || '', fin: !!(fin || q.bank) };
        m.salesYoY = growth(s, L, 4); m.profitYoY = growth(p, L, 4); m.salesQoQ = growth(s, L, 1); m.profitQoQ = growth(p, L, 1);
        m.salesYoYPrev = growth(s, L - 1, 4); m.profitYoYPrev = growth(p, L - 1, 4);
        m.toLoss = p[L] != null && p[L - 4] != null && p[L] < 0 && p[L - 4] > 0; m.fromLoss = p[L] != null && p[L - 4] != null && p[L] > 0 && p[L - 4] < 0; m.bothLoss = p[L] != null && p[L - 4] != null && p[L] < 0 && p[L - 4] < 0;
        var prev = [L - 1, L - 2, L - 3].map(function (i) { return growth(p, i, 4); }).filter(function (v) { return v != null; });
        m.accel = m.profitYoY != null && prev.length ? m.profitYoY - mean(prev) : null;
        var st = 0;
        for (var i = L; i >= 4; i--) { var g = growth(p, i, 4); if (g != null && g > 0) st++; else break; }
        m.streak = st;
        m.opm = o[L] != null ? o[L] : null; m.opmChg = o[L] != null && o[L - 4] != null ? o[L] - o[L - 4] : null;
        var ttm = p.slice(Math.max(0, L - 3), L + 1).filter(function (v) { return v != null; });
        m.ttmProfit = ttm.length === 4 ? ttm.reduce(function (a, b) { return a + b; }, 0) : null;
        m.loss = m.ttmProfit != null ? m.ttmProfit < 0 : p[L] != null && p[L] < 0;
        m.pe = R.pe != null && R.pe > 0 ? R.pe : null; m.roe = R.roe != null ? R.roe / 100 : null; m.roce = R.roce != null ? R.roce / 100 : null;
        m.dy = R.dy != null ? R.dy / 100 : null; m.mcap = R.mcap; m.price = R.price; m.high = R.high; m.low = R.low;
        if (R.de != null) m.de = R.de;
        else if (f.bs && f.bs.borrow) { var k = lastIdx(f.bs.borrow), eq = (f.bs.equity && f.bs.equity[k] || 0) + (f.bs.reserves && f.bs.reserves[k] || 0); m.de = eq > 0 ? f.bs.borrow[k] / eq : null; }
        else m.de = null;
        var G = f.growth || {};
        m.sales3y = G.sales && G.sales['3'] != null ? G.sales['3'] : null; m.profit3y = G.profit && G.profit['3'] != null ? G.profit['3'] : null; m.profit5y = G.profit && G.profit['5'] != null ? G.profit['5'] : null;
        var sh = f.shp;
        if (sh && sh.promoters) {
            var a = sh.promoters, j = lastIdx(a);
            m.prom = a[j]; m.promChg = j >= 4 && a[j - 4] != null ? a[j] - a[j - 4] : j >= 1 && a[0] != null ? a[j] - a[0] : null;
            var inst = function (x) { return (sh.fii && sh.fii[x] || 0) + (sh.dii && sh.dii[x] || 0); };
            m.fii = sh.fii ? sh.fii[j] : null; m.dii = sh.dii ? sh.dii[j] : null;
            m.instChg = j >= 2 && (sh.fii || sh.dii) ? inst(j) - inst(j - 2) : null;
        }
        m.pledge = (f.cons || []).some(function (c) { return /pledg/i.test(c); });
        return m;
    }
    function techMetrics(c, sc, bench, M) {
        var t = lastIdx(c);
        if (t < 30) return null;
        var P = M || X.prep(c), r = function (k) { return X.retAt(c, t, k); };
        var tm = { t: t, price: c[t], r1w: r(5), r1m: r(21), r3m: r(63), r6m: r(126), r1y: r(250), s20: P.s20[t], s50: P.s50[t], s200: P.s200[t], rsi: P.rsi[t] };
        tm.rsN3m = bench ? X.excess(tm.r3m, X.retAt(bench, t, 63)) : null;
        tm.rsS3m = sc ? X.excess(tm.r3m, X.retAt(sc, t, 63)) : null;
        tm.above50 = tm.s50 != null ? c[t] > tm.s50 : null; tm.above200 = tm.s200 != null ? c[t] > tm.s200 : null; tm.golden = tm.s50 != null && tm.s200 != null ? tm.s50 > tm.s200 : null;
        var hi = -Infinity, lo = Infinity;
        for (var i = Math.max(0, t - 249); i <= t; i++) if (c[i] != null) { hi = Math.max(hi, c[i]); lo = Math.min(lo, c[i]); }
        tm.hi52 = hi; tm.lo52 = lo; tm.fromHigh = c[t] / hi - 1;
        var lr = [];
        for (var k = Math.max(1, t - 19); k <= t; k++) if (c[k] != null && c[k - 1]) lr.push(Math.log(c[k] / c[k - 1]));
        var mu = mean(lr) || 0;
        tm.vol = lr.length > 5 ? Math.sqrt(lr.reduce(function (s, v) { return s + (v - mu) * (v - mu); }, 0) / (lr.length - 1)) * Math.sqrt(250) : null;
        var sw = X.swings(c, X.turnThreshold(c, 'normal', 0.03));
        tm.cur = sw.cur; tm.pivots = sw.pivots;
        var lows = sw.pivots.filter(function (p) { return p.kind === 'L' && p.v < c[t]; });
        tm.support = lows.length ? lows[lows.length - 1].v : null;
        var highs = sw.pivots.filter(function (p) { return p.kind === 'H' && p.v > c[t] * 1.02; });
        tm.resistance = highs.length ? highs[highs.length - 1].v : hi > c[t] * 1.02 ? hi : null;
        return tm;
    }

    // ─────────────── the score ───────────────
    var CALLS = {
        sbuy: { n: 'Strong buy', tone: 2, why: 'most parts line up: earnings, price trend and the sector' },
        buy: { n: 'Buy', tone: 1, why: 'more in its favour than against' },
        hold: { n: 'Hold', tone: 0, why: 'a mixed picture — keep, do not add' },
        reduce: { n: 'Reduce', tone: -1, why: 'more against it than in its favour' },
        sell: { n: 'Sell', tone: -2, why: 'weak on most counts' }
    };
    var PARTS = { earn: ['Earnings momentum', 25], qual: ['Quality', 10], value: ['Valuation', 15], trend: ['Trend & strength', 25], own: ['Who is buying', 10], sector: ['The sector', 15] };
    function lin(v, a, b) { if (v == null || !isFinite(v)) return null; var x = (v - a) / (b - a); return Math.round(Math.max(0, Math.min(1, x)) * 100); }
    function pc(v, d) { return X.pc(v, d); }
    function pts(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + ' pts'; }
    /** Weighted mean of the parts that have a value; null when none has. */
    function blend(items) {
        var w = 0, s = 0;
        items.forEach(function (x) { if (x[0] != null) { w += x[1]; s += x[0] * x[1]; } });
        return w ? Math.round(s / w) : null;
    }
    function why(list, cond, t, good) { if (cond) list.push({ t: t, g: good }); }
    /** The latest quarter's profit against a year ago in words: a swing between profit and loss is named, not shown as a percentage. */
    function profitText(f, long) {
        if (!f || f.profitYoY == null) return long ? 'Profit not known' : 'profit —';
        if (f.toLoss) return long ? 'Turned to a loss (a profit a year ago)' : 'profit → loss';
        if (f.fromLoss) return long ? 'Back to a profit (a loss a year ago)' : 'loss → profit';
        if (f.bothLoss) return long ? 'Loss ' + (f.profitYoY > 0 ? 'narrowed' : 'widened') + ' ' + pc(Math.abs(f.profitYoY), 0).replace('+', '') + ' on a year ago' : 'loss ' + (f.profitYoY > 0 ? 'narrower' : 'wider');
        return long ? 'Profit ' + pc(f.profitYoY, 0) + ' year on year' : 'profit ' + pc(f.profitYoY, 0);
    }
    function partEarn(f) {
        if (!f || f.quarters < 5) return null;
        var R = [];
        why(R, f.profitYoY != null, profitText(f, true) + ' in the ' + f.qLabel + ' quarter', f.profitYoY > 0.1 ? 1 : f.profitYoY < 0 ? -1 : 0);
        why(R, f.salesYoY != null, 'Sales ' + pc(f.salesYoY, 0) + ' year on year' + (f.salesYoYPrev != null ? ' (' + pc(f.salesYoYPrev, 0) + ' the quarter before)' : ''), f.salesYoY > 0.08 ? 1 : f.salesYoY < 0 ? -1 : 0);
        why(R, f.accel != null && Math.abs(f.accel) >= 0.08, f.accel > 0 ? 'Profit growth is speeding up' : 'Profit growth is slowing down', f.accel > 0 ? 1 : -1);
        why(R, f.opmChg != null && Math.abs(f.opmChg) >= 1, (f.fin ? 'Financing margin ' : 'Operating margin ') + pts(f.opmChg) + ' on a year ago (' + (f.opm != null ? f.opm.toFixed(0) + '%' : '') + ')', f.opmChg > 0 ? 1 : -1);
        why(R, f.streak >= 3, f.streak + ' quarters in a row of profit growth', 1);
        why(R, f.loss, 'Loss-making over the last four quarters', -1);
        var s = blend([[lin(f.profitYoY, -0.2, 0.3), 35], [lin(f.salesYoY, -0.05, 0.2), 25], [lin(f.accel, -0.2, 0.2), 15], [lin(f.opmChg, -3, 3), 15], [Math.min(4, f.streak) * 25, 10]]);
        if (f.loss && s != null) s = Math.min(s, 30);
        return { s: s, why: R };
    }
    function partQual(f) {
        if (!f) return null;
        var R = [];
        why(R, f.roe != null, 'Return on equity ' + pc(f.roe, 0).replace('+', ''), f.roe >= 0.15 ? 1 : f.roe < 0.08 ? -1 : 0);
        why(R, f.roce != null && !f.fin, 'Return on capital ' + pc(f.roce, 0).replace('+', ''), f.roce >= 0.15 ? 1 : f.roce < 0.08 ? -1 : 0);
        why(R, f.de != null && !f.fin, 'Debt ' + (f.de != null ? f.de.toFixed(2) : '') + '× equity', f.de < 0.5 ? 1 : f.de > 1.5 ? -1 : 0);
        why(R, f.profit5y != null, 'Profit grew ' + pc(f.profit5y, 0) + ' a year over 5 years', f.profit5y > 0.12 ? 1 : f.profit5y < 0 ? -1 : 0);
        var s = blend([[lin(f.roe, 0.06, 0.22), 40], [f.fin ? null : lin(f.roce, 0.08, 0.25), 30], [f.fin || f.de == null ? null : lin(-f.de, -1.5, -0.2), 30], [lin(f.profit5y, -0.05, 0.2), 20]]);
        return s == null ? null : { s: s, why: R };
    }
    function partValue(f, ctx) {
        if (!f) return null;
        var R = [];
        if (f.loss || f.pe == null) { if (f.loss) { R.push({ t: 'No P/E — it is making a loss', g: -1 }); return { s: 15, why: R }; } return null; }
        var med = ctx && ctx.secPe, rel = med ? f.pe / med : null, peg = f.profit3y != null && f.profit3y > 0.01 ? f.pe / (f.profit3y * 100) : null;
        why(R, rel != null, 'P/E ' + f.pe.toFixed(1) + ' against ' + (med ? med.toFixed(1) : '—') + ' for its sector (median)' + (rel != null ? ' — ' + (rel < 0.85 ? 'cheaper' : rel > 1.25 ? 'dearer' : 'in line') : ''), rel != null ? (rel < 0.85 ? 1 : rel > 1.25 ? -1 : 0) : 0);
        why(R, rel == null, 'P/E ' + f.pe.toFixed(1), 0);
        why(R, peg != null, 'P/E to growth ' + (peg != null ? peg.toFixed(1) : '') + (peg != null && peg < 1.2 ? ' — growth not fully priced' : peg != null && peg > 2.5 ? ' — priced well ahead of its growth' : ''), peg != null ? (peg < 1.2 ? 1 : peg > 2.5 ? -1 : 0) : 0);
        why(R, f.dy != null && f.dy >= 0.02, 'Dividend yield ' + pc(f.dy, 1), 1);
        var s = blend([[lin(rel, 1.8, 0.6), 60], [lin(peg, 3, 0.8), 40], [f.dy != null ? lin(f.dy, 0, 0.04) : null, 10]]);
        if (s == null) s = lin(f.pe, 60, 12);
        return { s: s, why: R };
    }
    function partTrend(tm) {
        if (!tm) return null;
        var R = [];
        why(R, tm.above200 != null, tm.above200 ? 'Above its 200-day average' : 'Below its 200-day average', tm.above200 ? 1 : -1);
        why(R, tm.golden != null && tm.above200 != null && tm.golden !== tm.above200, tm.golden ? '50-day average above the 200-day' : '50-day average below the 200-day', tm.golden ? 1 : -1);
        why(R, tm.rsN3m != null, (tm.rsN3m >= 0 ? 'Beat' : 'Trailed') + ' Nifty by ' + pc(Math.abs(tm.rsN3m), 1).replace('+', '') + ' in 3 months', tm.rsN3m > 0.02 ? 1 : tm.rsN3m < -0.02 ? -1 : 0);
        why(R, tm.rsS3m != null, (tm.rsS3m >= 0 ? 'Ahead of' : 'Behind') + ' its sector by ' + pc(Math.abs(tm.rsS3m), 1).replace('+', '') + ' in 3 months', tm.rsS3m > 0.02 ? 1 : tm.rsS3m < -0.02 ? -1 : 0);
        why(R, tm.fromHigh != null, tm.fromHigh > -0.03 ? 'At its 52-week high' : pc(tm.fromHigh, 0) + ' from its 52-week high', tm.fromHigh > -0.08 ? 1 : tm.fromHigh < -0.3 ? -1 : 0);
        why(R, !!tm.cur, tm.cur ? (tm.cur.dir > 0 ? 'In an up-move for ' : 'In a down-move for ') + tm.cur.len + ' sessions (' + pc(tm.cur.ret, 0) + ')' : '', tm.cur ? tm.cur.dir : 0);
        var s = blend([[tm.above200 == null ? null : tm.above200 ? 85 : 15, 20], [tm.above50 == null ? null : tm.above50 ? 75 : 25, 10], [tm.golden == null ? null : tm.golden ? 75 : 25, 10],
            [lin(tm.rsN3m, -0.12, 0.15), 20], [lin(tm.rsS3m, -0.1, 0.1), 15], [lin(tm.fromHigh, -0.35, 0), 15], [tm.cur ? (tm.cur.dir > 0 ? 75 : 25) : null, 10]]);
        return { s: s, why: R };
    }
    function partOwn(f) {
        if (!f || (f.promChg == null && f.instChg == null)) return null;
        var R = [];
        why(R, f.promChg != null && Math.abs(f.promChg) >= 0.3, 'Promoters ' + (f.promChg > 0 ? 'raised' : 'cut') + ' their stake by ' + Math.abs(f.promChg).toFixed(1) + ' pts in a year (now ' + (f.prom != null ? f.prom.toFixed(1) + '%' : '—') + ')', f.promChg > 0 ? 1 : -1);
        why(R, f.instChg != null && Math.abs(f.instChg) >= 0.3, 'FIIs + DIIs ' + (f.instChg > 0 ? 'bought ' : 'sold ') + Math.abs(f.instChg).toFixed(1) + ' pts in two quarters', f.instChg > 0 ? 1 : -1);
        why(R, f.pledge, 'Promoter shares are pledged', -1);
        var s = blend([[lin(f.promChg, -2, 1), 50], [lin(f.instChg, -2, 2), 50]]);
        if (s != null && f.pledge) s = Math.max(0, s - 20);
        return s == null ? null : { s: s, why: R };
    }
    function partSector(ctx) {
        if (!ctx || ctx.secScore == null) return null;
        var R = [], q = { Leading: 85, Improving: 70, Weakening: 40, Lagging: 20 };
        why(R, true, (ctx.secName || 'Its sector') + ' growth score ' + ctx.secScore + '/100' + (ctx.quad ? ', ' + ctx.quad : ''), ctx.secScore >= 60 ? 1 : ctx.secScore < 40 ? -1 : 0);
        why(R, ctx.season != null && ctx.season.tone, 'Season: ' + (ctx.season && ctx.season.text), ctx.season && ctx.season.tone > 0 ? 1 : -1);
        why(R, ctx.secDir != null, 'The sector is in ' + (ctx.secDir > 0 ? 'an up-move' : 'a down-move'), ctx.secDir || 0);
        var s = blend([[ctx.secScore, 40], [ctx.quad ? q[ctx.quad] : null, 25], [ctx.season ? 50 + 20 * ctx.season.tone : null, 15], [ctx.secDir ? (ctx.secDir > 0 ? 75 : 30) : null, 20]]);
        return { s: s, why: R };
    }
    function callOf(score, conf) {
        var k = score >= 72 ? 'sbuy' : score >= 60 ? 'buy' : score >= 45 ? 'hold' : score >= 35 ? 'reduce' : 'sell';
        if (conf === 'low') k = k === 'sbuy' ? 'buy' : k === 'sell' ? 'reduce' : k;
        return Object.assign({ k: k }, CALLS[k]);
    }
    /**
     * One stock: tm = techMetrics, fm = fundMetrics (may be null), ctx = {secScore, secName, quad, secDir, season {tone, text}, secPe}.
     * → {score, call, conf {k, pct}, parts {earn…: {n, w, s, why}}, plan {entry, stop, target, rr, text}, change [..], flags [..], summary}.
     */
    function recommend(tm, fm, ctx) {
        var parts = {}, raw = { earn: partEarn(fm), qual: partQual(fm), value: partValue(fm, ctx), trend: partTrend(tm), own: partOwn(fm), sector: partSector(ctx) };
        var w = 0, s = 0;
        Object.keys(PARTS).forEach(function (k) {
            var p = raw[k];
            parts[k] = { n: PARTS[k][0], w: PARTS[k][1], s: p && p.s != null ? p.s : null, why: p ? p.why : [] };
            if (parts[k].s != null) { w += PARTS[k][1]; s += parts[k].s * PARTS[k][1]; }
        });
        if (!w) return null;
        var score = Math.round(s / w), cov = w / 100, conf = { pct: Math.round(cov * 100), k: cov >= 0.85 ? 'high' : cov >= 0.6 ? 'medium' : 'low' };
        var call = callOf(score, conf.k), flags = [], change = [];
        if (tm && tm.rsi != null && tm.rsi > 75 && call.tone > 0) flags.push({ k: 'hot', t: 'Overbought (RSI ' + tm.rsi.toFixed(0) + ') — a better entry usually comes on a pullback' });
        if (tm && tm.rsi != null && tm.rsi < 30 && tm.above200) flags.push({ k: 'dip', t: 'Oversold (RSI ' + tm.rsi.toFixed(0) + ') while above its 200-day average — a dip in an uptrend' });
        if (fm && fm.loss) flags.push({ k: 'loss', t: 'Loss-making' });
        if (fm && fm.pledge) flags.push({ k: 'pledge', t: 'Promoter shares pledged' });
        if (!fm) flags.push({ k: 'nofund', t: 'Price-based only — earnings not read yet' });
        var plan = planOf(tm, call);
        // what would change the call: the weakest parts for a buy, the strongest missing for a sell
        var order = Object.keys(parts).filter(function (k) { return parts[k].s != null; }).sort(function (a, b) { return parts[a].s - parts[b].s; });
        if (call.tone > 0) {
            if (plan && plan.stop) change.push('A close below ' + X.num(plan.stop) + ' (the stop) would end the up-move');
            if (fm && fm.profitYoY != null) change.push('Profit growth turning negative in the next results');
            if (tm && tm.rsS3m != null && tm.rsS3m > 0) change.push('Falling behind its sector for a month or more');
        } else {
            if (tm && tm.cur && tm.cur.dir < 0) change.push('A rise above ' + X.num(tm.cur.turnLevel) + ' would turn the price up');
            if (tm && tm.s200 && tm.above200 === false) change.push('A close back above its 200-day average (' + X.num(tm.s200) + ')');
            if (fm && fm.profitYoY != null && fm.profitYoY <= 0) change.push('Profit growth turning positive in the next results');
            else if (order[0] && parts[order[0]].s < 40) change.push('Improvement in ' + parts[order[0]].n.toLowerCase());
        }
        var best = order.slice().reverse().filter(function (k) { return parts[k].s >= 60; }).slice(0, 2).map(function (k) { return parts[k].n.toLowerCase(); });
        var worst = order.filter(function (k) { return parts[k].s < 40; }).slice(0, 2).map(function (k) { return parts[k].n.toLowerCase(); });
        var summary = call.n + ' — ' + (best.length ? 'strong on ' + best.join(' and ') : 'nothing stands out') + (worst.length ? '; weak on ' + worst.join(' and ') : '') + (conf.k === 'low' ? ' (limited data)' : '') + '.';
        return { score: score, call: call, conf: conf, parts: parts, plan: plan, change: change.slice(0, 3), flags: flags, summary: summary };
    }
    /** Entry, stop and target from the price: the stop under the move's turn level / last swing low, the target at resistance or 2:1. */
    function planOf(tm, call) {
        if (!tm || !tm.price) return null;
        var p = tm.price, o = { price: p };
        if (call.tone > 0) {
            // A stretched stock is bought on a pullback to its 20-day average: the stop and target are set from that entry, not from today's price.
            var stretched = !!(tm.s20 && tm.s20 < p && (p / tm.s20 - 1 > 0.06 || tm.rsi > 72)), e = stretched ? tm.s20 : p;
            var cand = [tm.cur && tm.cur.dir > 0 ? tm.cur.turnLevel : null, tm.support, tm.s50 && tm.s50 < e ? tm.s50 * 0.98 : null].filter(function (v) { return v != null && v < e; });
            var stop = cand.length ? Math.max.apply(null, cand) : e * 0.92;
            stop = Math.min(e * 0.97, Math.max(e * 0.85, stop));
            var tgt = tm.resistance && tm.resistance > Math.max(p, e) * 1.03 ? tm.resistance : Math.max(e + 2 * (e - stop), p * 1.03);
            o.entry = e; o.stop = stop; o.target = tgt; o.rr = (tgt - e) / (e - stop);
            o.text = (stretched ? 'Buy on a pullback towards ' + X.num(e) + ' (the 20-day average, ' + pc(e / p - 1, 1) + ' from here)' : 'Buy near ' + X.num(p)) +
                '; stop ' + X.num(stop) + ' (' + pc(stop / e - 1, 1) + ')' + '; target ' + X.num(tgt) + ' (' + pc(tgt / e - 1, 1) + ')' + ', reward ' + o.rr.toFixed(1) + '× the risk';
        } else if (call.tone < 0) {
            o.exit = tm.resistance || (tm.s50 && tm.s50 > p ? tm.s50 : null);
            o.text = 'Avoid new buying' + (o.exit ? '; holders could use a rise towards ' + X.num(o.exit) + ' to reduce' : '') + (tm.cur && tm.cur.dir < 0 ? '; it turns up above ' + X.num(tm.cur.turnLevel) : '');
        } else o.text = 'Hold; add above ' + (tm.resistance ? X.num(tm.resistance) : 'its recent high') + (tm.support ? ', review below ' + X.num(tm.support) : '');
        return o;
    }

    // ─────────────── the sector ───────────────
    function medianOf(a) { return X.median(a.filter(function (v) { return v != null && isFinite(v); })); }
    var SCALLS = { over: { n: 'Overweight', tone: 1 }, neutral: { n: 'Neutral', tone: 0 }, under: { n: 'Underweight', tone: -1 } };
    /** items [{rec, fm}] of one sector + its growth score → {k, n, score, breadth {n, profitUp, salesMed, marginUp, buys, sells}, why}. */
    function sectorCall(secScore, items) {
        var withF = items.filter(function (x) { return x.fm && x.fm.profitYoY != null; });
        var b = { n: withF.length, profitUp: withF.length ? withF.filter(function (x) { return x.fm.profitYoY > 0; }).length / withF.length : null,
            salesMed: medianOf(withF.map(function (x) { return x.fm.salesYoY; })), profitMed: medianOf(withF.map(function (x) { return x.fm.profitYoY; })),
            marginUp: withF.filter(function (x) { return x.fm.opmChg != null; }).length ? withF.filter(function (x) { return x.fm.opmChg > 0; }).length / withF.filter(function (x) { return x.fm.opmChg != null; }).length : null,
            buys: items.filter(function (x) { return x.rec && x.rec.call.tone > 0; }).length, sells: items.filter(function (x) { return x.rec && x.rec.call.tone < 0; }).length, total: items.filter(function (x) { return x.rec; }).length };
        var stockMed = medianOf(items.map(function (x) { return x.rec ? x.rec.score : null; }));
        var score = blend([[secScore, 40], [b.n >= 2 ? lin(b.profitUp, 0.3, 0.8) : null, 30], [stockMed, 30]]);
        if (score == null) return null;
        var k = score >= 62 ? 'over' : score >= 45 ? 'neutral' : 'under', R = [];
        if (secScore != null) R.push({ t: 'Sector growth score ' + secScore + '/100', g: secScore >= 60 ? 1 : secScore < 40 ? -1 : 0 });
        if (b.n >= 2) R.push({ t: Math.round(b.profitUp * 100) + '% of its companies grew profit year on year (median ' + pc(b.profitMed, 0) + ', sales ' + pc(b.salesMed, 0) + ')', g: b.profitUp >= 0.6 ? 1 : b.profitUp < 0.4 ? -1 : 0 });
        if (b.marginUp != null && b.n >= 2) R.push({ t: Math.round(b.marginUp * 100) + '% widened their margins', g: b.marginUp >= 0.6 ? 1 : b.marginUp < 0.4 ? -1 : 0 });
        if (b.total) R.push({ t: b.buys + ' buy and ' + b.sells + ' sell calls among ' + b.total + ' stocks', g: b.buys > b.sells ? 1 : b.sells > b.buys ? -1 : 0 });
        return Object.assign({ k: k, score: score, breadth: b, why: R }, SCALLS[k]);
    }
    function sectorPe(fms) { var v = fms.filter(function (f) { return f && f.pe != null && !f.loss && f.pe < 300; }).map(function (f) { return f.pe; }); return v.length >= 2 ? X.median(v) : null; }

    // ─────────────── how earlier calls did ───────────────
    /**
     * snaps [{trade_day 'YYYY-MM-DD', sym, call (k), price}] kept each day; now {sym: price}; nifty {then(day) → level, now}.
     * The first day of each call per stock counts (a call is not counted again while it stands); only calls at least `minDays` old.
     */
    function trackRecord(snaps, now, niftyAt, niftyNow, today, minDays) {
        var bySym = {};
        snaps.slice().sort(function (a, b) { return a.trade_day < b.trade_day ? -1 : 1; }).forEach(function (s) {
            var l = bySym[s.sym] = bySym[s.sym] || [];
            if (!l.length || l[l.length - 1].call !== s.call) l.push(s);
        });
        var out = {}, minD = minDays == null ? 20 : minDays;
        Object.keys(bySym).forEach(function (sym) {
            bySym[sym].forEach(function (s) {
                var age = (Date.parse(today) - Date.parse(s.trade_day)) / 86400000, p0 = +s.price, p1 = now[sym], n0 = niftyAt(s.trade_day);
                if (age < minD || !p0 || !p1 || !n0 || !niftyNow) return;
                var ex = (p1 / p0) / (niftyNow / n0) - 1, k = s.call, tone = CALLS[k] ? CALLS[k].tone : 0;
                var o = out[k] = out[k] || { n: 0, sum: 0, right: 0, list: [] };
                o.n++; o.sum += ex; if (tone > 0 ? ex > 0 : tone < 0 ? ex < 0 : Math.abs(ex) < 0.05) o.right++;
                o.list.push({ sym: sym, day: s.trade_day, ex: ex, ret: p1 / p0 - 1 });
            });
        });
        Object.keys(out).forEach(function (k) { out[k].avg = out[k].sum / out[k].n; out[k].hit = out[k].right / out[k].n; });
        return out;
    }
    /** For the AI: one stock in one line. */
    function recoLine(name, sym, tm, fm, rec) {
        if (!rec) return name + ': no data';
        var p = rec.parts;
        return name + ' (' + sym + '): ' + rec.call.n + ', score ' + rec.score + '/100 (' + rec.conf.k + ' confidence)' +
            ' | ' + Object.keys(p).filter(function (k) { return p[k].s != null; }).map(function (k) { return p[k].n + ' ' + p[k].s; }).join(', ') +
            (fm ? ' | ' + fm.qLabel + ' quarter: sales ' + pc(fm.salesYoY, 0) + ' YoY, ' + profitText(fm) + (fm.toLoss || fm.fromLoss || fm.bothLoss ? '' : ' YoY') + (fm.opmChg != null ? ', margin ' + pts(fm.opmChg) : '') + (fm.pe ? ', P/E ' + fm.pe.toFixed(1) : '') + (fm.roe != null ? ', ROE ' + pc(fm.roe, 0) : '') + (fm.promChg != null ? ', promoter ' + pts(fm.promChg) : '') : ' | earnings not read') +
            (tm ? ' | price ' + X.num(tm.price) + ', 3M ' + pc(tm.r3m) + ', vs Nifty ' + pc(tm.rsN3m) + ', vs sector ' + pc(tm.rsS3m) + ', RSI ' + (tm.rsi != null ? tm.rsi.toFixed(0) : '—') : '') +
            (rec.plan && rec.plan.text ? ' | plan: ' + rec.plan.text : '');
    }

    return {
        text: text, num: num, parseTable: parseTable, parseScreener: parseScreener, parseYahooTs: parseYahooTs, growth: growth, profitText: profitText, fundMetrics: fundMetrics, techMetrics: techMetrics,
        CALLS: CALLS, PARTS: PARTS, SCALLS: SCALLS, lin: lin, recommend: recommend, planOf: planOf, sectorCall: sectorCall, sectorPe: sectorPe, trackRecord: trackRecord, recoLine: recoLine
    };
});
