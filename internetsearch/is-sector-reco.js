/*
 * Internet Search — Sectors · earnings and buy / sell calls (window.ISXR). Loaded after is-sector-season.js.
 *   - each stock's results and ratios read from its Screener.in page (consolidated, else standalone; Yahoo's quarterly
 *     figures when Screener cannot be read), kept on this PC in DuckDB (w2_sx_fund) and read again after 3 days;
 *   - every stock of every sector scored by the recommendation engine (is-reco-engine.js): earnings momentum, quality,
 *     valuation against its sector, trend & strength, who is buying, the sector — a call, how sure, why, a plan;
 *   - "Stock ideas" card: top buys and sells across the sectors, calls that changed since the last day, how earlier
 *     calls did against Nifty (one snapshot per trading day kept in w2_sx_reco), every stock in a sortable table;
 *   - the sector page: the sector's call (Overweight / Neutral / Underweight), its earnings breadth, its stocks;
 *   - a stock page in a dialog: the parts of the score with their reasons, the plan, quarterly results, shareholding,
 *     ratios, pros / cons, the price with stop and target, and an AI earnings brief (web search; kept on this PC).
 * Information, not investment advice: the page says so.
 */
var ISXR = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, X = window.ISXE, R = window.ISRE, esc = E.esc, DB = C.DB;
    var FIN = { bank: 1, psubank: 1, fin: 1 }, DAYMS = 86400000, UP = '#0aac23', DN = '#dc3c3d';
    var ctx = null, FUND = {}, F = { loaded: false, loading: null, busy: null, done: 0, total: 0, fails: 0, err: '', ver: 0, stop: false }, DIRTY = {}, CACHE = { key: '', bySec: {} };
    var SNAPS = [], snapLoaded = false, snapSig = '', snapCleaned = false, saveT = null, EARN = {};

    function st() {
        var S = ctx.S;
        if (!S.rc || typeof S.rc !== 'object') S.rc = {};
        var o = S.rc;
        if (['all', 'buy', 'sell'].indexOf(o.filter) < 0) o.filter = 'all';
        if (!o.sort) { o.sort = 'score'; o.dir = -1; }
        return o;
    }
    function pc(v, d) { return X.pc(v, d); }
    function cls(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
    function each(box, sel, fn) { if (box) Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }
    function json(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
    function ago(t) { var m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 90 ? m + ' min ago' : m < 48 * 60 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
    function today() { var c = ctx.cal(); return c ? X.dayStr(c.days[c.days.length - 1]) : ''; }
    function code(sym) { return sym.replace(/\.NS$/, ''); }
    function callChip(c, sm) { return c ? '<span class="sx-call c' + c.tone + (sm ? ' sm' : '') + '" title="' + esc(c.why) + '">' + esc(c.n) + '</span>' : ''; }
    function ring(score, size) {
        if (score == null) return '<span class="sx-rr" style="width:' + size + 'px;height:' + size + 'px">—</span>';
        var col = score >= 72 ? '#047857' : score >= 60 ? '#16a34a' : score >= 45 ? '#64748b' : score >= 35 ? '#d97706' : '#b91c1c';
        return '<span class="sx-rr" style="width:' + size + 'px;height:' + size + 'px;background:conic-gradient(' + col + ' ' + score * 3.6 + 'deg,#e2e8f0 0)"><b style="color:' + col + '">' + score + '</b></span>';
    }

    // ─────────────── reading the earnings (Screener.in, else Yahoo) ───────────────
    function scrUrl(sym, cons) { return 'https://www.screener.in/company/' + encodeURIComponent(code(sym)) + '/' + (cons ? 'consolidated/' : ''); }
    function yUrl(sym) {
        var p2 = Math.floor(Date.now() / 1000), p1 = p2 - 3 * 366 * 86400;
        return 'https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/' + encodeURIComponent(sym) + '?symbol=' + encodeURIComponent(sym) +
            '&type=quarterlyTotalRevenue,quarterlyNetIncome,quarterlyDilutedEPS,trailingPeRatio,trailingMarketCap&period1=' + p1 + '&period2=' + p2;
    }
    function hasQ(f) { return !!(f && f.q && ((f.q.sales || []).some(function (v) { return v != null; }) || (f.q.profit || []).some(function (v) { return v != null; }))); }
    function tryScreener(sym, cons) {
        var u = scrUrl(sym, cons);
        return C.get(u, { timeoutS: 20, maxBytes: 4000000 }).then(function (r) {
            if (!r.ok || r.status >= 400) throw new Error(r.status === 404 ? 'no page for ' + code(sym) : (r.error || 'HTTP ' + r.status));
            var f = R.parseScreener(r.body, r.finalUrl || u);
            f.consolidated = cons && /consolidated/.test(r.finalUrl || u);
            return f;
        });
    }
    function fetchFund(sym) {
        var errs = [];
        return tryScreener(sym, true).then(function (f) {
            if (hasQ(f)) return f;
            return tryScreener(sym, false).then(function (g) { return hasQ(g) ? g : f; }, function () { return f; });
        }).then(null, function (e) { errs.push('Screener: ' + e.message); return tryScreener(sym, false); })
            .then(null, function (e) {
                if (errs.length < 2) errs.push('Screener: ' + e.message);
                return C.getJson(yUrl(sym), { timeoutS: 20 }).then(function (j) { return R.parseYahooTs(j, yUrl(sym)); });
            })
            .then(function (f) {
                FUND[sym] = { at: Date.now(), src: f.src, ok: true, err: f.src === 'screener' ? '' : errs.join(' · '), url: f.url, f: f };
                DIRTY[sym] = 1; F.ver++;
                return f;
            }, function (e) {
                errs.push('Yahoo: ' + e.message);
                var o = FUND[sym] || {};
                FUND[sym] = { at: o.at || 0, src: o.src || '', ok: !!o.f, err: errs.join(' · '), url: o.url || '', f: o.f || null, bad: Date.now() };
                DIRTY[sym] = 1; F.ver++;
                throw new Error(errs.join(' · '));
            });
    }
    function needs(sym) {
        var x = FUND[sym];
        if (!x) return true;
        if (!x.f) return !x.bad || Date.now() - x.bad > 12 * 3600000;
        return Date.now() - (x.at || 0) > 3 * DAYMS;
    }
    function loadFund() {
        if (F.loading) return F.loading;
        F.loading = DB.select('w2_sx_fund', {}).then(function (rows) {
            rows.forEach(function (x) { FUND[x.sym] = { at: +x.read_at || 0, src: x.src || '', ok: x.ok === '1', err: x.err || '', url: x.url || '', f: json(x.data_json, null), bad: x.ok === '1' ? 0 : +x.read_at || 0 }; });
            F.loaded = true; F.ver++;
        }, function () { F.loaded = true; });
        return F.loading;
    }
    function persist() {
        var syms = Object.keys(DIRTY).filter(function (k) { return FUND[k]; });
        if (!syms.length) return;
        DIRTY = {};
        DB.put('w2_sx_fund', { sym: syms }, syms.map(function (k) { var x = FUND[k]; return { sym: k, src: x.src || '', read_at: String(x.f ? x.at || '' : x.bad || ''), ok: x.f ? '1' : '0', err: x.err || '', url: x.url || '', data_json: x.f ? JSON.stringify(x.f) : '' }; }))
            .then(null, function () { syms.forEach(function (k) { DIRTY[k] = 1; }); });
    }
    function pool(list, n, fn) {
        var i = 0;
        function next() {
            if (i >= list.length || F.stop) return Promise.resolve();
            var k = i++;
            return Promise.resolve().then(function () { return fn(list[k]); }).then(null, function () { /* counted */ }).then(function () { return new Promise(function (r) { setTimeout(r, 350); }); }).then(next);
        }
        var runs = []; for (var j = 0; j < Math.min(n, list.length); j++) runs.push(next());
        return Promise.all(runs);
    }
    /** Read the earnings of these stocks (only those missing or older than 3 days unless `force`), 2 at a time. */
    function readFunds(syms, force) {
        if (F.busy) return F.busy;
        var list = E.uniq(syms).filter(function (s) { return force || needs(s); });
        if (!list.length) { C.toast('Earnings are up to date for these stocks (read in the last 3 days)'); return Promise.resolve(); }
        F.done = 0; F.total = list.length; F.fails = 0; F.err = ''; F.stop = false;
        F.busy = pool(list, 2, function (s) {
            return fetchFund(s).then(null, function (e) { F.fails++; F.err = e.message; }).then(function () { F.done++; if (F.done % 4 === 0) persist(); repaintAll(); });
        }).then(function () {
            persist(); F.busy = null; repaintAll();
            if (F.fails && F.fails === F.total) C.toast('No earnings could be read — ' + F.err, 'err');
            else if (!F.stop) C.toast('Earnings read for ' + (F.total - F.fails) + ' of ' + F.total + ' stocks');
            scheduleSave();
        });
        repaintAll();
        return F.busy;
    }

    // ─────────────── the calls ───────────────
    function recosOf(k) {
        var key = ctx.lastAt() + '|' + F.ver + '|' + (ctx.cal() ? ctx.cal().days.length : 0);
        if (CACHE.key !== key) CACHE = { key: key, bySec: {} };
        if (CACHE.bySec[k]) return CACHE.bySec[k];
        var r = ctx.res()[k], cal = ctx.cal();
        if (!r || !r.A || !cal) return null;
        var A = r.A, mem = A.M || [], fin = !!FIN[k];
        var fms = mem.map(function (M) { var x = FUND[M.s]; return x && x.f ? R.fundMetrics(x.f, fin) : null; });
        var cur = ISXM.turnNow(r, 'abs:normal'), sea = window.ISXS && ISXS.seasonNow ? ISXS.seasonNow(k) : null;
        var sctx = { secScore: A.score, secName: r.sec.n, quad: A.rot && A.rot.q, secDir: cur ? cur.dir : null, season: sea, secPe: R.sectorPe(fms) };
        var items = mem.map(function (M, i) {
            var tm = null; try { tm = R.techMetrics(M.c, r.c, cal.bench, M); } catch (e) { tm = null; }
            var rec = tm || fms[i] ? R.recommend(tm, fms[i], sctx) : null;
            return { sym: M.s, n: M.n, k: k, sec: r.sec, tm: tm, fm: fms[i], rec: rec, fund: FUND[M.s] || null };
        });
        var out = { k: k, sec: r.sec, r: r, items: items, sctx: sctx, call: R.sectorCall(A.score, items), fundN: fms.filter(Boolean).length };
        CACHE.bySec[k] = out;
        return out;
    }
    /** Every stock once (its first sector), the sectors on screen only unless `all`. */
    function allItems(all) {
        var seen = {}, out = [];
        ctx.sectors().forEach(function (sec) {
            if (!all && ctx.visible && !ctx.visible(sec)) return;
            var g = recosOf(sec.k);
            if (!g) return;
            g.items.forEach(function (x) { if (x.rec && !seen[x.sym]) { seen[x.sym] = 1; out.push(x); } });
        });
        return out;
    }
    function memberSyms(k) { var out = []; (k ? [ctx.secOf(k)] : ctx.sectors()).forEach(function (s) { if (s) s.basket.forEach(function (m) { out.push(m.s); }); }); return E.uniq(out); }

    // ─────────────── snapshots: one per trading day (what "changed" and the track record compare with) ───────────────
    function loadSnaps() {
        return DB.select('w2_sx_reco', {}).then(function (rows) { SNAPS = rows; snapLoaded = true; }, function () { snapLoaded = true; });
    }
    function scheduleSave() {
        clearTimeout(saveT);
        saveT = setTimeout(function () {
            if (ctx.busy() || F.busy || !snapLoaded) return;
            var day = today(), items = allItems(true);
            if (!day || !items.length) return;
            var now = new Date().toISOString(), rows = items.map(function (x) { return { trade_day: day, sym: x.sym, sec: x.k, call: x.rec.call.k, score: String(x.rec.score), conf: x.rec.conf.k, price: x.tm ? x.tm.price.toFixed(2) : '', saved_at: now }; });
            var sig = day + rows.map(function (x) { return x.sym + x.call + x.score; }).join('|');
            if (sig === snapSig) return;
            snapSig = sig;
            SNAPS = SNAPS.filter(function (x) { return x.trade_day !== day; }).concat(rows);
            var p = DB.put('w2_sx_reco', { trade_day: day }, rows);
            if (!snapCleaned) {
                snapCleaned = true;
                var cut = X.dayStr(X.dayOf(Date.now()) - 400), old = E.uniq(SNAPS.filter(function (x) { return x.trade_day < cut; }).map(function (x) { return x.trade_day; }));
                if (old.length) { SNAPS = SNAPS.filter(function (x) { return x.trade_day >= cut; }); p = p.then(function () { return DB.put('w2_sx_reco', { trade_day: old }, []); }); }
            }
            p.then(null, function () { snapSig = ''; });
        }, 2000);
    }
    function prevCalls() {
        var day = today(), days = E.uniq(SNAPS.map(function (x) { return x.trade_day; })).filter(function (d) { return d < day; }).sort();
        if (!days.length) return null;
        var d = days[days.length - 1], m = {};
        SNAPS.forEach(function (x) { if (x.trade_day === d) m[x.sym] = x; });
        return { day: d, by: m };
    }
    function track() {
        var cal = ctx.cal();
        if (!cal || !SNAPS.length) return null;
        var idx = {}; cal.days.forEach(function (d, i) { idx[X.dayStr(d)] = i; });
        var now = {}; allItems(true).forEach(function (x) { if (x.tm) now[x.sym] = x.tm.price; });
        var n = cal.bench.length - 1;
        return R.trackRecord(SNAPS, now, function (day) { var i = idx[day]; return i != null ? cal.bench[i] : null; }, cal.bench[n], today(), 20);
    }

    // ─────────────── the "Stock ideas" card ───────────────
    function cardHtml() {
        return '<div class="sx-card sx-ideas"><div class="sx-h"><b><i class="fas fa-lightbulb"></i> Stock ideas</b><span class="muted">buy / sell calls from earnings, valuation, trend and the sector — click a stock for why</span><span class="sp"></span>' +
            '<div class="seg sx-rcf"><button data-f="all">All</button><button data-f="buy">Buys</button><button data-f="sell">Sells</button></div>' +
            '<select class="sx-rcs" title="Sector"></select>' +
            '<button class="btn sm sx-rcread" title="Read results and ratios from Screener.in for every stock (2 at a time)"><i class="fas fa-file-invoice-dollar"></i> Read earnings</button>' +
            '<button class="btn sm sx-rcx"><i class="fas fa-file-excel"></i> Excel</button></div><div class="sx-idb"></div></div>';
    }
    function wireCard(card) {
        var o = st();
        each(card, '.sx-rcf [data-f]', function (b) { b.onclick = function () { o.filter = b.getAttribute('data-f'); ctx.save(); paintIdeas(); }; });
        var ss = card.querySelector('.sx-rcs');
        ss.onchange = function () { o.sec = ss.value; ctx.save(); paintIdeas(); };
        card.querySelector('.sx-rcread').onclick = function () { if (F.busy) { F.stop = true; return; } readFunds(memberSyms(o.sec || null)); };
        card.querySelector('.sx-rcx').onclick = exportExcel;
    }
    function progHtml() {
        if (F.busy) return '<div class="sx-ssprog"><i class="fas fa-circle-notch fa-spin"></i> Reading results and ratios — ' + F.done + ' of ' + F.total + (F.fails ? ' · ' + F.fails + ' not found' : '') + ' · kept on this PC <a href="#" class="sx-rcstop">Stop</a><div class="bar"><i style="width:' + Math.round(F.done / Math.max(1, F.total) * 100) + '%"></i></div></div>';
        return '';
    }
    function kv(x) {
        var f = x.fm, t = x.tm, out = [];
        if (f && f.profitYoY != null) out.push('<span class="' + cls(f.profitYoY) + '">' + esc(R.profitText(f)) + '</span>');
        if (f && f.salesYoY != null) out.push('sales ' + pc(f.salesYoY, 0));
        if (f && f.pe != null) out.push('P/E ' + f.pe.toFixed(0) + (x.rec && ctxPe(x) ? ' <small>(' + ctxPe(x).toFixed(0) + ')</small>' : ''));
        if (t && t.rsN3m != null) out.push('<span class="' + cls(t.rsN3m) + '">' + pc(t.rsN3m, 0) + ' vs Nifty 3M</span>');
        return out.join(' · ');
    }
    function ctxPe(x) { var g = recosOf(x.k); return g && g.sctx.secPe; }
    function ideaHtml(x) {
        return '<a href="#" class="sx-ri" data-sym="' + esc(x.sym) + '" data-k="' + x.k + '">' + ring(x.rec.score, 38) + '<div class="sx-rib"><div><b>' + esc(x.n) + '</b> ' + callChip(x.rec.call, true) + ' <small class="muted">' + esc(x.sec.short || x.sec.n) + '</small>' +
            (x.rec.conf.k !== 'high' ? ' <small class="sx-conf ' + x.rec.conf.k + '" title="How much of the data was there">' + x.rec.conf.k + '</small>' : '') + '</div><div class="sx-ris">' + esc(x.rec.summary) + '</div><div class="sx-rik">' + kv(x) + '</div></div></a>';
    }
    function paintIdeas() {
        var card = ctx.el() && ctx.el().querySelector('.sx-ideas');
        if (!card) return;
        var o = st(), body = card.querySelector('.sx-idb'), ss = card.querySelector('.sx-rcs');
        each(card, '.sx-rcf [data-f]', function (b) { b.classList.toggle('on', b.getAttribute('data-f') === o.filter); });
        ss.innerHTML = '<option value="">All sectors</option>' + ctx.sectors().map(function (s) { return '<option value="' + s.k + '">' + esc(s.n) + '</option>'; }).join('');
        ss.value = o.sec || '';
        var rb = card.querySelector('.sx-rcread');
        rb.innerHTML = F.busy ? '<i class="fas fa-stop"></i> Stop reading' : '<i class="fas fa-file-invoice-dollar"></i> Read earnings' + (o.sec ? ' (' + esc((ctx.secOf(o.sec) || {}).short || '') + ')' : '');
        if (!ctx.cal()) { body.innerHTML = '<div class="skel"><i style="height:160px"></i></div>'; return; }
        var items = allItems(false).filter(function (x) { return !o.sec || x.k === o.sec; });
        var withF = items.filter(function (x) { return x.fm; }).length;
        var shown = items.filter(function (x) { return o.filter === 'all' || (o.filter === 'buy' ? x.rec.call.tone > 0 : x.rec.call.tone < 0); });
        // the top lists rank by how sure the call is too: a price-only call gives way to one backed by the results
        var sure = function (x) { return x.rec.conf.k === 'low' ? 10 : x.rec.conf.k === 'medium' ? 4 : 0; };
        var buys = shown.filter(function (x) { return x.rec.call.tone > 0; }).sort(function (a, b) { return (b.rec.score - sure(b)) - (a.rec.score - sure(a)); });
        var sells = shown.filter(function (x) { return x.rec.call.tone < 0; }).sort(function (a, b) { return (a.rec.score + sure(a)) - (b.rec.score + sure(b)); });
        var cov = '<div class="sx-rcov">' + (withF ? '<i class="fas fa-database"></i> Earnings read for <b>' + withF + ' of ' + items.length + '</b> stocks' : '<i class="fas fa-circle-info"></i> Calls are <b>price-based</b> until the earnings are read') +
            (withF < items.length && !F.busy ? ' — <a href="#" class="sx-rcrest">read ' + (items.length - withF) + ' more</a> (Screener.in, else Yahoo; kept on this PC, read again after 3 days)' : '') + '</div>';
        body.innerHTML = progHtml() + cov + changesHtml(items) + trackHtml() +
            '<div class="sx-ri2">' +
            (o.filter !== 'sell' ? '<div><div class="sx-rih up"><i class="fas fa-arrow-trend-up"></i> Top buys <small class="muted">' + buys.length + ' buy calls</small></div>' + (buys.length ? buys.slice(0, 8).map(ideaHtml).join('') : '<div class="muted sx-pad">No buy calls right now.</div>') + '</div>' : '') +
            (o.filter !== 'buy' ? '<div><div class="sx-rih dn"><i class="fas fa-arrow-trend-down"></i> Sell / avoid <small class="muted">' + sells.length + ' sell calls</small></div>' + (sells.length ? sells.slice(0, 8).map(ideaHtml).join('') : '<div class="muted sx-pad">No sell calls right now.</div>') + '</div>' : '') +
            '</div><details class="sx-rall"' + (o.open ? ' open' : '') + '><summary>Every stock (' + shown.length + ') — sortable</summary><div class="sx-rtw">' + tableHtml(shown) + '</div></details>' +
            '<div class="sx-mvnote muted"><i class="fas fa-circle-info"></i> Each call adds up six parts — earnings momentum (25), quality (10), valuation against the sector (15), trend & strength (25), who is buying (10) and the sector (15); a part without data is left out and the call is marked less sure. ' +
            'Strong buy ≥ 72, Buy ≥ 60, Hold ≥ 45, Reduce ≥ 35, else Sell. Results from the company\'s Screener.in page (Yahoo when it cannot be read). Information, not investment advice — check the company\'s filings before you act.</div>';
        wireBody(body);
    }
    function changesHtml(items) {
        var pv = prevCalls();
        if (!pv) return '';
        var ch = items.map(function (x) { var p = pv.by[x.sym]; return p && p.call !== x.rec.call.k && R.CALLS[p.call] ? { x: x, from: R.CALLS[p.call], d: x.rec.call.tone - R.CALLS[p.call].tone } : null; }).filter(Boolean).sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); });
        if (!ch.length) return '';
        var dt = new Date(pv.day + 'T00:00:00Z').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
        return '<div class="sx-rch"><b><i class="fas fa-arrows-rotate"></i> Calls changed since ' + esc(dt) + '</b><div class="sx-since-l">' + ch.slice(0, 12).map(function (c) {
            return '<a href="#" class="sx-ch ' + (c.d > 0 ? 'up' : 'dn') + '" data-sym="' + esc(c.x.sym) + '" data-k="' + c.x.k + '"><b>' + esc(c.x.n) + '</b> ' + esc(c.from.n) + ' → ' + esc(c.x.rec.call.n) + '</a>';
        }).join('') + (ch.length > 12 ? '<span class="muted">and ' + (ch.length - 12) + ' more</span>' : '') + '</div></div>';
    }
    function trackHtml() {
        var t = track();
        if (!t || !Object.keys(t).length) return '';
        var order = ['sbuy', 'buy', 'hold', 'reduce', 'sell'].filter(function (k) { return t[k]; });
        return '<div class="sx-rtr"><b><i class="fas fa-flag-checkered"></i> How earlier calls did</b> <span class="muted">calls at least 4 weeks old, from the day each was first made, against Nifty</span><div class="sx-since-l">' + order.map(function (k) {
            var o = t[k], c = R.CALLS[k];
            return '<span class="sx-ch ' + (o.avg >= 0 ? 'up' : 'dn') + '" title="' + esc(o.list.slice(0, 12).map(function (l) { return l.sym + ' ' + l.day + ' ' + pc(l.ex); }).join(' · ')) + '">' + callChip(c, true) + ' ' + o.n + ' calls · <b>' + pc(o.avg) + '</b> vs Nifty · ' + Math.round(o.hit * 100) + '% right</span>';
        }).join('') + '</div></div>';
    }
    var COLS = [['n', 'Stock', 'l'], ['sec', 'Sector', 'l'], ['call', 'Call', 'l'], ['score', 'Score'], ['conf', 'Data'], ['price', 'Price'], ['rsN', 'vs Nifty 3M'], ['rsS', 'vs sector 3M'], ['pyoy', 'Profit YoY'], ['syoy', 'Sales YoY'], ['opm', 'Margin Δ'], ['pe', 'P/E'], ['roe', 'ROE'], ['prom', 'Promoter Δ'], ['plan', 'Plan', 'l']];
    function val(x, k) {
        var f = x.fm || {}, t = x.tm || {};
        switch (k) {
            case 'n': return x.n; case 'sec': return x.sec.n; case 'call': return x.rec.call.tone; case 'score': return x.rec.score; case 'conf': return x.rec.conf.pct; case 'price': return t.price;
            case 'rsN': return t.rsN3m; case 'rsS': return t.rsS3m; case 'pyoy': return f.profitYoY; case 'syoy': return f.salesYoY; case 'opm': return f.opmChg; case 'pe': return f.pe; case 'roe': return f.roe; case 'prom': return f.promChg;
            default: return null;
        }
    }
    /** The plan in one line for the tables (the whole sentence on hover). */
    function planShort(pl, call) {
        if (!pl) return '';
        if (call.tone > 0) return (pl.entry && pl.entry < pl.price * 0.995 ? 'entry ' + X.num(pl.entry).replace(/\.\d+$/, '') + ' · ' : '') + 'stop ' + X.num(pl.stop).replace(/\.\d+$/, '') + ' · target ' + X.num(pl.target).replace(/\.\d+$/, '');
        if (call.tone < 0) return 'avoid' + (pl.exit ? ' · reduce near ' + X.num(pl.exit).replace(/\.\d+$/, '') : '');
        return 'hold';
    }
    function tableHtml(items, noSec) {
        var o = st(), cols = COLS.filter(function (c) { return !noSec || c[0] !== 'sec'; });
        var list = items.slice().sort(function (a, b) {
            var x = val(a, o.sort), y = val(b, o.sort);
            if (typeof x === 'string' || typeof y === 'string') return String(x || '').localeCompare(String(y || '')) * o.dir;
            if (x == null) return 1; if (y == null) return -1;
            return (x - y) * o.dir;
        });
        var p = function (v, d) { return v == null ? '<span class="muted">—</span>' : '<span class="' + cls(v) + '">' + pc(v, d == null ? 0 : d) + '</span>'; };
        return '<table class="sx-t sx-rt"><thead><tr>' + cols.map(function (c) { return '<th class="' + (c[2] || '') + (o.sort === c[0] ? ' on' : '') + '" data-s="' + c[0] + '">' + c[1] + (o.sort === c[0] ? (o.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
            list.map(function (x) {
                var f = x.fm || {}, t = x.tm || {};
                return '<tr data-sym="' + esc(x.sym) + '" data-k="' + x.k + '"><td class="l"><b>' + esc(x.n) + '</b> <small class="muted">' + esc(code(x.sym)) + '</small></td>' + (noSec ? '' : '<td class="l">' + esc(x.sec.short || x.sec.n) + '</td>') + '<td class="l">' + callChip(x.rec.call, true) + '</td>' +
                    '<td><b>' + x.rec.score + '</b></td><td><small class="sx-conf ' + x.rec.conf.k + '">' + x.rec.conf.k + '</small></td><td>' + (t.price ? X.num(t.price) : '—') + '</td><td>' + p(t.rsN3m) + '</td><td>' + p(t.rsS3m) + '</td><td>' + (f.toLoss || f.fromLoss ? '<span class="' + cls(f.profitYoY) + '" title="' + esc(R.profitText(f, true)) + '">' + (f.toLoss ? '→ loss' : '→ profit') + '</span>' : p(f.profitYoY)) + '</td><td>' + p(f.salesYoY) + '</td>' +
                    '<td>' + (f.opmChg == null ? '<span class="muted">—</span>' : '<span class="' + cls(f.opmChg) + '">' + (f.opmChg > 0 ? '+' : '') + f.opmChg.toFixed(1) + '</span>') + '</td><td>' + (f.pe == null ? '<span class="muted">—</span>' : f.pe.toFixed(1)) + '</td><td>' + (f.roe == null ? '<span class="muted">—</span>' : pc(f.roe, 0).replace('+', '')) + '</td>' +
                    '<td>' + (f.promChg == null ? '<span class="muted">—</span>' : '<span class="' + cls(f.promChg) + '">' + (f.promChg > 0 ? '+' : '') + f.promChg.toFixed(1) + '</span>') + '</td><td class="l sx-rplan" title="' + esc(x.rec.plan && x.rec.plan.text || '') + '">' + planShort(x.rec.plan, x.rec.call) + '</td></tr>';
            }).join('') + '</tbody></table>';
    }
    function wireBody(body) {
        var o = st();
        each(body, '[data-sym]', function (a) { a.addEventListener('click', function (e) { e.preventDefault(); openStock(a.getAttribute('data-sym'), a.getAttribute('data-k')); }); });
        each(body, '.sx-rt th[data-s]', function (h) { h.onclick = function () { var s = h.getAttribute('data-s'); if (o.sort === s) o.dir = -o.dir; else { o.sort = s; o.dir = ['n', 'sec'].indexOf(s) >= 0 ? 1 : -1; } o.open = true; ctx.save(); paintIdeas(); }; });
        var det = body.querySelector('.sx-rall'); if (det) det.addEventListener('toggle', function () { o.open = det.open; ctx.save(); });
        each(body, '.sx-rcrest', function (a) { a.onclick = function (e) { e.preventDefault(); readFunds(memberSyms(o.sec || null)); }; });
        each(body, '.sx-rcstop', function (a) { a.onclick = function (e) { e.preventDefault(); F.stop = true; }; });
    }
    function exportExcel() {
        var items = allItems(false), o = st();
        if (o.sec) items = items.filter(function (x) { return x.k === o.sec; });
        if (!items.length) { C.toast('No calls yet', 'err'); return; }
        var p = function (v) { return v == null ? '' : (v * 100).toFixed(2); };
        var cols = ['Stock', 'Symbol', 'Sector', 'Call', 'Score', 'Data', 'Price', '3M %', 'vs Nifty 3M %', 'vs sector 3M %', 'RSI', 'Quarter', 'Sales YoY %', 'Profit YoY %', 'Margin change pts', 'P/E', 'Sector P/E', 'ROE %', 'ROCE %', 'Debt / equity', 'Promoter change pts', 'FII+DII change pts']
            .concat(Object.keys(R.PARTS).map(function (k) { return R.PARTS[k][0]; }), ['Plan', 'Stop', 'Target', 'What would change it', 'Source', 'Read']);
        var data = items.map(function (x) {
            var f = x.fm || {}, t = x.tm || {}, r = x.rec, fu = x.fund || {};
            return [x.n, x.sym, x.sec.n, r.call.n, r.score, r.conf.k, t.price ? t.price.toFixed(2) : '', p(t.r3m), p(t.rsN3m), p(t.rsS3m), t.rsi != null ? t.rsi.toFixed(0) : '', f.qLabel || '', p(f.salesYoY), p(f.profitYoY), f.opmChg != null ? f.opmChg.toFixed(1) : '', f.pe != null ? f.pe.toFixed(1) : '', ctxPe(x) ? ctxPe(x).toFixed(1) : '', p(f.roe), p(f.roce), f.de != null ? f.de.toFixed(2) : '', f.promChg != null ? f.promChg.toFixed(2) : '', f.instChg != null ? f.instChg.toFixed(2) : '']
                .concat(Object.keys(R.PARTS).map(function (k) { return r.parts[k].s == null ? '' : r.parts[k].s; }), [r.plan ? r.plan.text : '', r.plan && r.plan.stop ? r.plan.stop.toFixed(2) : '', r.plan && r.plan.target ? r.plan.target.toFixed(2) : '', r.change.join('; '), fu.src || 'price only', fu.at ? new Date(fu.at).toISOString().slice(0, 10) : '']);
        });
        IS.exportExcel('stock-ideas-' + new Date().toISOString().slice(0, 10) + '.xls', cols, data);
    }

    // ─────────────── the sector page ───────────────
    function detailHtml() { return '<div class="sx-rsec"></div>'; }
    function wireDetail(box, r) { paintSector(box.querySelector('.sx-rsec'), r.sec.k); }
    function paintSector(el, k) {
        if (!el) return;
        var g = recosOf(k);
        if (!g) { el.innerHTML = ''; return; }
        var c = g.call, b = c ? c.breadth : null, n = g.items.length, list = g.items.filter(function (x) { return x.rec; }).sort(function (a, z) { return z.rec.score - a.rec.score; });
        el.innerHTML = '<div class="sx-sub"><b><i class="fas fa-file-invoice-dollar"></i> Earnings and calls</b><span class="muted"> · its ' + n + ' stocks</span><span class="sp"></span>' +
            '<button class="btn sm sx-rsread">' + (F.busy ? '<i class="fas fa-circle-notch fa-spin"></i> Reading…' : '<i class="fas fa-file-invoice-dollar"></i> ' + (g.fundN ? 'Refresh earnings' : 'Read earnings (' + n + ')')) + '</button>' +
            '<button class="btn sm sx-rsai"><i class="fas fa-wand-magic-sparkles"></i> AI earnings season</button></div>' +
            (F.busy ? progHtml() : '') +
            (c ? '<div class="sx-rsc t' + c.tone + '"><div class="h"><span class="sx-scall t' + c.tone + '">' + esc(c.n) + '</span><b>' + esc(g.sec.n) + '</b><span class="muted"> score ' + c.score + '/100</span></div><ul>' + c.why.map(function (w) { return '<li class="g' + w.g + '">' + esc(w.t) + '</li>'; }).join('') + '</ul>' +
                (b && b.n ? '<div class="sx-rtiles"><div><small>Profit up YoY</small><b>' + Math.round(b.profitUp * 100) + '%</b><small>' + b.n + ' read</small></div><div><small>Median sales growth</small><b class="' + cls(b.salesMed) + '">' + pc(b.salesMed, 0) + '</b></div><div><small>Median profit growth</small><b class="' + cls(b.profitMed) + '">' + pc(b.profitMed, 0) + '</b></div>' +
                    (b.marginUp != null ? '<div><small>Margins wider</small><b>' + Math.round(b.marginUp * 100) + '%</b></div>' : '') + '<div><small>Sector P/E</small><b>' + (g.sctx.secPe ? g.sctx.secPe.toFixed(1) : '—') + '</b></div><div><small>Buy · sell calls</small><b>' + b.buys + ' · ' + b.sells + '</b></div></div>' :
                    '<div class="muted sx-pad"><i class="fas fa-circle-info"></i> Price-based until the earnings are read — <a href="#" class="sx-rsread2">read them now</a>.</div>') + '</div>' : '') +
            '<div class="sx-rtw">' + tableHtml(list, true) + '</div><div class="sx-rsai-box"></div>';
        each(el, '[data-sym]', function (a) { a.addEventListener('click', function (e) { e.preventDefault(); openStock(a.getAttribute('data-sym'), k); }); });
        each(el, '.sx-rt th[data-s]', function (h) { h.onclick = function () { var o = st(), s2 = h.getAttribute('data-s'); if (o.sort === s2) o.dir = -o.dir; else { o.sort = s2; o.dir = s2 === 'n' ? 1 : -1; } ctx.save(); paintSector(el, k); }; });
        var rd = function (e) { if (e) e.preventDefault(); readFunds(memberSyms(k), !!g.fundN); };
        el.querySelector('.sx-rsread').onclick = function () { rd(); };
        each(el, '.sx-rsread2', function (a) { a.onclick = rd; });
        el.querySelector('.sx-rsai').onclick = function () { sectorEarningsAi(el.querySelector('.sx-rsai-box'), g); };
        showSaved(el.querySelector('.sx-rsai-box'), 'secearn', k, 'sector-earnings-' + k);
    }

    // ─────────────── a stock page ───────────────
    function findItem(sym, k) {
        var g = k ? recosOf(k) : null, x = g ? g.items.filter(function (i) { return i.sym === sym; })[0] : null;
        if (x) return x;
        var all = allItems(true);
        return all.filter(function (i) { return i.sym === sym; })[0] || null;
    }
    function openStock(sym, k) {
        var x = findItem(sym, k);
        if (!x || !x.rec) { C.toast('No data for ' + sym + ' yet', 'err'); return; }
        var m = C.modal({ title: x.n + (x.n.toUpperCase() !== code(sym) ? ' · ' + code(sym) : '') + ' — earnings and call', wide: true, html: '<div class="sx-sp"></div>', buttons: [{ label: 'Close' }] });
        var box = m.el.querySelector('.sx-sp');
        m.el.querySelector('.is-modal').classList.add('sx-spm');
        paintStock(box, sym, x.k);
    }
    function paintStock(box, sym, k) {
        var x = findItem(sym, k);
        if (!x) return;
        var r = x.rec, f = x.fm, t = x.tm, fu = x.fund, raw = fu && fu.f;
        var srcTxt = fu && fu.f ? (fu.src === 'screener' ? 'Screener.in' + (raw.consolidated ? ' · consolidated' : ' · standalone') : 'Yahoo Finance') + ' · read ' + ago(fu.at) : 'earnings not read yet';
        box.innerHTML = '<div class="sx-sph">' + ring(r.score, 64) + '<div><div class="sd-n">' + esc(x.n) + ' ' + callChip(r.call) + ' <small class="sx-conf ' + r.conf.k + '">' + r.conf.k + ' confidence · ' + r.conf.pct + '% of the data</small></div>' +
            '<div class="sd-s">' + esc(code(sym)) + ' · ' + esc(x.sec.n) + (t ? ' · <b>' + X.num(t.price) + '</b> <span class="' + cls(t.r1m) + '">' + pc(t.r1m) + '</span> 1M' : '') + ' · ' + esc(srcTxt) + '</div>' +
            '<div class="sx-sps">' + esc(r.summary) + '</div></div><span class="sp"></span><div class="sx-spa">' +
            '<button class="btn sm sx-spref"><i class="fas fa-rotate"></i> ' + (raw ? 'Read again' : 'Read earnings') + '</button><button class="btn btn-primary sm sx-spai"><i class="fas fa-wand-magic-sparkles"></i> AI earnings brief</button>' +
            (raw && raw.url ? '<a class="btn sm" href="#" data-href="' + esc(raw.url) + '"><i class="fas fa-up-right-from-square"></i> Source</a>' : '') + '<a class="btn sm sx-spnews" href="#"><i class="fas fa-newspaper"></i> News</a></div></div>' +
            (fu && fu.err && !raw ? '<div class="sx-ssprog err"><i class="fas fa-triangle-exclamation"></i> ' + esc(fu.err) + '</div>' : '') +
            (r.flags.length ? '<div class="sx-spf">' + r.flags.map(function (fl) { return '<span class="sx-flag ' + fl.k + '">' + esc(fl.t) + '</span>'; }).join('') + '</div>' : '') +
            '<div class="sx-sp2"><div>' +
            '<div class="sx-sub"><b>Why this call</b><span class="muted"> · six parts, weights in brackets</span></div><div class="sx-parts">' + Object.keys(r.parts).map(function (k2) {
                var p = r.parts[k2];
                return '<div class="sx-part' + (p.s == null ? ' na' : '') + '"><div class="h"><b>' + esc(p.n) + '</b><small class="muted">(' + p.w + ')</small><span class="sp"></span>' + (p.s == null ? '<small class="muted">no data</small>' : '<b class="' + (p.s >= 60 ? 'up' : p.s < 40 ? 'down' : 'flat') + '">' + p.s + '</b>') + '</div>' +
                    (p.s == null ? '' : '<div class="bar"><i style="width:' + p.s + '%;background:' + (p.s >= 60 ? UP : p.s < 40 ? DN : '#94a3b8') + '"></i></div>') +
                    '<ul>' + p.why.map(function (w) { return '<li class="g' + w.g + '">' + esc(w.t) + '</li>'; }).join('') + '</ul></div>';
            }).join('') + '</div>' +
            (r.plan ? '<div class="sx-plan"><b><i class="fas fa-route"></i> Plan</b><div>' + esc(r.plan.text) + '</div></div>' : '') +
            (r.change.length ? '<div class="sx-plan alt"><b><i class="fas fa-shuffle"></i> What would change the call</b><ul>' + r.change.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>' : '') +
            '</div><div>' +
            '<div class="sx-sub"><b>Price</b><span class="muted"> · one year' + (r.plan && r.plan.stop ? ', with the stop and target' : '') + '</span></div><div class="sx-chart sx-spc"></div>' +
            (raw && raw.q ? '<div class="sx-sub"><b>Quarterly results</b><span class="muted"> · ₹ crore</span></div><div class="sx-spq"></div>' + qTable(raw, f) : '') +
            (raw && raw.shp && raw.shp.promoters ? '<div class="sx-sub"><b>Who owns it</b><span class="muted"> · % of shares each quarter</span></div><div class="sx-chart sx-sph2"></div>' : '') +
            (raw ? ratiosHtml(raw, f, x) : '') +
            (raw && (raw.pros.length || raw.cons.length) ? '<div class="sx-pc"><div><h4><i class="fas fa-circle-plus"></i> Pros</h4><ul>' + raw.pros.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div><div><h4><i class="fas fa-circle-minus"></i> Cons</h4><ul>' + raw.cons.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div></div>' : '') +
            '</div></div><div class="sx-spai-box"></div>' +
            '<div class="sx-mvnote muted"><i class="fas fa-circle-info"></i> ' + (raw && raw.src === 'screener' ? 'Results and ratios from the company\'s Screener.in page; ' : raw ? 'Quarterly figures from Yahoo Finance; ' : '') + 'prices from Yahoo Finance. A rule-based call — information, not investment advice. Check the results and the company\'s filings before you act.</div>';
        C.wireLinks(box);
        drawPrice(box.querySelector('.sx-spc'), x);
        if (raw && raw.q) drawQuarters(box.querySelector('.sx-spq'), raw);
        if (raw && raw.shp && raw.shp.promoters) drawShp(box.querySelector('.sx-sph2'), raw.shp);
        box.querySelector('.sx-spref').onclick = function () {
            var b = this; b.disabled = true; b.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Reading…';
            fetchFund(sym).then(function () { persist(); repaintAll(); paintStock(box, sym, k); }, function (e) { C.toast(e.message, 'err'); paintStock(box, sym, k); });
        };
        box.querySelector('.sx-spai').onclick = function () { stockEarningsAi(box.querySelector('.sx-spai-box'), x); };
        box.querySelector('.sx-spnews').onclick = function (e) { e.preventDefault(); if (window.IS && IS.searchFor) IS.searchFor(x.n + ' results'); else C.open('https://news.google.com/search?q=' + encodeURIComponent(x.n + ' share results')); };
        showSaved(box.querySelector('.sx-spai-box'), 'earn', sym, 'earnings-' + code(sym).toLowerCase());
    }
    function qTable(raw, f) {
        var q = raw.q, n = (q.labels || []).length, from = Math.max(0, n - 8);
        var row = function (name, a, fmt) { return a ? '<tr><td class="l">' + name + '</td>' + q.labels.slice(from).map(function (l, i) { var v = a[from + i]; return '<td>' + (v == null ? '—' : fmt(v)) + '</td>'; }).join('') + '</tr>' : ''; };
        var yoy = function (a) { return a ? q.labels.slice(from).map(function (l, i) { var g = R.growth(a, from + i, 4); return g == null ? null : g; }) : null; };
        var cr = function (v) { return X.num(v).replace(/\.\d+$/, ''); };
        var gy = function (a) {
            var y = yoy(a);
            return y ? '<tr class="yoy"><td class="l">YoY</td>' + y.map(function (v, i) {
                var j = from + i, now = a[j], was = a[j - 4], sw = now != null && was != null && (now < 0) !== (was < 0) && now !== 0 && was !== 0;
                return '<td class="' + cls(v) + '">' + (v == null ? '' : sw ? (now < 0 ? '→ loss' : '→ profit') : pc(v, 0)) + '</td>';
            }).join('') + '</tr>' : '';
        };
        return '<div class="sx-rtw"><table class="sx-t sx-qt"><thead><tr><th class="l"></th>' + q.labels.slice(from).map(function (l) { return '<th>' + esc(l) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            row(q.bank ? 'Revenue' : 'Sales', q.sales, cr) + gy(q.sales) + row('Net profit', q.profit, cr) + gy(q.profit) + row(q.bank ? 'Financing margin %' : 'OPM %', q.opm, function (v) { return v.toFixed(0) + '%'; }) + row('EPS ₹', q.eps, function (v) { return v.toFixed(2); }) +
            (q.gnpa ? row('Gross NPA %', q.gnpa, function (v) { return v.toFixed(2); }) : '') + '</tbody></table></div>';
    }
    function ratiosHtml(raw, f, x) {
        var R0 = raw.ratios || {}, secPe = ctxPe(x), items = [];
        var add = function (l, v, s) { if (v != null && v !== '') items.push('<div><small>' + l + '</small><b>' + v + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>'); };
        add('Market cap', R0.mcap != null ? '₹' + X.num(R0.mcap).replace(/\.\d+$/, '') + ' Cr' : null);
        add('P/E', R0.pe != null ? R0.pe.toFixed(1) : null, secPe ? 'sector ' + secPe.toFixed(1) : '');
        add('ROE', R0.roe != null ? R0.roe.toFixed(1) + '%' : null); add('ROCE', R0.roce != null ? R0.roce.toFixed(1) + '%' : null);
        add('Debt / equity', f && f.de != null && !f.fin ? f.de.toFixed(2) : null); add('Dividend yield', R0.dy != null ? R0.dy.toFixed(2) + '%' : null);
        add('Book value', R0.bv != null ? '₹' + X.num(R0.bv) : null); add('52-week range', R0.high != null ? X.num(R0.low) + ' – ' + X.num(R0.high) : null);
        var G = raw.growth || {};
        add('Sales growth 3Y / 5Y', G.sales ? pc(G.sales['3'], 0) + ' / ' + pc(G.sales['5'], 0) : null); add('Profit growth 3Y / 5Y', G.profit ? pc(G.profit['3'], 0) + ' / ' + pc(G.profit['5'], 0) : null);
        add('Promoters', f && f.prom != null ? f.prom.toFixed(1) + '%' : null, f && f.promChg != null ? (f.promChg >= 0 ? '+' : '') + f.promChg.toFixed(1) + ' pts in a year' : '');
        add('FII + DII', f && f.fii != null ? ((f.fii || 0) + (f.dii || 0)).toFixed(1) + '%' : null, f && f.instChg != null ? (f.instChg >= 0 ? '+' : '') + f.instChg.toFixed(1) + ' pts in 2 quarters' : '');
        return items.length ? '<div class="sx-sub"><b>Ratios</b></div><div class="sx-rtiles r">' + items.join('') + '</div>' : '';
    }
    function drawPrice(box, x) {
        if (!box || !x.tm) return;
        var g = recosOf(x.k), M = (g.r.A.M || []).filter(function (m) { return m.s === x.sym; })[0];
        if (!M) return;
        var c = M.c, n = c.length, i0 = Math.max(0, n - 250), pts = [], lo = Infinity, hi = -Infinity, plan = x.rec.plan || {};
        for (var i = i0; i < n; i++) if (c[i] != null) { lo = Math.min(lo, c[i]); hi = Math.max(hi, c[i]); }
        [plan.stop, plan.target].forEach(function (v) { if (v) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
        var W = Math.max(380, box.clientWidth || 520), Ht = 190, pl = 6, pr = 104, pt = 10, pb = 18, sp = hi - lo || 1;
        lo -= sp * 0.05; hi += sp * 0.05;
        var xf = function (k) { return pl + (k - i0) / Math.max(1, n - 1 - i0) * (W - pl - pr); }, yf = function (v) { return pt + (hi - v) / (hi - lo) * (Ht - pt - pb); };
        for (var k = i0; k < n; k++) if (c[k] != null) pts.push(xf(k).toFixed(1) + ',' + yf(c[k]).toFixed(1));
        var s200 = [], g2 = '';
        for (var j = i0; j < n; j++) if (M.s200[j] != null) s200.push(xf(j).toFixed(1) + ',' + yf(M.s200[j]).toFixed(1));
        if (s200.length > 1) g2 += '<polyline points="' + s200.join(' ') + '" fill="none" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 3"/>';
        g2 += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#0f172a" stroke-width="1.6"/>';
        var line = function (v, col, lbl) { if (!v) return ''; var y = yf(v).toFixed(1); return '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="' + col + '" stroke-dasharray="5 4"/><text x="' + (W - pr + 5) + '" y="' + (+y + 3.5) + '" class="sx-pl b" fill="' + col + '">' + lbl + ' ' + X.num(v) + '</text>'; };
        g2 += line(plan.target, '#15803d', 'target') + line(plan.stop, '#b91c1c', 'stop') + (plan.entry && plan.entry !== plan.price ? line(plan.entry, '#2563eb', 'entry') : '');
        g2 += '<circle cx="' + xf(n - 1).toFixed(1) + '" cy="' + yf(c[n - 1]).toFixed(1) + '" r="3.5" fill="#0f172a"/>';
        box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + Ht + '" width="100%" role="img" aria-label="Price over a year">' + g2 + '</svg><div class="sx-lg"><i class="ln" style="background:#0f172a"></i> price <i class="ln" style="background:#94a3b8"></i> 200-day average</div>';
    }
    function drawQuarters(box, raw) {
        if (!box) return;
        var q = raw.q, n = q.labels.length, from = Math.max(0, n - 12), W = Math.max(380, box.clientWidth || 520), Ht = 150, pl = 6, pr = 6, pt = 14, pb = 20, g = '';
        var mini = function (a, x0, w, title, col) {
            if (!a) return '';
            var v = a.slice(from), mx = Math.max.apply(null, v.map(function (z) { return Math.abs(z || 0); })) || 1, mn = Math.min(0, Math.min.apply(null, v.map(function (z) { return z || 0; })));
            var bw = w / v.length, y = function (z) { return pt + (Math.max(mx, 0) - z) / (Math.max(mx, 0) - mn) * (Ht - pt - pb); }, out = '<text class="ax" x="' + x0 + '" y="9">' + title + '</text>';
            v.forEach(function (z, i) {
                if (z == null) return;
                var yv = y(z), y0 = y(0), gy = R.growth(a, from + i, 4);
                out += '<rect x="' + (x0 + i * bw + bw * 0.15).toFixed(1) + '" y="' + Math.min(yv, y0).toFixed(1) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + Math.max(1, Math.abs(y0 - yv)).toFixed(1) + '" rx="2" fill="' + (z < 0 ? DN : col) + '" fill-opacity="' + (i === v.length - 1 ? 1 : 0.55) + '"><title>' + esc(q.labels[from + i] + ': ₹' + X.num(z) + ' Cr' + (gy != null ? ' · ' + pc(gy, 0) + ' YoY' : '')) + '</title></rect>';
            });
            out += '<text class="ax" x="' + x0 + '" y="' + (Ht - 5) + '">' + esc(q.labels[from]) + '</text><text class="ax" x="' + (x0 + w) + '" y="' + (Ht - 5) + '" text-anchor="end">' + esc(q.labels[n - 1]) + '</text>';
            return out;
        };
        var half = (W - pl - pr - 20) / 2;
        g += mini(q.sales, pl, half, q.bank ? 'Revenue' : 'Sales', '#2563eb') + mini(q.profit, pl + half + 20, half, 'Net profit', '#0f766e');
        box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + Ht + '" width="100%" role="img" aria-label="Sales and profit by quarter">' + g + '</svg>';
    }
    function drawShp(box, sh) {
        if (!box) return;
        var keys = [['promoters', 'Promoters', '#1e3a8a'], ['fii', 'FIIs', '#0f766e'], ['dii', 'DIIs', '#b45309'], ['public', 'Public', '#94a3b8']].filter(function (k) { return sh[k[0]]; });
        var n = sh.labels.length, vals = [];
        keys.forEach(function (k) { sh[k[0]].forEach(function (v) { if (v != null) vals.push(v); }); });
        if (!vals.length || n < 2) { box.innerHTML = ''; return; }
        var W = Math.max(380, box.clientWidth || 520), Ht = 150, pl = 30, pr = 92, pt = 8, pb = 18, lo = Math.max(0, Math.min.apply(null, vals) - 3), hi = Math.min(100, Math.max.apply(null, vals) + 3);
        var xf = function (i) { return pl + i / (n - 1) * (W - pl - pr); }, yf = function (v) { return pt + (hi - v) / (hi - lo) * (Ht - pt - pb); }, g = '', ends = [];
        keys.forEach(function (k) {
            var a = sh[k[0]], p = [];
            a.forEach(function (v, i) { if (v != null) p.push(xf(i).toFixed(1) + ',' + yf(v).toFixed(1)); });
            g += '<polyline points="' + p.join(' ') + '" fill="none" stroke="' + k[2] + '" stroke-width="2"/>';
            var lv = a[n - 1]; if (lv != null) ends.push({ y: yf(lv), t: k[1] + ' ' + lv.toFixed(1) + '%', c: k[2] });
        });
        ends.sort(function (a, b) { return a.y - b.y; });
        for (var i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;
        ends.forEach(function (e) { g += '<text x="' + (W - pr + 6) + '" y="' + (e.y + 3.5).toFixed(1) + '" class="sx-pl b" fill="' + e.c + '">' + esc(e.t) + '</text>'; });
        g += '<text class="ax" x="' + pl + '" y="' + (Ht - 4) + '">' + esc(sh.labels[0]) + '</text><text class="ax" x="' + (W - pr) + '" y="' + (Ht - 4) + '" text-anchor="end">' + esc(sh.labels[n - 1]) + '</text>';
        box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + Ht + '" width="100%" role="img" aria-label="Shareholding by quarter">' + g + '</svg>';
    }

    // ─────────────── AI ───────────────
    function showSaved(box, kind, sec, mdName) {
        if (!box || !ISXM.AI) return;
        var key = kind + '|' + sec;
        if (EARN[key]) { var c0 = ctx.aiCard(EARN[key].title, EARN[key].d, mdName, EARN[key].at); box.innerHTML = c0.html; c0.wire(box); return; }
        ISXM.AI.list({ kind: kind, sec: sec }).then(function (rows) {
            if (!rows[0] || box.innerHTML) return;
            EARN[key] = rows[0];
            var c = ctx.aiCard(rows[0].title, rows[0].d, mdName, rows[0].at); box.innerHTML = c.html; c.wire(box);
        }, function () { /* none */ });
    }
    function quarterText(raw) {
        if (!raw || !raw.q) return 'not read';
        var q = raw.q, from = Math.max(0, q.labels.length - 6);
        return q.labels.slice(from).map(function (l, i) { var j = from + i; return l + ': sales ' + (q.sales && q.sales[j] != null ? q.sales[j] : '—') + ' Cr, net profit ' + (q.profit && q.profit[j] != null ? q.profit[j] : '—') + ' Cr' + (q.opm && q.opm[j] != null ? ', margin ' + q.opm[j] + '%' : ''); }).join('\n');
    }
    function stockEarningsAi(box, x) {
        box.innerHTML = ctx.running('Claude is reading ' + x.n + '\'s latest results…');
        var tm = ctx.ticking(box), raw = x.fund && x.fund.f;
        C.aiStatus().then(function (s) {
            if (!s.ok) throw new Error(s.why);
            return C.ask({
                web: true, maxUses: 6, purpose: 'stock_earnings', country: 'IN',
                context: [{ n: 'S1', title: x.n + ' — the call and its numbers today', url: raw && raw.url || 'https://finance.yahoo.com', text: R.recoLine(x.n, x.sym, x.tm, x.fm, x.rec) + '\nWhy: ' + Object.keys(x.rec.parts).map(function (k) { var p = x.rec.parts[k]; return p.n + ' ' + (p.s == null ? 'no data' : p.s) + ': ' + p.why.map(function (w) { return w.t; }).join('; '); }).join(' | ') },
                    { n: 'S2', title: x.n + ' — quarterly results (₹ crore)', url: raw && raw.url || 'https://finance.yahoo.com', text: quarterText(raw) + (raw && raw.pros && raw.pros.length ? '\nPros: ' + raw.pros.join('; ') : '') + (raw && raw.cons && raw.cons.length ? '\nCons: ' + raw.cons.join('; ') : '') }],
                query: 'Earnings brief on ' + x.n + ' (NSE: ' + code(x.sym) + ', ' + x.sec.n + ' sector), ' + new Date().toDateString() + ':\n' +
                    '1. **Latest results** — the quarter, revenue / profit / margin against a year ago and the quarter before (use [S2]; check them against the news), beat or miss against expectations.\n' +
                    '2. **What management said** — guidance, demand, costs, orders, one-offs.\n3. **Next results date** and what to watch.\n4. **Does it support the call in [S1]?** — agree or disagree, and why.\n5. **Risks**.\n' +
                    'Under 300 words, a small table for the numbers. Cite the news. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            var row = { k: 'earn|' + x.sym + '|' + Date.now(), kind: 'earn', sec: x.sym, title: x.n + ' — earnings brief', d: d, at: Date.now() };
            ISXM.AI.save(row); EARN['earn|' + x.sym] = row;
            var c = ctx.aiCard(row.title, d, 'earnings-' + code(x.sym).toLowerCase(), row.at); box.innerHTML = c.html; c.wire(box, function () { delete EARN['earn|' + x.sym]; });
        }).catch(function (e) { clearInterval(tm); box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
    }
    function sectorEarningsAi(box, g) {
        box.innerHTML = ctx.running('Claude is reading the ' + g.sec.n + ' results season…');
        var tm = ctx.ticking(box), c = g.call;
        C.aiStatus().then(function (s) {
            if (!s.ok) throw new Error(s.why);
            return C.ask({
                web: true, maxUses: 8, purpose: 'sector_earnings', country: 'IN', maxTokens: 6000,
                context: [{ n: 'S1', title: g.sec.n + ' — its stocks: calls, results, valuation', url: 'https://www.screener.in', text: g.items.map(function (x) { return R.recoLine(x.n, x.sym, x.tm, x.fm, x.rec); }).join('\n') },
                    { n: 'S2', title: g.sec.n + ' — the sector call and earnings breadth', url: 'https://finance.yahoo.com', text: c ? c.n + ' (score ' + c.score + '): ' + c.why.map(function (w) { return w.t; }).join('; ') : 'not available' }],
                query: 'Results season for the ' + g.sec.n + ' sector of the Indian market (' + new Date().toDateString() + '):\n' +
                    '1. **Who has reported** the latest quarter and how — a table: company, revenue and profit growth, margin, beat / miss (from [S1] and the news).\n' +
                    '2. **The trend across the sector** — demand, pricing, costs, margins, guidance.\n3. **Who reports next** and the dates.\n' +
                    '4. **Best and worst placed** companies and whether you agree with the calls in [S1].\n5. **The sector call** [S2] — does the results season support it?\n' +
                    'Cite the news. This is information, not investment advice.'
            });
        }).then(function (d) {
            clearInterval(tm);
            var row = { k: 'secearn|' + g.k + '|' + Date.now(), kind: 'secearn', sec: g.k, title: g.sec.n + ' — results season', d: d, at: Date.now() };
            ISXM.AI.save(row); EARN['secearn|' + g.k] = row;
            var cc = ctx.aiCard(row.title, d, 'sector-earnings-' + g.k, row.at); box.innerHTML = cc.html; cc.wire(box, function () { delete EARN['secearn|' + g.k]; });
        }).catch(function (e) { clearInterval(tm); box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
    }
    /** For the AI outlook / sector brief: the strongest and weakest calls, or every stock of one sector. */
    function callsText(k, top) {
        if (k) { var g = recosOf(k); return g ? g.items.map(function (x) { return R.recoLine(x.n, x.sym, x.tm, x.fm, x.rec); }).join('\n') : ''; }
        var all = allItems(true).sort(function (a, b) { return b.rec.score - a.rec.score; }), n = top || 8;
        if (!all.length) return '';
        return 'Strongest:\n' + all.slice(0, n).map(function (x) { return R.recoLine(x.n, x.sym, x.tm, x.fm, x.rec); }).join('\n') + '\nWeakest:\n' + all.slice(-Math.ceil(n / 2)).map(function (x) { return R.recoLine(x.n, x.sym, x.tm, x.fm, x.rec); }).join('\n');
    }

    function repaintAll() {
        paintIdeas();
        var d = ctx.el() && ctx.el().querySelector('.sx-detail .sx-rsec');
        if (d && ctx.S.sel) paintSector(d, ctx.S.sel);
    }
    function afterCompute() { CACHE = { key: '', bySec: {} }; scheduleSave(); }
    function init(c) { ctx = c; st(); return Promise.all([loadFund(), loadSnaps()]).then(function () { CACHE = { key: '', bySec: {} }; }); }

    return {
        init: init, cardHtml: cardHtml, wireCard: wireCard, paintIdeas: paintIdeas, detailHtml: detailHtml, wireDetail: wireDetail, afterCompute: afterCompute,
        openStock: openStock, readFunds: readFunds, callsText: callsText, recosOf: recosOf,
        state: function () { return { F: { busy: !!F.busy, done: F.done, total: F.total, fails: F.fails, err: F.err, ver: F.ver }, fund: Object.keys(FUND).length, withF: Object.keys(FUND).filter(function (k) { return FUND[k].f; }).length, snaps: SNAPS.length, rc: ctx ? st() : null }; }
    };
})();
