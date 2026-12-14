/*
 * Internet Search — live prices for the Buy & sell planner (window.ISLV). Loaded after is-broker.js, before is-plan.js.
 *   · a Refresh button and an Auto-refresh choice (off · every second · 5 s · 15 s · 30 s · 1 min · 5 min · 15 min) on My plans,
 *     an opened plan and Trading accounts — one engine, one setting for the three;
 *   · where the prices come from: a connected trading account (the host's brokerQuotes — Zerodha with the Kite Connect plan, Upstox,
 *     FYERS, Angel One, Dhan with the Data API), every second through the broker's market-data stream (brokerLiveStart / Ticks:
 *     Kite, Upstox, Angel One, Dhan), or Yahoo (no account; every 5 s at most, may lag the exchange);
 *   · runs only while a page that needs prices is on screen, the window is visible and the market is open (Mon–Fri 9:15–15:30 IST;
 *     NSE holidays are not known: prices simply do not change then) — unless "keep refreshing when the market is closed";
 *   · the numbers change in place (morph by data-lv keys) with a green / red flash — no repaint, the scroll, the search box and the
 *     row order stay as they are.
 * The pure parts (market hours, schedule, quote merge, Yahoo answers, Nifty scaling, the day's change, the source) are node-tested
 * (internetsearch/tests/is-live.test.js). Read-only: nothing here places an order. Information, not investment advice.
 */
