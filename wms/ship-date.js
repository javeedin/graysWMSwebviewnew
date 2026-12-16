// ============================================================================
// ACTUAL SHIP DATE FOR MANY ORDERS — one engine + one dialog, shared by Trip Items and the Pick Release page
// ----------------------------------------------------------------------------
// The trip page's All Shipment Lines › Update Actual Ship Date does this for ONE trip (wms/app.js aslConfirmUpdateShipDate).
// This does the same for any list of orders — every trip of a date at once:
//   1. each order's shipment lines are read LIVE from Fusion (shipmentLines?q=Order=…, 6 at a time) — the shipments that exist
//      now, not the ones read earlier; cancelled lines and lines without a shipment are left out
//   2. every shipment gets ONE POST shipmentTransactionRequests {ActionCode: 'ShipmentUpdate', shipments: [{Shipment,
//      ActualShipDate: 'YYYY-MM-DDTHH:MM:00+04:00'}]} (3 at a time) — exactly the call of the trip dialog
//   3. one row per order × shipment goes to APEX WMS_ACTUAL_SHIPDATE through window.wmsRecordShipDates (wms/future-trip.js),
//      so the trip grids, the Trip Items tab and every other PC show the date
// The dialog: the orders with a tick box, their trip / trip date / customer, the actual ship date they have now
// (window.wmsShipDates), the shipments known so far; one date for all or each order's own trip date, the time, "leave out
// orders that already have one"; then a live result per order, Stop (after the calls in hand), Retry the failed.
// window.WmsShipDate = {open, run, close, state}
// ============================================================================
(function () {
    'use strict';
    var FUSION = { PROD: 'https://efmh.fa.em3.oraclecloud.com', TEST: 'https://efmh-test.fa.em3.oraclecloud.com' };
    var TZ = '+04:00';

    // ─── helpers ───────────────────────────────────────────────────────────────
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var pad2 = function (n) { return ('0' + n).slice(-2); };
    var enc = encodeURIComponent;
    function note(m, t) { if (typeof showNotification === 'function') showNotification(m, t || 'info'); else console.log('[Ship date]', m); }
    function items(r) { if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return []; } } return Array.isArray(r) ? r : (r && Array.isArray(r.items)) ? r.items : []; }
    function hosted() { return !!(window.chrome && window.chrome.webview && typeof sendMessageToCSharp === 'function'); }
    function host(msg, ms) {
        return new Promise(function (resolve, reject) {
            if (!hosted()) { reject(new Error('Open this inside the Gray\'s WMS app.')); return; }
            sendMessageToCSharp(msg, function (err, data) {
                if (err) { reject(new Error(typeof err === 'string' ? err : (err.message || JSON.stringify(err)))); return; }
                var r = data; if (typeof data === 'string') { try { r = JSON.parse(data); } catch (e) { r = data; } }
                resolve(r);
            }, ms || 120000, false);
        });
    }
    function pool(list, n, fn, stop) {
        var i = 0;
        var next = function () {
            if (i >= list.length || (stop && stop())) return Promise.resolve();
            var idx = i++;
            return Promise.resolve().then(function () { return fn(list[idx], idx); }).catch(function (e) { console.warn('[Ship date]', e && e.message || e); }).then(next);
        };
        var w = []; for (var k = 0; k < Math.min(n, list.length); k++) w.push(next());
        return Promise.all(w);
    }
    function isoOf(s) {
        s = String(s || '').trim(); var m;
        if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
        if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s))) return m[3] + '-' + pad2(m[2]) + '-' + pad2(m[1]);
        return '';
    }
    function dmy(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : String(iso || ''); }
    function nowHm() { var d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
    function cancelled(s) { return /cancel/i.test(String(s || '')); }
    /** Fusion's answer to the ShipmentUpdate POST: '' when it was accepted, else the reason (the rule of the trip dialog). */
    function fusionError(r) {
        if (!r || typeof r !== 'object') return '';
        var det = r['o:errorDetails'];
        if (det) return (Array.isArray(det) ? det.map(function (x) { return x && (x.detail || x.title || x.message) || JSON.stringify(x); }).join(' · ') : String(det.detail || JSON.stringify(det))).slice(0, 300);
        if (r.ErrorExplanation) return String(r.ErrorExplanation);
        if (r.status && +r.status >= 400) return (r.title || 'HTTP ' + r.status) + (r.detail ? ': ' + r.detail : '');
        if (/error/i.test(r.title || '')) return String(r.title) + (r.detail ? ': ' + r.detail : '');
        return '';
    }
    /** {shipment: lines} of the order's Fusion shipment lines (not cancelled, with a shipment). */
    function shipmentsOf(lines) {
        var per = {};
        (lines || []).forEach(function (l) {
            var sh = String(l.Shipment != null ? l.Shipment : (l.shipment != null ? l.shipment : '')).trim();
            var stt = l.LineStatus != null ? l.LineStatus : l.status;
            if (!sh || cancelled(stt)) return;
            per[sh] = (per[sh] || 0) + 1;
        });
        return per;
    }

    // ─── the engine ────────────────────────────────────────────────────────────
    /** orders: [{order, trip_id, trip_date, customer, account, order_type, header_id}]
        opts:   {pod, date 'YYYY-MM-DD' (one date for all — else each order's trip date), time 'HH:MM', source, onEvent(e), stop()}
        → {byOrder: {order: {state OK|PART|FAILED|NONE, text, shown, shipments}}, lines: {order: Fusion rows}, shipments, ok, saved, saveError} */
    function run(orders, opts) {
        opts = opts || {};
        var pod = String(opts.pod || 'PROD').toUpperCase(), base = FUSION[pod] || FUSION.PROD, time = opts.time || '00:00';
        var ev = function (e) { try { if (opts.onEvent) opts.onEvent(e); } catch (x) { console.warn('[Ship date] onEvent', x); } };
        var stop = function () { return !!(opts.stop && opts.stop()); };
        var out = { byOrder: {}, lines: {}, shipments: 0, ok: 0, saved: 0, saveError: '' };
        var dateOf = function (o) { return opts.date || isoOf(o.trip_date); };
        var bad = orders.filter(function (o) { return !dateOf(o); });
        bad.forEach(function (o) { out.byOrder[o.order] = { state: 'FAILED', text: 'no trip date — choose one date for all' }; ev({ type: 'order', order: o.order, state: 'FAILED', text: out.byOrder[o.order].text }); });
        var todo = orders.filter(function (o) { return dateOf(o); });
        var per = {}, byShip = {};
        // 1) the shipments that exist now
        return pool(todo, 6, function (o) {
            ev({ type: 'order', order: o.order, state: 'READING', text: 'reading its shipments…' });
            return host({ action: 'executeOracleFusionGet', fullUrl: base + '/fscmRestApi/resources/11.13.18.05/shipmentLines?q=Order=' + enc(o.order) + '&limit=500', instance: pod }, 120000).then(function (r) {
                if (r && typeof r === 'object' && !Array.isArray(r) && !r.items && (r.status >= 400 || r.title || r.error)) throw new Error(r.title || r.error || ('HTTP ' + r.status));
                var rows = items(r); out.lines[o.order] = rows;
                per[o.order] = shipmentsOf(rows);
                var shs = Object.keys(per[o.order]);
                if (!shs.length) { out.byOrder[o.order] = { state: 'NONE', text: 'no shipment yet — pick release it first', shipments: [] }; ev({ type: 'order', order: o.order, state: 'NONE', text: out.byOrder[o.order].text, lines: rows }); return; }
                shs.forEach(function (sh) { var x = byShip[sh] || (byShip[sh] = { sh: sh, orders: [], date: dateOf(o) }); x.orders.push(o.order); });
                ev({ type: 'order', order: o.order, state: 'WAITING', text: shs.length + ' shipment' + (shs.length === 1 ? '' : 's') + ' · ' + shs.join(', '), lines: rows });
            }, function (e) {
                per[o.order] = null;
                out.byOrder[o.order] = { state: 'FAILED', text: 'could not read its shipments: ' + (e && e.message || e) };
                ev({ type: 'order', order: o.order, state: 'FAILED', text: out.byOrder[o.order].text });
            });
        }, stop).then(function () {
            // 2) one ShipmentUpdate per shipment
            var list = Object.keys(byShip).map(function (k) { return byShip[k]; }), res = {}, n = 0;
            out.shipments = list.length;
            ev({ type: 'plan', shipments: list.length });
            var url = base + '/fscmRestApi/resources/11.13.18.05/shipmentTransactionRequests';
            return pool(list, 3, function (x) {
                var sent = x.date + 'T' + time + ':00' + TZ;
                x.orders.forEach(function (on) { ev({ type: 'order', order: on, state: 'SENDING', text: 'sending shipment ' + x.sh + '…' }); });
                return host({ action: 'executeOracleFusionPost', fullUrl: url, body: JSON.stringify({ ActionCode: 'ShipmentUpdate', shipments: [{ Shipment: x.sh, ActualShipDate: sent }] }), instance: pod }, 120000).then(function (r) {
                    var err = fusionError(r); res[x.sh] = { ok: !err, err: err, sent: sent, date: x.date };
                }, function (e) { res[x.sh] = { ok: false, err: String(e && e.message || e), sent: sent, date: x.date }; }).then(function () {
                    n++; if (res[x.sh].ok) out.ok++;
                    ev({ type: 'shipment', shipment: x.sh, orders: x.orders, ok: res[x.sh].ok, err: res[x.sh].err, n: n, of: list.length });
                });
            }, stop).then(function () {
                // 3) the outcome per order + WMS_ACTUAL_SHIPDATE
                var recs = [];
                todo.forEach(function (o) {
                    if (out.byOrder[o.order]) return;
                    var shs = Object.keys(per[o.order] || {});
                    var sent = shs.filter(function (sh) { return res[sh]; }), good = sent.filter(function (sh) { return res[sh].ok; });
                    var d = dateOf(o), shown = dmy(d) + ' ' + time;
                    sent.forEach(function (sh) {
                        recs.push({ instance: pod, trip_id: o.trip_id || '', trip_date: o.trip_date || '', order_number: o.order, header_id: o.header_id || '', order_date: o.order_date || '',
                            order_type: o.order_type || '', customer_number: o.account || '', customer_name: o.customer || '', shipment: sh, line_count: per[o.order][sh],
                            date: res[sh].date, time: time, sent: res[sh].sent, ok: res[sh].ok, error: res[sh].err, source: opts.source || 'WMS' });
                    });
                    var r;
                    if (!sent.length) r = { state: 'FAILED', text: 'not sent (stopped)' };
                    else if (good.length === shs.length) r = { state: 'OK', text: 'actual ship date ' + shown + ' · ' + shs.join(', '), shown: shown };
                    else if (good.length) r = { state: 'PART', text: good.length + ' of ' + shs.length + ' shipments updated — ' + sent.filter(function (sh) { return !res[sh].ok; }).map(function (sh) { return sh + ': ' + res[sh].err; }).join(' · '), shown: shown };
                    else r = { state: 'FAILED', text: sent.map(function (sh) { return sh + ': ' + res[sh].err; }).join(' · ') };
                    r.shipments = shs; out.byOrder[o.order] = r;
                    ev({ type: 'order', order: o.order, state: r.state, text: r.text });
                });
                if (!recs.length) return out;
                if (typeof window.wmsRecordShipDates !== 'function') { out.saveError = 'wmsRecordShipDates is not loaded — the dates went to Fusion but were not saved in WMS_ACTUAL_SHIPDATE'; return out; }
                ev({ type: 'saving', rows: recs.length });
                return window.wmsRecordShipDates(recs).then(function (k) { out.saved = k; ev({ type: 'saved', rows: k }); return out; },
                    function (e) { out.saveError = 'sent to Fusion but not saved in WMS_ACTUAL_SHIPDATE: ' + (e && e.message || e); ev({ type: 'saved', rows: 0, error: out.saveError }); return out; });
            });
        });
    }

    // ─── the dialog ────────────────────────────────────────────────────────────
    var D = null;   // {opts, rows:[{o, tick, cur, state, text, known}], mode, date, time, skipSet, busy, done, stop, result, t0}
    function open(opts) {
        opts = opts || {};
        var orders = (opts.orders || []).filter(function (o) { return o && o.order; });
        if (!orders.length) { note('No sales orders to set an actual ship date for.', 'warning'); return null; }
        if (D && D.busy) { var el = document.getElementById('sd-dlg'); if (el) el.style.display = ''; note('An actual ship date update is still going — it is shown again.', 'info'); return D; }
        var dates = {}; orders.forEach(function (o) { var d = isoOf(o.trip_date); if (d) dates[d] = 1; });
        var dl = Object.keys(dates).sort();
        D = {
            opts: opts, pod: String(opts.pod || 'PROD').toUpperCase(), dates: dl,
            mode: dl.length > 1 ? 'trip' : 'one', date: opts.date || dl[0] || new Date().toISOString().slice(0, 10), time: opts.time || nowHm(), skipSet: true,
            rows: orders.map(function (o) {
                var cur = opts.current && opts.current[o.order];
                var known = opts.lines && opts.lines[o.order] ? Object.keys(shipmentsOf(opts.lines[o.order])) : null;
                return { o: o, tick: true, cur: typeof cur === 'string' ? cur : (cur && cur.d) || '', curShp: (cur && cur.shp) || '', known: known, state: '', text: '' };
            }),
            busy: false, done: false, stopping: false, result: null, curRead: !!opts.current
        };
        applySkip();
        draw();
        if (!opts.current && typeof window.wmsShipDates === 'function') {
            D.reading = true;
            var me = D;
            window.wmsShipDates(orders.map(function (o) { return o.order; }), D.pod).then(function (map) {
                if (D !== me) return;
                D.rows.forEach(function (r) { var c = map[r.o.order]; if (c) { r.cur = c.d || ''; r.curShp = c.shp || ''; } });
                D.curRead = true;
            }, function (e) { if (D === me) D.curErr = String(e && e.message || e); }).then(function () { if (D !== me) return; D.reading = false; applySkip(); draw(); });
        }
        return D;
    }
    function applySkip() { if (!D || D.busy || D.done) return; D.rows.forEach(function (r) { r.tick = !(D.skipSet && r.cur); }); }
    function ticked() { return D ? D.rows.filter(function (r) { return r.tick; }) : []; }
    function counts() {
        var c = { OK: 0, PART: 0, FAILED: 0, NONE: 0, busy: 0 };
        D.rows.forEach(function (r) { if (c[r.state] != null) c[r.state]++; else if (/READING|WAITING|SENDING/.test(r.state)) c.busy++; });
        return c;
    }
    function stateHtml(r) {
        var icon = { OK: 'fa-check-circle', PART: 'fa-adjust', FAILED: 'fa-times-circle', NONE: 'fa-minus-circle', READING: 'fa-circle-notch fa-spin', WAITING: 'fa-clock', SENDING: 'fa-circle-notch fa-spin' }[r.state];
        if (!r.state) return D.done ? '<span class="sd-st dim">not sent</span>' : r.tick ? '<span class="sd-st wait">will be updated</span>' : '<span class="sd-st dim">left out</span>';
        var label = { OK: 'Updated', PART: 'Part', FAILED: 'Failed', NONE: 'No shipment', READING: 'Reading', WAITING: 'Waiting', SENDING: 'Sending' }[r.state];
        return '<span class="sd-st ' + r.state.toLowerCase() + '" title="' + esc(r.text) + '"><i class="fas ' + icon + '"></i> ' + label + '</span>' + (r.text ? ' <span class="sd-why" title="' + esc(r.text) + '">' + esc(r.text) + '</span>' : '');
    }
    function draw() {
        if (!D) return;
        var el = document.getElementById('sd-dlg');
        if (!el) {
            el = document.createElement('div'); el.id = 'sd-dlg'; el.className = 'sd-back';
            document.body.appendChild(el);
            el.addEventListener('click', onClick);
            el.addEventListener('change', onChange);
            document.addEventListener('keydown', onKey, true);
        }
        el.style.display = '';
        var scroll = el.querySelector('.sd-scroll'), top = scroll ? scroll.scrollTop : 0;
        var o = D.opts, trips = {}; D.rows.forEach(function (r) { if (r.o.trip_id) trips[r.o.trip_id] = 1; });
        var lock = D.busy || D.done, n = ticked().length, c = counts(), withDate = D.rows.filter(function (r) { return r.cur; }).length;
        var sent = D.mode === 'one' ? D.date + 'T' + D.time + ':00' + TZ : '<trip date>T' + D.time + ':00' + TZ;
        el.innerHTML = '<div class="sd-box" role="dialog" aria-label="Actual ship date">' +
            '<div class="sd-head"><div class="sd-ico"><i class="fas fa-calendar-check"></i></div><div><div class="sd-title">' + esc(o.title || 'Update actual ship date') + '</div>' +
                '<div class="sd-sub">' + D.rows.length + ' order' + (D.rows.length === 1 ? '' : 's') + ' · ' + Object.keys(trips).length + ' trip' + (Object.keys(trips).length === 1 ? '' : 's') + ' · <b>' + esc(D.pod) + '</b>' +
                (D.dates.length ? ' · trip date' + (D.dates.length > 1 ? 's ' : ' ') + esc(D.dates.map(dmy).join(', ')) : '') + '</div></div><span class="sd-grow"></span>' +
                (lock && D.busy ? '' : '<button class="sd-x" data-sd="close" title="Close (Esc)">&times;</button>') + '</div>' +
            '<div class="sd-form">' +
                '<div class="sd-f"><label>Actual ship date</label><div class="sd-seg">' +
                    '<button data-sd="mode" data-v="one" class="' + (D.mode === 'one' ? 'on' : '') + '"' + (lock ? ' disabled' : '') + '>One date for all</button>' +
                    '<button data-sd="mode" data-v="trip" class="' + (D.mode === 'trip' ? 'on' : '') + '"' + (lock ? ' disabled' : '') + ' title="Every order gets its own trip date">Each order\'s trip date</button></div></div>' +
                (D.mode === 'one' ? '<div class="sd-f"><label>Date</label><input type="date" class="sd-date" value="' + esc(D.date) + '"' + (lock ? ' disabled' : '') + '></div>' : '') +
                '<div class="sd-f"><label>Time</label><input type="time" class="sd-time" value="' + esc(D.time) + '"' + (lock ? ' disabled' : '') + '></div>' +
                '<label class="sd-chk"><input type="checkbox" class="sd-skip"' + (D.skipSet ? ' checked' : '') + (lock ? ' disabled' : '') + '> Leave out orders that already have an actual ship date' +
                    (D.reading ? ' <i class="fas fa-circle-notch fa-spin"></i>' : D.curRead ? ' <span class="sd-dim">(' + withDate + ')</span>' : '') + '</label>' +
                '<span class="sd-grow"></span><span class="sd-sent" title="What is sent to Fusion for each shipment">ActualShipDate <code>' + esc(sent) + '</code></span>' +
            '</div>' +
            (D.curErr ? '<div class="sd-err">The actual ship dates kept in APEX could not be read: ' + esc(D.curErr) + '</div>' : '') +
            '<div class="sd-tools">' + (lock ? '' : '<a data-sd="tick" data-v="all">tick all</a> · <a data-sd="tick" data-v="free">only those without a date</a> · <a data-sd="tick" data-v="none">none</a>') +
                '<span class="sd-grow"></span><span class="sd-dim">Each order\'s shipments are read again from Fusion when you confirm; one ShipmentUpdate per shipment, like All Shipment Lines.</span></div>' +
            '<div class="sd-scroll"><table class="sd-tbl"><thead><tr><th></th><th>Trip</th><th>Trip date</th><th>Order</th><th>Customer</th><th>Actual ship date now</th><th>Shipments</th><th>Result</th></tr></thead><tbody>' +
                D.rows.map(function (r, i) {
                    var cls = r.state === 'OK' ? 'good' : r.state === 'FAILED' ? 'bad' : r.state === 'PART' || r.state === 'NONE' ? 'warn' : '';
                    return '<tr class="' + cls + '"><td><input type="checkbox" class="sd-tick" data-i="' + i + '"' + (r.tick ? ' checked' : '') + (lock ? ' disabled' : '') + '></td>' +
                        '<td class="mono">' + esc(r.o.trip_id || '') + '</td><td>' + esc(dmy(isoOf(r.o.trip_date)) || r.o.trip_date || '') + '</td><td class="mono">' + esc(r.o.order) + '</td>' +
                        '<td class="cut" title="' + esc(r.o.customer || '') + '">' + esc(r.o.customer || '') + '</td>' +
                        '<td>' + (r.cur ? '<span class="sd-cur" title="' + esc(r.cur + (r.curShp ? ' · shipment(s) ' + r.curShp : '')) + '"><i class="fas fa-truck-fast"></i> ' + esc(r.cur) + '</span>' : '<span class="sd-dim">—</span>') + '</td>' +
                        '<td class="cut">' + (r.known == null ? '<span class="sd-dim">read on confirm</span>' : r.known.length ? esc(r.known.join(', ')) : '<span class="sd-dim">none yet</span>') + '</td>' +
                        '<td class="res">' + stateHtml(r) + '</td></tr>';
                }).join('') + '</tbody></table></div>' +
            '<div class="sd-foot">' + footHtml(n, c) + '</div></div>';
        var ns = el.querySelector('.sd-scroll'); if (ns) ns.scrollTop = top;
    }
    function footHtml(n, c) {
        if (D.busy) {
            var all = D.rows.filter(function (r) { return r.sent; }).length, done = D.rows.filter(function (r) { return r.sent && /OK|PART|FAILED|NONE/.test(r.state); }).length;
            return '<div class="sd-prog"><span class="sd-pbar"><span style="width:' + (all ? Math.round(done * 100 / all) : 3) + '%"></span></span> ' + esc(D.step || 'working…') + ' · ' + done + ' of ' + all + ' order(s)</div>' +
                '<button class="sd-b light" data-sd="stop"' + (D.stopping ? ' disabled' : '') + '><i class="fas fa-stop"></i> ' + (D.stopping ? 'Stopping…' : 'Stop') + '</button>';
        }
        if (D.done) {
            var r = D.result || {};
            return '<div class="sd-sum ' + (c.FAILED ? 'warn' : 'good') + '"><i class="fas ' + (c.FAILED ? 'fa-exclamation-triangle' : 'fa-check-circle') + '"></i> <b>' + c.OK + '</b> order' + (c.OK === 1 ? '' : 's') + ' updated' +
                (c.PART ? ' · ' + c.PART + ' part' : '') + (c.NONE ? ' · ' + c.NONE + ' with no shipment yet' : '') + (c.FAILED ? ' · <b>' + c.FAILED + '</b> failed' : '') +
                ' · ' + (r.ok || 0) + ' of ' + (r.shipments || 0) + ' shipment(s) · ' + Math.round((Date.now() - D.t0) / 1000) + ' s' +
                (r.saveError ? ' · <span class="sd-bad">' + esc(r.saveError) + '</span>' : r.saved ? ' · <i class="fas fa-database"></i> ' + r.saved + ' row(s) in WMS_ACTUAL_SHIPDATE' : '') + '</div><span class="sd-grow"></span>' +
                (c.FAILED + c.PART ? '<button class="sd-b light" data-sd="retry"><i class="fas fa-redo"></i> Retry the ' + (c.FAILED + c.PART) + ' not done</button>' : '') +
                '<button class="sd-b" data-sd="close">Close</button>';
        }
        return '<div class="sd-plan"><i class="fas fa-truck-fast"></i> ' + (n ? 'Update <b>' + n + '</b> order' + (n === 1 ? '' : 's') + ' to ' + (D.mode === 'one' ? '<b>' + esc(dmy(D.date)) + ' ' + esc(D.time) + '</b>' : 'their trip date at <b>' + esc(D.time) + '</b>') : 'Tick the orders to update') + '</div>' +
            '<span class="sd-grow"></span><button class="sd-b light" data-sd="close">Cancel</button>' +
            '<button class="sd-b" data-sd="go"' + (!n || (D.mode === 'one' && !D.date) ? ' disabled' : '') + '><i class="fas fa-check"></i> Update ' + n + ' order' + (n === 1 ? '' : 's') + '</button>';
    }
    function onKey(e) { var el = document.getElementById('sd-dlg'); if (e.key === 'Escape' && el && el.style.display !== 'none' && D && !D.busy) { e.stopPropagation(); close(); } }
    function onClick(e) {
        if (e.target.id === 'sd-dlg') { if (!D.busy) close(); return; }
        var a = e.target.closest('[data-sd]'); if (!a) return;
        var act = a.getAttribute('data-sd'), v = a.getAttribute('data-v');
        if (act === 'close') close();
        else if (act === 'mode') { D.mode = v; draw(); }
        else if (act === 'tick') { D.rows.forEach(function (r) { r.tick = v === 'all' ? true : v === 'free' ? !r.cur : false; }); draw(); }
        else if (act === 'go') go(ticked());
        else if (act === 'stop') { D.stopping = true; draw(); }
        else if (act === 'retry') go(D.rows.filter(function (r) { return r.state === 'FAILED' || r.state === 'PART'; }));
    }
    function onChange(e) {
        var el = e.target;
        if (el.classList.contains('sd-tick')) { D.rows[+el.dataset.i].tick = el.checked; draw(); }
        else if (el.classList.contains('sd-date')) { D.date = el.value; draw(); }
        else if (el.classList.contains('sd-time')) { D.time = el.value || '00:00'; draw(); }
        else if (el.classList.contains('sd-skip')) { D.skipSet = el.checked; applySkip(); draw(); }
    }
    function go(list) {
        if (!list.length || D.busy) return;
        if (D.mode === 'one' && !D.date) { note('Choose the actual ship date.', 'warning'); return; }
        var me = D, byOrder = {};
        D.rows.forEach(function (r) { r.sent = false; });
        list.forEach(function (r) { r.sent = true; r.state = 'READING'; r.text = ''; byOrder[r.o.order] = r; });
        D.busy = true; D.done = false; D.stopping = false; D.t0 = Date.now(); D.step = 'reading the shipments';
        draw();
        var paintT = null, soon = function () { if (paintT) return; paintT = setTimeout(function () { paintT = null; if (D === me) draw(); }, 150); };
        run(list.map(function (r) { return r.o; }), {
            pod: D.pod, date: D.mode === 'one' ? D.date : '', time: D.time, source: D.opts.source,
            stop: function () { return me.stopping; },
            onEvent: function (e) {
                if (e.type === 'order' && byOrder[e.order]) { byOrder[e.order].state = e.state; byOrder[e.order].text = e.text || ''; if (e.lines) byOrder[e.order].known = Object.keys(shipmentsOf(e.lines)); }
                else if (e.type === 'plan') me.step = 'sending ' + e.shipments + ' shipment(s)';
                else if (e.type === 'shipment') me.step = 'shipment ' + e.n + ' of ' + e.of;
                else if (e.type === 'saving') me.step = 'saving ' + e.rows + ' row(s) in WMS_ACTUAL_SHIPDATE';
                soon();
            }
        }).then(function (res) {
            me.result = res; me.busy = false; me.done = true;
            list.forEach(function (r) { if (/READING|WAITING|SENDING/.test(r.state)) { r.state = 'FAILED'; r.text = 'not sent (stopped)'; } });
            if (D === me) draw();
            var c = counts();
            note('Actual ship date: ' + c.OK + ' order(s) updated' + (c.FAILED ? ', ' + c.FAILED + ' failed' : '') + (c.NONE ? ', ' + c.NONE + ' with no shipment yet' : '') + (res.saveError ? ' — ' + res.saveError : ''), c.FAILED || res.saveError ? 'warning' : 'success');
            try { if (me.opts.onDone) me.opts.onDone(res, me.rows.map(function (r) { return { order: r.o.order, trip_id: r.o.trip_id, state: r.state, text: r.text }; })); } catch (x) { console.warn('[Ship date] onDone', x); }
        }, function (e) {
            me.busy = false; me.done = true; if (D === me) draw();
            note('Actual ship date stopped: ' + (e && e.message || e), 'error');
        });
    }
    function close() {
        if (D && D.busy) { var el0 = document.getElementById('sd-dlg'); if (el0) el0.style.display = 'none'; note('Still updating in the background — open the dialog again to follow it.', 'info'); return; }
        var el = document.getElementById('sd-dlg'); if (el) el.remove();
        document.removeEventListener('keydown', onKey, true);
        D = null;
    }

    window.WmsShipDate = {
        open: open, run: run, close: close, shipmentsOf: shipmentsOf,
        state: function () { return D ? { pod: D.pod, mode: D.mode, date: D.date, time: D.time, busy: D.busy, done: D.done, result: D.result, rows: D.rows.map(function (r) { return { order: r.o.order, trip_id: r.o.trip_id, tick: r.tick, cur: r.cur, state: r.state, text: r.text, known: r.known }; }) } : null; }
    };
})();