(function (root, factory) {
    var api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api; else root.ISLV = api;
})(typeof window !== 'undefined' ? window : this, function (W) {
    'use strict';

    // ─────────────── pure ───────────────
    var IST_MIN = 330, OPEN = 9 * 60 + 15, CLOSE = 15 * 60 + 30, PRE = 9 * 60;
    var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var EVERY = [
        { k: 'off', n: 'Off', s: 0 }, { k: '1', n: 'Every second · live', s: 1 }, { k: '5', n: 'Every 5 seconds', s: 5 }, { k: '15', n: 'Every 15 seconds', s: 15 },
        { k: '30', n: 'Every 30 seconds', s: 30 }, { k: '60', n: 'Every minute', s: 60 }, { k: '300', n: 'Every 5 minutes', s: 300 }, { k: '900', n: 'Every 15 minutes', s: 900 }
    ];
    var YAHOO_MIN_S = 5, FRESH_MS = 20 * 3600 * 1000, STREAM_WAIT_MS = 15000;
    var PREFER = ['upstox', 'fyers', 'angel', 'dhan', 'zerodha'];
    var NIFTY = '^NSEI';

    function ist(ms) {
        var d = new Date(ms + IST_MIN * 60000);
        return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
    }
    /** ms of a minute of an IST day (y, mo, d as in ist()). */
    function istAt(y, mo, d, min) { return Date.UTC(y, mo, d, 0, 0, 0) - IST_MIN * 60000 + min * 60000; }
    function hhmm(min) { return Math.floor(min / 60) + ':' + ('0' + (min % 60)).slice(-2); }
    /**
     * The NSE cash market at a moment: open (Mon–Fri 9:15–15:30 IST), pre-open (9:00–9:15) or closed — with the next open and today's
     * close as ms and a label in words. Holidays are not known.
     */
    function market(ms) {
        var p = ist(ms), wk = p.wd > 0 && p.wd < 6;
        var state = !wk ? 'weekend' : p.min < PRE ? 'before' : p.min < OPEN ? 'pre' : p.min < CLOSE ? 'open' : 'after';
        var nextOpen;
        if (wk && (state === 'before' || state === 'pre')) nextOpen = istAt(p.y, p.mo, p.d, OPEN);
        else {
            var k = 1;
            for (; k < 8; k++) { var q = ist(istAt(p.y, p.mo, p.d, 12 * 60) + k * 86400000); if (q.wd > 0 && q.wd < 6) { nextOpen = istAt(q.y, q.mo, q.d, OPEN); break; } }
        }
        var close = istAt(p.y, p.mo, p.d, CLOSE), no = ist(nextOpen), sameDay = no.d === p.d && no.mo === p.mo;
        var tomorrow = ist(istAt(p.y, p.mo, p.d, 12 * 60) + 86400000), isTomorrow = no.d === tomorrow.d && no.mo === tomorrow.mo;
        var when = (sameDay ? 'today' : isTomorrow ? 'tomorrow' : DAYS[no.wd]) + ' ' + hhmm(OPEN);
        var label = state === 'open' ? 'Market open · closes ' + hhmm(CLOSE) : state === 'pre' ? 'Pre-open · trading starts ' + hhmm(OPEN) : 'Market closed · opens ' + when;
        return { open: state === 'open', state: state, nextOpen: nextOpen, close: close, label: label, when: when };
    }
    function everyOf(k) { return EVERY.filter(function (e) { return e.k === String(k); })[0] || EVERY[0]; }
    /** The wait before the next round: the chosen period (Yahoo: 5 s at least), longer after failures (doubling, ≤ 2 min). */
    function period(every, src, fails) {
        var e = everyOf(every); if (!e.s) return null;
        var s = src === 'yahoo' ? Math.max(YAHOO_MIN_S, e.s) : e.s;
        if (fails > 0) s = Math.min(120, s * Math.pow(2, Math.min(fails, 6)));
        return s * 1000;
    }
    /** What the engine does now: run, wait for the market, pause (window hidden / nothing on screen) or nothing (off). */
    function plan(o) {
        var e = everyOf(o.every);
        if (o.manual) return { act: 'run' };
        if (!e.s) return { act: 'off' };
        if (!o.syms) return { act: 'idle', wait: 3000 };
        if (o.hidden) return { act: 'paused' };
        var m = market(o.now);
        if (!m.open && !o.keepClosed) return { act: 'closed', wait: Math.max(30000, Math.min(15 * 60000, m.nextOpen - o.now)), market: m };
        return { act: 'run' };
    }
    /** New quotes into the price book: → [{sym, from, to}] that changed. A quote without a previous close keeps the one known. */
    function merge(PX, quotes, src, now) {
        var ch = [];
        Object.keys(quotes || {}).forEach(function (sym) {
            var q = quotes[sym]; if (!q || !(q.ltp > 0)) return;
            var o = PX[sym], prev = q.prev > 0 ? q.prev : o && o.prev;
            if (!o || o.ltp !== q.ltp) ch.push({ sym: sym, from: o ? o.ltp : null, to: q.ltp });
            PX[sym] = { ltp: q.ltp, prev: prev || null, t: q.t || now, src: src, at: now };
        });
        return ch;
    }
    function fresh(q, now) { return !!q && q.ltp > 0 && now - (q.at || q.t || 0) < FRESH_MS; }
    /** Yahoo's v7 spark answer → {sym: {ltp, prev, t}}. */
    function parseSpark(j) {
        var o = {}, r = j && j.spark && j.spark.result || [];
        r.forEach(function (x) {
            var m = x && x.response && x.response[0] && x.response[0].meta; if (!m) return;
            var ltp = m.regularMarketPrice, prev = m.previousClose != null ? m.previousClose : m.chartPreviousClose;
            if (ltp > 0) o[x.symbol || m.symbol] = { ltp: ltp, prev: prev > 0 ? prev : null, t: m.regularMarketTime ? m.regularMarketTime * 1000 : 0 };
        });
        return o;
    }
    /** The same money in Nifty, from its last close to now: value × live ÷ close. */
    function niftyNow(value, benchClose, live) { return value != null && benchClose > 0 && live > 0 ? value * live / benchClose : value; }
    /** Today's change of a set of positions [{sym, qty}] → {amt, base, pct, n} from the live prices that carry a previous close. */
    function dayChange(pos, PX, now) {
        var amt = 0, base = 0, n = 0;
        (pos || []).forEach(function (p) {
            var q = PX[p.sym]; if (!p.qty || !fresh(q, now) || !(q.prev > 0)) return;
            amt += p.qty * (q.ltp - q.prev); base += p.qty * q.prev; n++;
        });
        return n ? { amt: amt, base: base, pct: base ? amt / base : 0, n: n } : null;
    }
    /**
     * The account the prices come from: the one chosen, else (automatic) the first connected account whose API gives prices —
     * Upstox, FYERS, Angel One, Dhan, then Zerodha (its free plan has none) — leaving out the ones that said no this session.
     */
    function pickSource(src, accts, bad) {
        if (src === 'yahoo') return null;
        var ok = (accts || []).filter(function (a) { return a.connected && a.live && a.live.rest && !(bad && bad[a.id]); });
        if (src && src !== 'auto') return ok.filter(function (a) { return a.id === src; })[0] || null;
        ok.sort(function (a, b) { return PREFER.indexOf(a.broker) - PREFER.indexOf(b.broker); });
        return ok[0] || null;
    }
    function batches(list, n) { var out = []; for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }

    var pure = { EVERY: EVERY, market: market, everyOf: everyOf, period: period, plan: plan, merge: merge, fresh: fresh, parseSpark: parseSpark, niftyNow: niftyNow,
        dayChange: dayChange, pickSource: pickSource, batches: batches, NIFTY: NIFTY, YAHOO_MIN_S: YAHOO_MIN_S };
    if (!W || !W.document) return pure;

    // ─────────────── the engine (page) ───────────────
    var C = W.ISC, E = W.ISE, esc = E ? E.esc : function (s) { return String(s); };
    var KEY = 'is.live.v1';
    var SET = (function () { var d = { every: 'off', src: 'auto', stream: true, closed: false, flash: true }; try { Object.assign(d, JSON.parse(localStorage.getItem(KEY) || '{}') || {}); } catch (e) { /* defaults */ } return d; })();
    var PX = {}, watchers = {}, listeners = [];
    var ST = { state: 'off', srcName: '', srcKind: '', acct: null, lastAt: 0, err: '', note: '', busy: null, timer: null, nextAt: 0, fails: 0, bad: {}, streamFail: {},
        stream: null, yMissAt: 0, caps: null, mode: '', rounds: 0, market: null };
    function save() { try { localStorage.setItem(KEY, JSON.stringify(SET)); } catch (e) { /* full */ } }
    function now() { return Date.now(); }
    function wanted() {
        var s = {};
        Object.keys(watchers).forEach(function (k) { var list = []; try { list = watchers[k]() || []; } catch (e) { /* a page failed */ } list.forEach(function (x) { if (x) s[x] = 1; }); });
        var keys = Object.keys(s);
        if (keys.length && !s[NIFTY]) keys.push(NIFTY);
        return keys.sort();
    }
    function accounts() {
        if (!W.ISBK || !W.ISBE) return [];
        return ISBK.list().filter(function (a) { return a.how !== 'file'; }).map(function (a) {
            var d = ISBE.broker(a.broker) || {}, st = ISBK.state(a);
            return { id: a.id, broker: a.broker, label: a.label, live: d.live || null, connected: st.k !== 'off', def: d };
        });
    }
    function caps() { if (!ST.caps) ST.caps = C.caps().then(function (c) { return c || {}; }); return ST.caps; }

    function ltp(sym) { var q = PX[sym]; return fresh(q, now()) ? q.ltp : null; }
    function quote(sym) { var q = PX[sym]; return fresh(q, now()) ? q : null; }
    function has() { return Object.keys(PX).some(function (k) { return k !== NIFTY && fresh(PX[k], now()); }); }

    function schedule(ms) { clearTimeout(ST.timer); ST.timer = null; ST.nextAt = 0; if (ms == null) return; ST.nextAt = now() + ms; ST.timer = setTimeout(function () { tick(false); }, ms); }
    function fire(ch) { listeners.forEach(function (fn) { try { fn({ changed: ch, at: ST.lastAt }); } catch (e) { if (W.console) console.warn('[ISLV] listener', e); } }); }

    /** One round now (manual = the Refresh button: also when off or the market is closed). */
    function tick(manual) {
        if (ST.busy) return ST.busy;
        var syms = wanted(), p = plan({ every: SET.every, manual: manual, syms: syms.length, hidden: W.document.hidden, now: now(), keepClosed: SET.closed });
        ST.market = market(now());
        if (p.act !== 'run') {
            ST.state = p.act;
            if (p.act !== 'idle') stopStream();
            paint();
            schedule(p.wait != null ? p.wait : null);
            return Promise.resolve();
        }
        if (!syms.length) { paint(); return Promise.resolve(); }
        ST.state = 'running'; paint();
        ST.busy = round(syms, manual).then(function (ch) {
            ST.lastAt = now(); ST.fails = 0; ST.rounds++;
            if (ch && ch.length || manual) fire(ch || []);
        }, function (e) {
            ST.fails++; ST.err = e && e.message || String(e);
        }).then(function () {
            ST.busy = null;
            if (ST.state === 'running') ST.state = 'on';
            paint();
            var ms = period(SET.every, ST.srcKind === 'yahoo' ? 'yahoo' : 'broker', ST.fails);
            if (ms != null) schedule(ST.mode === 'stream' && ST.fails === 0 ? 1000 : ms); else schedule(null);
        });
        return ST.busy;
    }
    function round(syms, manual) {
        return caps().then(function (c) {
            var acct = c.brokerLive && C.hosted() ? pickSource(SET.src, accounts(), ST.bad) : null;
            ST.note = '';
            if (!acct) {
                ST.mode = 'rest'; stopStream();
                var why = SET.src === 'yahoo' ? '' : !C.hosted() ? 'Broker prices work inside the WMS app.' : !c.brokerLive ? 'This WMS app is older than live prices — update it to use your trading account.' : srcWhy();
                return yahoo(syms).then(function (ch) { ST.note = why; return ch; });
            }
            ST.acct = acct;
            var streamOk = SET.every === '1' && SET.stream && acct.live.stream && !ST.streamFail[acct.id] && !manual;
            if (streamOk) return stream(acct, syms);
            if (!manual || ST.mode !== 'stream') stopStream();
            ST.mode = 'rest';
            return broker(acct, syms);
        });
    }
    function srcWhy() {
        var bad = Object.keys(ST.bad);
        if (bad.length) return bad.map(function (id) { return ST.bad[id]; }).join(' · ');
        var a = accounts();
        if (!a.length) return 'No trading account connected — prices from Yahoo. Connect Upstox, FYERS, Angel One, Dhan or Zerodha (Kite Connect plan) for prices every second.';
        if (!a.some(function (x) { return x.connected; })) return 'Sign in to a trading account for broker prices — Yahoo until then.';
        return 'No connected account gives prices — Yahoo instead.';
    }
    function setSrc(kind, name) { ST.srcKind = kind; ST.srcName = name; }
    function broker(acct, syms) {
        setSrc('broker', acct.label + (acct.label === acct.def.n ? '' : ' · ' + acct.def.n));
        return C.host({ action: 'brokerQuotes', id: acct.id, syms: syms, appUser: C.user() }, 70000).then(function (d) {
            if (!d || !d.ok) return brokerFailed(acct, d || { error: 'No answer' }, syms);
            ST.err = '';
            var ch = merge(PX, d.quotes, acct.broker, now());
            if (d.note) ST.note = d.note;
            var miss = (d.missing || []).filter(function (s) { return !fresh(PX[s], now()) || now() - (PX[s].at || 0) > 60000; });
            if (miss.length && now() - ST.yMissAt > 15000) {
                ST.yMissAt = now();
                return yahoo(miss, true).then(function (c2) { return ch.concat(c2); }, function () { return ch; });
            }
            return ch;
        });
    }
    function brokerFailed(acct, d, syms) {
        if (d.rate) { ST.err = d.error; return []; }
        if (d.expired || d.noData || d.unsupported) {
            ST.bad[acct.id] = acct.label + ': ' + (d.expired ? 'the session has ended — sign in again' : d.error);
            if (C.toast) C.toast(ST.bad[acct.id] + (pickSource(SET.src, accounts(), ST.bad) ? '' : ' — prices from Yahoo for now'), 'err');
            if (d.expired && W.ISBK && ISBK.load) ISBK.load(true);
            return round(syms, false);
        }
        throw new Error(acct.label + ': ' + (d.error || 'no answer'));
    }
    function stream(acct, syms) {
        setSrc('stream', acct.label + (acct.label === acct.def.n ? '' : ' · ' + acct.def.n));
        ST.mode = 'stream';
        var sig = acct.id + '|' + syms.join(',');
        var start = ST.stream && ST.stream.sig === sig ? Promise.resolve(ST.stream) :
            C.host({ action: 'brokerLiveStart', id: acct.id, syms: syms, appUser: C.user() }, 120000).then(function (d) {
                if (!d || !d.ok) {
                    if (d && (d.expired || d.noData)) return { fail: d };
                    ST.streamFail[acct.id] = (d && d.error) || 'The stream could not start.';
                    return null;
                }
                ST.stream = { sig: sig, id: acct.id, since: now() };
                return ST.stream;
            });
        return start.then(function (s) {
            if (s && s.fail) { ST.mode = 'rest'; return brokerFailed(acct, s.fail, syms); }
            if (!s) { ST.mode = 'rest'; return broker(acct, syms); }
            return C.host({ action: 'brokerLiveTicks', id: acct.id }, 8000).then(function (d) {
                if (!d || !d.ok) { ST.stream = null; return []; }
                if (d.state === 'error' || d.state === 'stopped') {
                    ST.streamFail[acct.id] = d.error || 'The stream stopped.'; stopStream(); ST.mode = 'rest';
                    return broker(acct, syms);
                }
                if (!d.lastTick && now() - s.since > STREAM_WAIT_MS && market(now()).open) {
                    ST.streamFail[acct.id] = 'No price came through the stream in ' + Math.round(STREAM_WAIT_MS / 1000) + ' seconds — quote calls every second instead.';
                    stopStream(); ST.mode = 'rest';
                    return broker(acct, syms);
                }
                ST.err = d.state === 'reconnecting' ? 'Reconnecting the stream' + (d.error ? ' — ' + d.error : '') : '';
                ST.streamState = d.state;
                return merge(PX, d.ticks, acct.broker + '·stream', now());
            });
        });
    }
    function stopStream() {
        if (!ST.stream) return;
        var id = ST.stream.id; ST.stream = null;
        C.host({ action: 'brokerLiveStop', id: id, appUser: C.user() }, 8000).then(null, function () { /* gone */ });
    }
    /** Yahoo: v7 spark in batches of 20; a symbol it does not answer is read through the v8 chart (4 at a time, 40 at most). */
    function yahoo(syms, partial) {
        if (!partial) setSrc('yahoo', 'Yahoo');
        var got = {};
        return Promise.all(batches(syms, 20).map(function (b) {
            var url = 'https://query1.finance.yahoo.com/v7/finance/spark?symbols=' + b.map(encodeURIComponent).join(',') + '&range=1d&interval=1d';
            return C.getJson(url, { timeoutS: 12 }).then(function (j) { Object.assign(got, parseSpark(j)); }, function () { /* the chart below */ });
        })).then(function () {
            var miss = syms.filter(function (s) { return !got[s]; }).slice(0, 40), i = 0;
            function next() {
                if (i >= miss.length) return Promise.resolve();
                var s = miss[i++];
                return C.getJson('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=1d&interval=1d', { timeoutS: 12 }).then(function (j) {
                    var q = E.parseChart(j); if (q.price > 0) got[s] = { ltp: q.price, prev: q.prev, t: q.time };
                }, function () { /* not this one */ }).then(next);
            }
            return Promise.all([next(), next(), next(), next()]);
        }).then(function () {
            if (!Object.keys(got).length && syms.length) throw new Error('Yahoo gave no prices.');
            if (!partial) ST.err = '';
            return merge(PX, got, 'yahoo', now());
        });
    }

    // ─────────────── controls ───────────────
    function fmtTime(ms) { return ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : ''; }
    function niftyHtml() {
        var q = quote(NIFTY); if (!q) return '';
        var ch = q.prev ? q.ltp / q.prev - 1 : null;
        return '<span class="lv-nifty">Nifty <b>' + q.ltp.toLocaleString('en-IN', { maximumFractionDigits: 0 }) + '</b>' + (ch != null ? ' <span class="' + (ch >= 0 ? 'up' : 'down') + '">' + (ch >= 0 ? '▲' : '▼') + Math.abs(ch * 100).toFixed(2) + '%</span>' : '') + '</span>';
    }
    function status() {
        var e = everyOf(SET.every), m = ST.market || market(now()), t = fmtTime(ST.lastAt);
        var src = ST.srcKind === 'stream' ? ST.srcName + ' stream' : ST.srcName || '';
        if (ST.state === 'off' || !e.s) return { k: 'off', text: ST.lastAt ? 'Prices of ' + t + (src ? ' · ' + src : '') : 'Auto-refresh off · last close', tip: 'Prices refresh only when you press Refresh. Choose a time to refresh on their own.' };
        if (ST.state === 'paused') return { k: 'paused', text: 'Paused — the window is hidden', tip: 'Prices refresh again when the page is on screen.' };
        if (ST.state === 'closed') return { k: 'closed', text: m.label + (t ? ' · last ' + t : ''), tip: 'Nothing changes while the market is closed. Settings › keep refreshing when the market is closed.' };
        if (ST.state === 'idle') return { k: 'idle', text: 'Waiting for a page with prices', tip: '' };
        var live = SET.every === '1' && ST.srcKind !== 'yahoo';
        var k = ST.err ? 'warn' : live ? 'live' : 'on';
        var lag = ST.srcKind === 'yahoo' ? ' (may lag the exchange)' : '';
        return { k: k, text: (live ? 'LIVE' : 'Every ' + (e.s >= 60 ? e.s / 60 + ' min' : (ST.srcKind === 'yahoo' ? Math.max(YAHOO_MIN_S, e.s) : e.s) + ' s')) + (src ? ' · ' + src + lag : '') + (t ? ' · ' + t : ''),
            tip: [ST.err, ST.note, Object.keys(ST.streamFail).map(function (k2) { return 'Stream: ' + ST.streamFail[k2]; }).join(' · ')].filter(Boolean).join('\n') || m.label };
    }
    function controls(where) {
        return '<span class="lv-ctl" data-lvw="' + esc(where || '') + '">' +
            '<button class="btn sm lv-ref" title="Read the prices now"><i class="fas fa-rotate"></i> Refresh</button>' +
            '<label class="lv-auto" title="Refresh prices on their own"><i class="fas fa-clock-rotate-left"></i><select class="lv-every" aria-label="Auto-refresh">' +
            EVERY.map(function (e) { return '<option value="' + e.k + '"' + (SET.every === e.k ? ' selected' : '') + '>' + (e.k === 'off' ? 'Auto-refresh: off' : esc(e.n)) + '</option>'; }).join('') + '</select></label>' +
            '<span class="lv-pill"><i class="lv-dot"></i><span class="lv-txt"></span><span class="lv-nf"></span></span>' +
            '<button class="btn sm lv-set" title="Where the prices come from"><i class="fas fa-sliders"></i></button></span>';
    }
    function wire(box) {
        if (!box) return;
        Array.prototype.forEach.call(box.querySelectorAll('.lv-ctl'), function (c) {
            if (c._lvWired) return; c._lvWired = true;
            c.querySelector('.lv-ref').onclick = function () { refresh(); };
            c.querySelector('.lv-every').onchange = function () { setEvery(this.value); };
            c.querySelector('.lv-set').onclick = settings;
        });
        paint();
    }
    function paint() {
        var s = status(), busy = !!ST.busy;
        Array.prototype.forEach.call(W.document.querySelectorAll('.lv-ctl'), function (c) {
            var pill = c.querySelector('.lv-pill'); pill.className = 'lv-pill k-' + s.k + (busy ? ' busy' : ''); pill.title = s.tip || '';
            c.querySelector('.lv-txt').textContent = s.text;
            c.querySelector('.lv-nf').innerHTML = niftyHtml();
            var sel = c.querySelector('.lv-every'); if (sel.value !== SET.every) sel.value = SET.every;
            var r = c.querySelector('.lv-ref'); r.disabled = busy; r.querySelector('i').className = 'fas fa-rotate' + (busy ? ' fa-spin' : '');
        });
    }
    function setEvery(k) {
        SET.every = everyOf(k).k; save();
        ST.fails = 0;
        if (SET.every === 'off') { stopStream(); schedule(null); ST.state = 'off'; paint(); return; }
        if (SET.every !== '1') stopStream();
        tick(false);
    }
    function refresh() {
        ST.fails = 0;
        return tick(true).then(function () { if (ST.err && C.toast) C.toast('Prices: ' + ST.err, 'err'); });
    }
    function settings() {
        var acc = accounts();
        var opts = [{ k: 'auto', n: 'Automatic', d: 'The first connected account whose API gives prices (Upstox, FYERS, Angel One, Dhan, then Zerodha), else Yahoo.' }]
            .concat(acc.map(function (a) { return { k: a.id, n: a.label + (a.label === a.def.n ? '' : ' · ' + a.def.n), d: (a.live ? a.live.note : 'No live prices from this broker.') + (a.connected ? '' : ' Not signed in.') + (ST.bad[a.id] ? ' ' + ST.bad[a.id] : ''), off: !a.live || !a.live.rest }; }))
            .concat([{ k: 'yahoo', n: 'Yahoo only', d: 'No account needed — every 5 seconds at most, and the price may lag the exchange by a few minutes.' }]);
        var m = C.modal({
            title: 'Live prices', wide: true,
            html: '<div class="lv-dlg"><p>Prices refresh in place on <b>My plans</b>, an opened plan and <b>Trading accounts</b> — worth, profit, against Nifty and today\'s change. ' +
                'They are read only while one of those pages is on screen, the window is visible and the market is open (Mon–Fri 9:15–15:30). Nothing is ever ordered.</p>' +
                '<h4>Where the prices come from</h4><div class="lv-srcs">' + opts.map(function (o) {
                    return '<label class="lv-src' + (o.off ? ' off' : '') + '"><input type="radio" name="lvsrc" value="' + esc(o.k) + '"' + (SET.src === o.k ? ' checked' : '') + (o.off ? ' disabled' : '') + '><span><b>' + esc(o.n) + '</b><small>' + esc(o.d) + '</small></span></label>';
                }).join('') + '</div>' +
                '<label class="pl-chk"><input type="checkbox" class="lv-st"' + (SET.stream ? ' checked' : '') + '> <span><b>Stream</b> when “every second” is chosen and the broker offers it (Zerodha, Upstox, Angel One, Dhan) — each trade as it happens; quote calls every second otherwise</span></label>' +
                '<label class="pl-chk"><input type="checkbox" class="lv-cl"' + (SET.closed ? ' checked' : '') + '> <span>Keep refreshing when the market is closed</span></label>' +
                '<label class="pl-chk"><input type="checkbox" class="lv-fl"' + (SET.flash ? ' checked' : '') + '> <span>Flash a number green or red when it changes</span></label>' +
                '<details class="lv-how"><summary><b>How every-second prices work</b></summary><ul>' +
                '<li><b>Your broker</b>: the app (not this page) asks your broker for the last traded price of every stock on screen and Nifty — in one call, every second at most. Your keys and session stay in the app.</li>' +
                '<li><b>Stream</b>: with “every second”, the app opens your broker\'s market-data stream once and keeps the last price of each stock as trades happen; the page reads it every second. If no price comes through in 15 seconds, it switches to quote calls.</li>' +
                '<li><b>What it costs</b>: Upstox, FYERS and Angel One give prices free with their API; Zerodha needs the Kite Connect plan (₹500 a month — the free Personal plan has no prices); Dhan needs its Data API add-on; ICICI Breeze answers one stock per call, so Yahoo is used.</li>' +
                '<li><b>Yahoo</b>: without an account, every 5 seconds at most; it may lag the exchange by a few minutes.</li></ul></details>' +
                '<p class="muted lv-now">' + esc(status().text) + (ST.note ? ' — ' + esc(ST.note) : '') + '</p></div>',
            buttons: [{ label: 'Close' }, { label: 'Save', kind: 'primary', click: function (close, back) {
                var r = back.querySelector('input[name="lvsrc"]:checked');
                SET.src = r ? r.value : 'auto'; SET.stream = back.querySelector('.lv-st').checked; SET.closed = back.querySelector('.lv-cl').checked; SET.flash = back.querySelector('.lv-fl').checked;
                ST.bad = {}; ST.streamFail = {}; stopStream(); save();
                tick(false);
            } }]
        });
        return m;
    }

    // ─────────────── in-place updates ───────────────
    /**
     * Copy the changed [data-lv] elements of new HTML into the page (text, class, title) and flash them up / down by data-lvn.
     * Only keys starting with prefix count. → false when the keys differ (the caller repaints in full).
     */
    function morph(rootEl, html, prefix) {
        if (!rootEl) return false;
        var tpl = W.document.createElement('div'); tpl.innerHTML = html;
        var pre = prefix || '';
        function keys(r) { var m = {}; Array.prototype.forEach.call(r.querySelectorAll('[data-lv]'), function (x) { var k = x.getAttribute('data-lv'); if (k.indexOf(pre) === 0) m[k] = x; }); return m; }
        var a = keys(rootEl), b = keys(tpl), ka = Object.keys(a), kb = Object.keys(b);
        if (ka.length !== kb.length || kb.some(function (k) { return !a[k]; })) return false;
        kb.forEach(function (k) {
            var o = a[k], x = b[k], oc = o.className.replace(/\s*\blv-(up|dn)\b/g, '');
            var ov = parseFloat(o.getAttribute('data-lvn')), nv = parseFloat(x.getAttribute('data-lvn'));
            if (x.hasAttribute('data-lvn')) o.setAttribute('data-lvn', x.getAttribute('data-lvn'));
            if (o.innerHTML === x.innerHTML && oc === x.className && (o.getAttribute('title') || '') === (x.getAttribute('title') || '')) return;
            o.innerHTML = x.innerHTML; o.className = x.className;
            if (x.hasAttribute('title')) o.setAttribute('title', x.getAttribute('title')); else o.removeAttribute('title');
            if (SET.flash && isFinite(ov) && isFinite(nv) && Math.abs(nv - ov) > 1e-9) flash(o, nv > ov);
        });
        return true;
    }
    function flash(o, up) {
        o.classList.remove('lv-up', 'lv-dn'); void o.offsetWidth; o.classList.add(up ? 'lv-up' : 'lv-dn');
        clearTimeout(o._lvT); o._lvT = setTimeout(function () { o.classList.remove('lv-up', 'lv-dn'); }, 1200);
    }
    /** data-lv attributes for a value that may change: key and the number it shows (for the flash direction). */
    function attr(key, n) { return ' data-lv="' + esc(key) + '"' + (n != null && isFinite(n) ? ' data-lvn="' + (+n).toFixed(4) + '"' : ''); }

    // ─────────────── start ───────────────
    W.document.addEventListener('visibilitychange', function () {
        if (!W.document.hidden && SET.every !== 'off') { schedule(null); tick(false); }
        else if (W.document.hidden) { stopStream(); }
    });
    W.addEventListener('beforeunload', function () { if (ST.stream) stopStream(); });
    setTimeout(function () { if (SET.every !== 'off') tick(false); }, 1500);

    return Object.assign({}, pure, {
        ltp: ltp, quote: quote, has: has, PX: PX, watch: function (name, fn) { watchers[name] = fn; }, on: function (fn) { listeners.push(fn); },
        refresh: refresh, tick: tick, setEvery: setEvery, controls: controls, wire: wire, paint: paint, morph: morph, attr: attr, settings: settings,
        day: function (pos) { return dayChange(pos, PX, now()); },
        niftyNowOf: function (value, benchClose) { var q = quote(NIFTY); return q ? niftyNow(value, benchClose, q.ltp) : value; },
        state: function () { return { set: Object.assign({}, SET), state: ST.state, src: ST.srcName, kind: ST.srcKind, mode: ST.mode, lastAt: ST.lastAt, err: ST.err, note: ST.note, bad: Object.assign({}, ST.bad), streamFail: Object.assign({}, ST.streamFail), rounds: ST.rounds, nextAt: ST.nextAt, wanted: wanted(), status: status() }; },
        _reset: function () { Object.keys(PX).forEach(function (k) { delete PX[k]; }); ST.bad = {}; ST.streamFail = {}; ST.lastAt = 0; }
    });
});
