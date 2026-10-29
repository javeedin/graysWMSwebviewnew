// ============================================================================
// TRIP MANAGEMENT › TRIPS TAB — "Auto agent": create a Shipping Agent and assign every trip shown to it
// ----------------------------------------------------------------------------
// app.js draws the Trips tab (renderTripsAsCards: the "Trip Results" header + one card per trip, each with its own
// Assign Agent button). This script adds ONE button to that header — app.js is not changed — that hands the trips on
// screen (the date chips and the trip filter box of trip-filter.js decide which cards are shown) to a Shipping Agent:
//   • it reads which of those trips an ACTIVE agent already works (PENDING / ACTIVE rows of wms_agents_trips, one
//     gateway query; the REST agents/{id}/trips per active agent when the gateway refuses) and shows it on every card
//     (a purple "Agent" chip) and in the header ("n not on an agent");
//   • the dialog lists the trips with a tick box — a trip already on another active agent starts unticked (two agents
//     on one trip would both print / interface it) — and one agent per instance: a NEW agent named
//     "Auto · <trip date(s)> · <POD>" (POST agents/create, capabilities / interval / retries as the Create Agent dialog
//     of the Shipping Agents page, remembered on this PC in localStorage wms.autoagent) or an existing active agent;
//     an agent of that name that is still active is offered first, so pressing the button again later only adds the
//     trips that are new since;
//   • Create & assign runs POST agents/{id}/trips per trip (3 at a time), each row shows its result live (the handlers
//     answer HTTP 200 with status 'ERROR: …', so the status is checked); Retry the failed ones; Open the agent / Open &
//     start = the Shipping Agents page with that agent selected (its own Start dialog asks before anything runs).
// Nothing starts by itself: the agent is created IDLE, exactly like Create Agent + Assign Agent by hand.
// window.wmsAutoAgent = {open, close, state, refresh}
// ============================================================================
(function () {
    'use strict';
    var ORDS = 'https://g09254cbbf8e7af-graysprod.adb.eu-frankfurt-1.oraclecloudapps.com/ords/WKSP_GRAYSAPP';
    var TM = ORDS + '/TRIPMANAGEMENT', GW = ORDS + '/WAREHOUSEMANAGEMENT/ai';
    var KEY = 'wms.autoagent', POOL = 3, CACHE_MS = 60000;
    var CAPS = [
        ['MONITOR', 'Monitor orders', 'fa-eye'], ['PRINT', 'Auto print', 'fa-print'], ['PICK_RELEASE', 'Pick release', 'fa-shipping-fast'],
        ['NOTIFY', 'Notify pickers', 'fa-bell'], ['ANOMALY', 'Anomaly detect', 'fa-exclamation-triangle'], ['AI_ANALYSIS', 'AI analysis', 'fa-brain']
    ];
    var DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

    // ─── small helpers ─────────────────────────────────────────────────────────
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var lit = function (s) { return "'" + String(s == null ? '' : s).replace(/'/g, "''") + "'"; };
    var up = function (s) { return String(s == null ? '' : s).trim().toUpperCase(); };
    function ls(k, v) { try { if (v === undefined) { var s = localStorage.getItem(k); return s == null ? null : JSON.parse(s); } localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } return v; }
    function user() { try { return localStorage.getItem('username') || localStorage.getItem('wms_user') || localStorage.getItem('loggedInUser') || 'WMS_USER'; } catch (e) { return 'WMS_USER'; } }
    function note(m, t) { if (typeof showNotification === 'function') showNotification(m, t || 'info'); else console.log('[AutoAgent]', m); }
    function items(r) { if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return []; } } return Array.isArray(r) ? r : (r && Array.isArray(r.items)) ? r.items : []; }
    function pick(row, names) {
        if (!row) return '';
        var keys = Object.keys(row);
        for (var i = 0; i < names.length; i++) { var k = keys.find(function (x) { return x.toLowerCase() === names[i].toLowerCase(); }); if (k && row[k] != null && row[k] !== '') return row[k]; }
        return '';
    }
    function settings() {
        var s = ls(KEY) || {};
        return {
            caps: Array.isArray(s.caps) && s.caps.length ? s.caps.filter(function (c) { return CAPS.some(function (x) { return x[0] === c; }); }) : CAPS.map(function (c) { return c[0]; }),
            interval: Math.min(3600, Math.max(10, +s.interval || 60)),
            retries: Math.min(10, Math.max(1, +s.retries || 3)),
            open: !!s.open
        };
    }
    function host(msg, ms) {
        return new Promise(function (resolve, reject) {
            if (!(window.chrome && window.chrome.webview) || typeof sendMessageToCSharp !== 'function') { reject(new Error('Open this page inside the Gray\'s WMS app.')); return; }
            sendMessageToCSharp(msg, function (err, data) {
                if (err) { reject(new Error(typeof err === 'string' ? err : (err.message || JSON.stringify(err)))); return; }
                var r = data; if (typeof data === 'string') { try { r = JSON.parse(data); } catch (e) { r = data; } }
                resolve(r);
            }, ms || 60000, false);
        });
    }
    function get(path) { return host({ action: 'executeGet', fullUrl: TM + '/' + path }); }
    function post(path, body) { return host({ action: 'executePost', fullUrl: TM + '/' + path, body: JSON.stringify(body || {}) }); }
    function gw(sql) {
        return host({ action: 'executePost', fullUrl: GW + '/executequery', body: JSON.stringify({ appUser: user(), sql: sql, maxRows: 5000 }) }).then(function (d) {
            if (!d || d.success === false) throw new Error((d && d.error) || 'APEX query failed');
            var cols = (d.columns || []).map(function (c) { return String(c.name || c).toUpperCase(); });
            return (d.rows || []).map(function (r) {
                if (!Array.isArray(r)) { var o = {}; Object.keys(r).forEach(function (k) { o[k.toUpperCase()] = r[k]; }); return o; }
                var x = {}; cols.forEach(function (c, i) { x[c] = r[i]; }); return x;
            });
        });
    }
    /** The agent handlers answer HTTP 200 with {status: 'SUCCESS' | 'ERROR: …'}. */
    function okOf(r) {
        var s = r && typeof r === 'object' ? String(r.status || r.STATUS || '') : String(r || '');
        return { ok: /^success/i.test(s), msg: s.replace(/^ERROR:\s*/i, '') || 'No answer from APEX' };
    }
    function pool(list, n, fn) {
        var i = 0, out = [];
        function next() { if (i >= list.length) return Promise.resolve(); var k = i++; return Promise.resolve(fn(list[k], k)).then(function (r) { out[k] = r; return next(); }); }
        var w = []; for (var j = 0; j < Math.min(n, list.length); j++) w.push(next());
        return Promise.all(w).then(function () { return out; });
    }

    // ─── the trips on screen ───────────────────────────────────────────────────
    /** The arguments of the card's View Details button: openTripDetails('trip', 'date', 'lorry', 'instance', 'bay', 'priority'). */
    function cardTrip(card) {
        var b = card.querySelector('[onclick*="openTripDetails("]');
        if (!b) return null;
        var src = b.getAttribute('onclick') || '', args = [], m, re = /'((?:[^'\\]|\\.)*)'/g;
        while ((m = re.exec(src))) args.push(m[1]);
        if (!args[0]) return null;
        var inst = up(args[3]) || up((document.getElementById('trip-instance-name') || {}).value) || 'PROD';
        var t = { id: String(args[0]), date: String(args[1] || '').split('T')[0], lorry: args[2] && args[2] !== 'N/A' ? args[2] : '', inst: inst, bay: args[4] || '', prio: args[5] || '' };
        var row = (window.currentFullData || []).find(function (r) { return String(r.trip_id != null ? r.trip_id : r.TRIP_ID) === t.id; });
        t.orders = +(row && (row.order_count || row.ORDER_COUNT)) || 0;
        return t;
    }
    function cardsOf(tabId) {
        var box = document.getElementById('trip-cards-' + tabId);
        if (!box) return [];
        return Array.from(box.children).filter(function (c) { return !c.classList.contains('empty-state') && !c.classList.contains('ttf-none') && c.querySelector('[onclick*="openTripDetails("]'); });
    }
    function shownTrips(tabId) {
        var seen = {};
        return cardsOf(tabId).filter(function (c) { return c.style.display !== 'none'; }).map(cardTrip).filter(function (t) {
            if (!t || seen[t.inst + '|' + t.id]) return false; seen[t.inst + '|' + t.id] = 1; return true;
        });
    }
    var keyOf = function (t) { return up(t.inst) + '|' + String(t.id); };

    // ─── which active agent works which trip ───────────────────────────────────
    var cache = { at: 0, sig: '', agents: [], map: {}, src: '', err: '' };   // map: INST|trip → [{id, name, status}]
    function normAgent(a) {
        return {
            id: String(pick(a, ['id', 'agent_id'])), name: String(pick(a, ['name']) || ''), inst: up(pick(a, ['instance_name'])),
            status: up(pick(a, ['status'])) || 'IDLE', agentStatus: up(pick(a, ['agent_status'])) || 'ACTIVE', trips: +pick(a, ['trip_count']) || 0
        };
    }
    function loadMap(trips, force) {
        var sig = trips.map(keyOf).sort().join(',');
        if (!force && cache.sig === sig && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache);
        return get('agents/active').then(function (r) {
            var agents = items(r).map(normAgent).filter(function (a) { return a.id && a.agentStatus !== 'CLOSED'; });
            var byId = {}; agents.forEach(function (a) { byId[a.id] = a; });
            var map = {};
            function add(inst, trip, agentId, status) {
                var a = byId[String(agentId)]; if (!a) return;
                var k = up(inst || a.inst || 'PROD') + '|' + String(trip);
                (map[k] = map[k] || []).filter(function (x) { return x.id === a.id; }).length || map[k].push({ id: a.id, name: a.name, status: up(status) || 'PENDING' });
            }
            if (!agents.length || !trips.length) return { agents: agents, map: map, src: 'none' };
            var ids = trips.map(function (t) { return lit(t.id); }).filter(function (v, i, a) { return a.indexOf(v) === i; });
            var sql = 'SELECT t.agent_id, t.trip_id, t.instance_name, t.status FROM wms_agents_trips t JOIN wms_agents_config c ON c.id = t.agent_id ' +
                "WHERE c.agent_status = 'ACTIVE' AND t.status IN ('PENDING', 'ACTIVE') AND t.trip_id IN (" + ids.slice(0, 900).join(', ') + ')';
            return gw(sql).then(function (rows) {
                rows.forEach(function (x) { add(x.INSTANCE_NAME, x.TRIP_ID, x.AGENT_ID, x.STATUS); });
                return { agents: agents, map: map, src: 'gateway' };
            }).catch(function () {
                // the gateway refused: ask each active agent that has trips for its list (4 at a time)
                return pool(agents.filter(function (a) { return a.trips > 0; }), 4, function (a) {
                    return get('agents/' + encodeURIComponent(a.id) + '/trips').then(function (r2) {
                        items(r2).forEach(function (x) {
                            var s = up(pick(x, ['status'])) || 'PENDING';
                            if (s === 'PENDING' || s === 'ACTIVE') add(pick(x, ['instance_name']), pick(x, ['trip_id']), a.id, s);
                        });
                    }).catch(function () { /* one agent unreadable: its trips read as free */ });
                }).then(function () { return { agents: agents, map: map, src: 'rest' }; });
            });
        }).then(function (r) {
            cache = { at: Date.now(), sig: sig, agents: r.agents, map: r.map, src: r.src, err: '' };
            return cache;
        }).catch(function (e) {
            cache = { at: Date.now(), sig: sig, agents: [], map: {}, src: 'error', err: e.message || String(e) };
            return cache;
        });
    }

    // ─── the header button + the card chips ────────────────────────────────────
    function headerRow(tabId) {
        var cnt = document.getElementById('trips-count-' + tabId);
        return cnt && cnt.parentElement && cnt.parentElement.parentElement && cnt.parentElement.parentElement.parentElement;
    }
    function paintHeader(tabId) {
        var btn = document.getElementById('ta-btn-' + tabId);
        if (!btn) return;
        var trips = shownTrips(tabId), sub = btn.querySelector('.ta-sub'), chip = btn.parentElement.querySelector('.ta-cover');
        btn.disabled = !trips.length;
        var keys = cache.sig ? cache.sig.split(',') : [];
        var known = !!cache.sig && cache.src !== 'error' && trips.every(function (t) { return keys.indexOf(keyOf(t)) >= 0; });
        var free = known ? trips.filter(function (t) { return !(cache.map[keyOf(t)] || []).length; }).length : null;
        sub.textContent = !trips.length ? 'no trips shown' : free === null ? 'assign ' + trips.length + ' trip' + (trips.length === 1 ? '' : 's')
            : free ? free + ' of ' + trips.length + ' not on an agent' : 'all ' + trips.length + ' on an agent';
        if (chip) {
            var on = known ? trips.length - free : 0;
            chip.style.display = known && trips.length ? '' : 'none';
            chip.className = 'ta-cover ' + (free ? 'part' : 'full');
            chip.innerHTML = '<i class="fas fa-robot"></i> ' + on + ' / ' + trips.length + ' on an agent';
            chip.title = known ? trips.map(function (t) { var a = cache.map[keyOf(t)] || []; return 'Trip ' + t.id + ': ' + (a.length ? a.map(function (x) { return x.name; }).join(', ') : 'no agent'); }).join('\n') : '';
        }
    }
    function paintCards(tabId) {
        cardsOf(tabId).forEach(function (card) {
            var t = cardTrip(card); if (!t) return;
            var list = cache.map[keyOf(t)] || [], el = card.querySelector('.ta-card');
            if (!list.length) { if (el) el.remove(); return; }
            if (!el) {
                var head = card.querySelector('span');      // "Trip #… - Bay …" title of the card header
                var col = head && head.parentElement;
                if (!col) return;
                el = document.createElement('span'); el.className = 'ta-card'; col.appendChild(el);
            }
            var html = '<i class="fas fa-robot"></i> ' + esc(list.map(function (a) { return a.name; }).join(' · '));
            if (el.innerHTML !== html) el.innerHTML = html;
            el.title = 'On Shipping Agent ' + list.map(function (a) { return a.name + ' (ID ' + a.id + ', trip ' + a.status + ')'; }).join(', ');
        });
    }
    function refresh(tabId, force) {
        var trips = shownTrips(tabId);
        paintHeader(tabId);
        if (!trips.length || !(window.chrome && window.chrome.webview)) return Promise.resolve(cache);
        return loadMap(trips, force).then(function () { paintHeader(tabId); paintCards(tabId); return cache; });
    }
    function addButton(tabId) {
        var row = headerRow(tabId);
        if (!row || row.querySelector('.ta-wrap')) return;
        var wrap = document.createElement('div');
        wrap.className = 'ta-wrap';
        wrap.innerHTML = '<span class="ta-cover" style="display:none;"></span>' +
            '<button type="button" class="ta-btn" id="ta-btn-' + esc(tabId) + '" title="Create a Shipping Agent and assign every trip shown here to it (the date chips and the filter box decide which trips)">' +
            '<i class="fas fa-robot"></i><span class="ta-txt"><b>Auto agent</b><span class="ta-sub"></span></span></button>';
        row.appendChild(wrap);
        wrap.querySelector('.ta-btn').addEventListener('click', function () { AA.open(tabId); });
        wrap.querySelector('.ta-cover').addEventListener('click', function () { AA.open(tabId); });
        watch(tabId);
        refresh(tabId);
    }
    var watchers = {};
    /** The date chips and the filter box change which cards are shown: repaint the header and the chips after each change. */
    function watch(tabId) {
        var box = document.getElementById('trip-cards-' + tabId);
        if (!box || !window.MutationObserver) return;
        if (watchers[tabId]) watchers[tabId].disconnect();
        var t = null;
        var hidden = function (s) { return /display\s*:\s*none/.test(s || ''); };
        watchers[tabId] = new MutationObserver(function (muts) {
            if (!muts.some(function (m) {
                if (m.type === 'childList') return m.target === box && Array.from(m.addedNodes).concat(Array.from(m.removedNodes)).some(function (n) { return n.nodeType === 1 && n.className !== 'ttf-none'; });
                return m.target.parentElement === box && hidden(m.oldValue) !== hidden(m.target.getAttribute('style'));
            })) return;
            clearTimeout(t); t = setTimeout(function () { refresh(tabId); }, 120);
        });
        watchers[tabId].observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'], attributeOldValue: true });
    }

    // ─── the dialog ────────────────────────────────────────────────────────────
    var st = { tabId: null, trips: [], groups: [], rows: {}, busy: false, ran: false, err: '' };
    function autoName(inst, trips) {
        var dates = trips.map(function (t) { return t.date; }).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort();
        var day = function (s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? s + ' ' + DAYS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : s; };
        var when = !dates.length ? new Date().toISOString().slice(0, 10) : dates[0] === dates[dates.length - 1] ? day(dates[0]) : dates[0] + ' → ' + dates[dates.length - 1];
        return ('Auto · ' + when + ' · ' + inst).slice(0, 100);
    }
    function groupTrips() {
        var by = {};
        st.trips.forEach(function (t) { (by[t.inst] = by[t.inst] || []).push(t); });
        st.groups = Object.keys(by).sort().map(function (inst) {
            var list = by[inst], name = autoName(inst, list);
            var same = cache.agents.filter(function (a) { return a.name === name && (!a.inst || a.inst === inst); })[0];
            return { inst: inst, trips: list, name: name, mode: same ? 'existing' : 'new', agentId: same ? same.id : '', agentName: same ? same.name : '', created: null };
        });
    }
    function tally() {
        var s = { ok: 0, already: 0, fail: 0 };
        Object.keys(st.rows).forEach(function (k) { var r = st.rows[k].res; if (s[r] != null) s[r]++; });
        return s;
    }
    function targetOf(g) { return g.mode === 'existing' ? g.agentId : (g.created && g.created.id) || ''; }
    /** Default tick: trips no active agent works; a trip already on the chosen agent is shown as such and never sent. */
    function seedRows() {
        st.rows = {};
        st.groups.forEach(function (g) {
            g.trips.forEach(function (t) {
                var on = cache.map[keyOf(t)] || [];
                st.rows[keyOf(t)] = { tick: !on.length, res: '', msg: '' };
            });
        });
    }
    function rowState(g, t) {
        var r = st.rows[keyOf(t)] || {}, on = cache.map[keyOf(t)] || [], target = targetOf(g);
        var onTarget = target && on.some(function (a) { return a.id === String(target); });
        return { r: r, on: on, onTarget: onTarget, others: on.filter(function (a) { return a.id !== String(target); }) };
    }
    function plan() {
        return st.groups.map(function (g) {
            var send = g.trips.filter(function (t) { var s = rowState(g, t); return s.r.tick && !s.onTarget && s.r.res !== 'ok' && s.r.res !== 'already'; });
            return { g: g, send: send };
        });
    }
    function open(tabId) {
        tabId = tabId || st.tabId;
        if (st.busy && document.getElementById('ta-dlg')) { document.getElementById('ta-dlg').style.display = ''; return; }
        st.tabId = tabId; st.trips = shownTrips(tabId); st.ran = false; st.err = '';
        if (!st.trips.length) { note('No trips are shown — pick a date or clear the filter first.', 'warning'); return; }
        st.loading = true; groupTrips(); seedRows(); render();
        loadMap(st.trips, true).then(function () {
            st.loading = false; if (cache.err) st.err = 'Could not read the active agents: ' + cache.err;
            groupTrips(); seedRows(); render(); paintHeader(tabId); paintCards(tabId);
        });
    }
    function close() {
        if (st.busy) { var d = document.getElementById('ta-dlg'); if (d) d.style.display = 'none'; note('Still assigning in the background — press Auto agent to see it.', 'info'); return; }
        var el = document.getElementById('ta-dlg'); if (el) el.remove();
        document.removeEventListener('keydown', onKey, true);
    }
    function onKey(e) { var d = document.getElementById('ta-dlg'); if (e.key === 'Escape' && d && d.style.display !== 'none') { e.stopPropagation(); close(); } }

    function resultCell(g, t) {
        var s = rowState(g, t), r = s.r;
        if (r.res === 'run') return '<span class="ta-res run"><i class="fas fa-circle-notch fa-spin"></i> assigning…</span>';
        if (r.res === 'ok') return '<span class="ta-res ok"><i class="fas fa-check-circle"></i> Assigned</span>';
        if (r.res === 'already') return '<span class="ta-res ok"><i class="fas fa-check"></i> Already on it</span>';
        if (r.res === 'fail') return '<span class="ta-res fail" title="' + esc(r.msg) + '"><i class="fas fa-times-circle"></i> ' + esc(r.msg) + '</span>';
        if (s.onTarget) return '<span class="ta-res ok"><i class="fas fa-check"></i> Already on this agent</span>';
        if (!r.tick) return '<span class="ta-res skip">left out</span>';
        return st.ran ? '<span class="ta-res skip">not sent</span>' : '<span class="ta-res wait">will be assigned</span>';
    }
    function groupHtml(g, gi) {
        var lock = st.busy || st.ran || st.loading, sameInst = cache.agents.filter(function (a) { return !a.inst || a.inst === g.inst; });
        var pl = plan()[gi], n = pl ? pl.send.length : 0;
        var agentBox = g.created
            ? '<div class="ta-made"><i class="fas fa-check-circle"></i> Agent <b>' + esc(g.created.name) + '</b> created · ID ' + esc(g.created.id) + '</div>'
            : '<div class="ta-modes">' +
                '<label class="ta-mode' + (g.mode === 'new' ? ' on' : '') + '"><input type="radio" name="ta-mode-' + gi + '" value="new"' + (g.mode === 'new' ? ' checked' : '') + (lock ? ' disabled' : '') + ' data-gi="' + gi + '">' +
                    '<span><b><i class="fas fa-plus-circle"></i> Create a new agent</b><input type="text" class="ta-name" data-gi="' + gi + '" maxlength="100" value="' + esc(g.name) + '"' + (lock || g.mode !== 'new' ? ' disabled' : '') + '></span></label>' +
                '<label class="ta-mode' + (g.mode === 'existing' ? ' on' : '') + (sameInst.length ? '' : ' off') + '"><input type="radio" name="ta-mode-' + gi + '" value="existing"' + (g.mode === 'existing' ? ' checked' : '') + (lock || !sameInst.length ? ' disabled' : '') + ' data-gi="' + gi + '">' +
                    '<span><b><i class="fas fa-user-cog"></i> Add to an active agent</b>' +
                    (sameInst.length ? '<select class="ta-agent" data-gi="' + gi + '"' + (lock || g.mode !== 'existing' ? ' disabled' : '') + '>' +
                        (g.agentId ? '' : '<option value="">— choose an agent —</option>') +
                        sameInst.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === String(g.agentId) ? ' selected' : '') + '>' + esc(a.name) + ' · ' + a.trips + ' trip' + (a.trips === 1 ? '' : 's') + ' · ' + esc(a.status) + (a.name === g.name ? ' (made for these trips)' : '') + '</option>'; }).join('') +
                        '</select>' : '<i class="ta-dim">no active agent on ' + esc(g.inst) + '</i>') +
                    '</span></label>' +
                '</div>';
        var rows = g.trips.map(function (t) {
            var s = rowState(g, t), k = keyOf(t), dis = lock || s.onTarget;
            var onHtml = !s.on.length ? '<span class="ta-dim">—</span>' : s.on.map(function (a) {
                return '<span class="ta-on' + (a.id === String(targetOf(g)) ? ' same' : '') + '" title="Agent ID ' + esc(a.id) + ' · trip ' + esc(a.status) + '"><i class="fas fa-robot"></i> ' + esc(a.name) + '</span>';
            }).join(' ');
            return '<tr class="' + (s.r.res === 'fail' ? 'bad' : s.r.res === 'ok' ? 'good' : '') + '">' +
                '<td><input type="checkbox" class="ta-tick" data-k="' + esc(k) + '"' + (s.r.tick && !s.onTarget ? ' checked' : '') + (dis ? ' disabled' : '') + '></td>' +
                '<td><a class="ta-lnk" data-trip="' + esc(k) + '">' + esc(t.id) + '</a></td>' +
                '<td>' + esc(t.date) + '</td><td>' + esc(t.lorry) + '</td><td>' + esc(t.bay) + '</td><td>' + esc(t.prio) + '</td>' +
                '<td class="num">' + (t.orders || '') + '</td><td>' + onHtml + '</td><td>' + resultCell(g, t) + '</td></tr>';
        }).join('');
        var ticks = g.trips.filter(function (t) { var s = rowState(g, t); return !s.onTarget; });
        return '<div class="ta-group">' +
            '<div class="ta-ghead"><span class="ta-pod">' + esc(g.inst) + '</span><b>' + g.trips.length + ' trip' + (g.trips.length === 1 ? '' : 's') + '</b>' +
                '<span class="ta-dim">' + (st.ran ? g.trips.filter(function (t) { var r0 = st.rows[keyOf(t)]; return r0 && (r0.res === 'ok' || r0.res === 'already'); }).length + ' assigned' : n + ' to assign') + '</span><span class="ta-grow"></span>' +
                (lock ? '' : '<a class="ta-lnk" data-all="' + gi + '">tick all ' + ticks.length + '</a> · <a class="ta-lnk" data-free="' + gi + '">only those without an agent</a> · <a class="ta-lnk" data-none="' + gi + '">none</a>') +
            '</div>' + agentBox +
            '<div class="ta-scroll"><table class="ta-tbl"><thead><tr><th></th><th>Trip</th><th>Date</th><th>Lorry</th><th>Bay</th><th>Priority</th><th class="num">Orders</th><th>Now on agent</th><th>Result</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
            '</div>';
    }
    function footHtml() {
        var pl = plan(), total = pl.reduce(function (s, p) { return s + p.send.length; }, 0);
        var left = 0;
        st.groups.forEach(function (g) { g.trips.forEach(function (t) { var s = rowState(g, t); if (!s.r.tick && !s.onTarget && s.others.length) left++; }); });
        if (st.busy) {
            var all = 0, done = 0;
            Object.keys(st.rows).forEach(function (k) { var r = st.rows[k]; if (r.sent) { all++; if (r.res && r.res !== 'run') done++; } });
            return '<div class="ta-prog"><span class="ta-pbar"><span style="width:' + (all ? Math.round(done * 100 / all) : 5) + '%"></span></span> ' + esc(st.step || 'working…') + ' · ' + done + ' of ' + all + '</div>';
        }
        if (st.ran) {
            var sum = tally();
            var fails = Object.keys(st.rows).filter(function (k) { return st.rows[k].res === 'fail'; }).length;
            var made = st.groups.filter(function (g) { return g.created; }), tgt = st.groups.map(targetOf).filter(Boolean);
            return '<div class="ta-sum ' + (fails ? 'warn' : 'good') + '"><i class="fas ' + (fails ? 'fa-exclamation-triangle' : 'fa-check-circle') + '"></i> ' +
                (made.length ? made.map(function (g) { return 'Agent <b>' + esc(g.created.name) + '</b> created'; }).join(' · ') + ' · ' : '') +
                '<b>' + (sum.ok || 0) + '</b> trip' + (sum.ok === 1 ? '' : 's') + ' assigned' + (sum.already ? ' · ' + sum.already + ' already on it' : '') + (fails ? ' · <b>' + fails + '</b> failed' : '') + '</div>' +
                '<span class="ta-grow"></span>' +
                (fails ? '<button class="ta-b light" data-act="retry"><i class="fas fa-redo"></i> Retry the ' + fails + ' failed</button>' : '') +
                (tgt.length === 1 ? '<button class="ta-b light" data-act="openAgent"><i class="fas fa-external-link-alt"></i> Open the agent</button>' +
                    '<button class="ta-b" data-act="openStart"><i class="fas fa-play"></i> Open &amp; start…</button>' : '<button class="ta-b light" data-act="openAgent"><i class="fas fa-external-link-alt"></i> Shipping Agents</button>') +
                '<button class="ta-b light" data-act="close">Close</button>';
        }
        var words = pl.filter(function (p) { return p.send.length; }).map(function (p) {
            var g = p.g;
            return g.mode === 'new' ? 'create <b>' + esc(g.name || '(no name)') + '</b> and assign ' + p.send.length : 'add ' + p.send.length + ' to <b>' + esc((cache.agents.find(function (a) { return a.id === String(g.agentId); }) || {}).name || 'the chosen agent') + '</b>';
        });
        var bad = pl.some(function (p) { return p.send.length && (p.g.mode === 'new' ? !String(p.g.name || '').trim() : !p.g.agentId); });
        return '<div class="ta-plan">' + (st.loading ? '<i class="fas fa-circle-notch fa-spin"></i> Reading the active agents…'
                : total ? '<i class="fas fa-route"></i> Will ' + words.join('; ') + (left ? ' · <span class="ta-amber">' + left + ' left out (already on another agent)</span>' : '')
                : '<i class="fas fa-info-circle"></i> Nothing to assign — tick the trips to hand to the agent.') + '</div>' +
            '<span class="ta-grow"></span><button class="ta-b light" data-act="close">Cancel</button>' +
            '<button class="ta-b" data-act="run"' + (!total || bad || st.loading ? ' disabled' : '') + '><i class="fas fa-robot"></i> ' +
                (!total ? 'Assign' : (pl.some(function (p) { return p.send.length && p.g.mode === 'new'; }) ? 'Create agent &amp; assign ' : 'Assign ') + total + ' trip' + (total === 1 ? '' : 's')) + '</button>';
    }
    function setHtml() {
        var s = settings(), lock = st.busy || st.ran;
        return '<details class="ta-set"' + (s.open ? ' open' : '') + '><summary><i class="fas fa-sliders-h"></i> New agent settings <span class="ta-dim">' + s.caps.length + ' capabilities · every ' + s.interval + ' s · ' + s.retries + ' retries</span></summary>' +
            '<div class="ta-caps">' + CAPS.map(function (c) {
                return '<label class="ta-cap' + (s.caps.indexOf(c[0]) >= 0 ? ' on' : '') + '"><input type="checkbox" class="ta-capck" value="' + c[0] + '"' + (s.caps.indexOf(c[0]) >= 0 ? ' checked' : '') + (lock ? ' disabled' : '') + '><i class="fas ' + c[2] + '"></i> ' + c[1] + '</label>';
            }).join('') + '</div>' +
            '<div class="ta-nums"><label>Check every <input type="number" class="ta-int" min="10" max="3600" value="' + s.interval + '"' + (lock ? ' disabled' : '') + '> s</label>' +
            '<label>Max retries <input type="number" class="ta-ret" min="1" max="10" value="' + s.retries + '"' + (lock ? ' disabled' : '') + '></label>' +
            '<span class="ta-dim">Kept on this PC. The agent is created idle — start it on the Shipping Agents page.</span></div></details>';
    }
    var drawing = false;
    function render() {
        if (drawing) return;      // a blur fired while the old markup is being replaced must not draw again inside it
        drawing = true;
        try { draw(); } finally { drawing = false; }
    }
    function draw() {
        var dlg = document.getElementById('ta-dlg');
        if (!dlg) {
            dlg = document.createElement('div'); dlg.id = 'ta-dlg'; dlg.className = 'ta-back';
            document.body.appendChild(dlg);
            dlg.addEventListener('click', onClick);
            dlg.addEventListener('change', onChange);
            dlg.addEventListener('input', onInput);
            dlg.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('ta-set')) saveSettings(); }, true);
            document.addEventListener('keydown', onKey, true);
        }
        dlg.style.display = '';
        var scroll = dlg.querySelector('.ta-body'), top = scroll ? scroll.scrollTop : 0;
        var dates = st.trips.map(function (t) { return t.date; }).filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort();
        dlg.innerHTML = '<div class="ta-box" role="dialog" aria-label="Auto agent">' +
            '<div class="ta-head"><div class="ta-ico"><i class="fas fa-robot"></i></div><div><div class="ta-title">Auto agent for the trips shown</div>' +
                '<div class="ta-subt">' + st.trips.length + ' trip' + (st.trips.length === 1 ? '' : 's') + ' · ' + esc(dates.join(', ') || 'no date') + ' · ' + st.groups.map(function (g) { return esc(g.inst); }).join(' + ') +
                (st.groups.length > 1 ? ' — one agent per instance' : '') + '</div></div><span class="ta-grow"></span>' +
                '<button class="ta-x" data-act="close" title="Close (Esc)">&times;</button></div>' +
            '<div class="ta-body">' + (st.err ? '<div class="ta-err"><i class="fas fa-exclamation-triangle"></i> ' + esc(st.err) + '</div>' : '') +
                st.groups.map(groupHtml).join('') + setHtml() + '</div>' +
            '<div class="ta-foot">' + footHtml() + '</div></div>';
        var nb = dlg.querySelector('.ta-body'); if (nb) nb.scrollTop = top;
    }
    function repaintFoot() { var f = document.querySelector('#ta-dlg .ta-foot'); if (f) f.innerHTML = footHtml(); }

    function onClick(e) {
        if (e.target.id === 'ta-dlg' && !st.busy) { close(); return; }
        var a = e.target.closest('[data-act], [data-all], [data-free], [data-none], [data-trip]');
        if (!a) return;
        if (a.dataset.trip) {
            var t = st.trips.find(function (x) { return keyOf(x) === a.dataset.trip; });
            if (t && typeof window.openTripDetails === 'function') window.openTripDetails(t.id, t.date, t.lorry, t.inst, t.bay, t.prio);
            return;
        }
        var gi = a.dataset.all || a.dataset.free || a.dataset.none;
        if (gi != null) {
            var g = st.groups[+gi];
            g.trips.forEach(function (t2) {
                var r = st.rows[keyOf(t2)]; if (!r) return;
                r.tick = a.dataset.all != null ? true : a.dataset.free != null ? !(cache.map[keyOf(t2)] || []).length : false;
            });
            render(); return;
        }
        var act = a.dataset.act;
        if (act === 'close') close();
        else if (act === 'run') run();
        else if (act === 'retry') retry();
        else if (act === 'openAgent') openAgent(false);
        else if (act === 'openStart') openAgent(true);
    }
    function onChange(e) {
        var el = e.target;
        if (el.classList.contains('ta-tick')) { var r = st.rows[el.dataset.k]; if (r) r.tick = el.checked; render(); return; }
        if (el.type === 'radio' && el.dataset.gi != null) {
            var g = st.groups[+el.dataset.gi]; g.mode = el.value;
            if (g.mode === 'existing' && !g.agentId) { var first = cache.agents.find(function (a) { return !a.inst || a.inst === g.inst; }); if (first) g.agentId = first.id; }
            render(); return;
        }
        if (el.classList.contains('ta-agent')) { st.groups[+el.dataset.gi].agentId = el.value; render(); return; }
        if (el.classList.contains('ta-capck') || el.classList.contains('ta-int') || el.classList.contains('ta-ret')) {
            saveSettings();
            var s2 = settings(), sum = document.querySelector('#ta-dlg .ta-set summary .ta-dim'), lab = el.closest('.ta-cap');
            if (lab) lab.classList.toggle('on', el.checked);
            if (sum) sum.textContent = s2.caps.length + ' capabilities · every ' + s2.interval + ' s · ' + s2.retries + ' retries';
        }
    }
    function onInput(e) {
        var el = e.target;
        if (el.classList.contains('ta-name')) { st.groups[+el.dataset.gi].name = el.value.slice(0, 100); repaintFoot(); }
    }
    function saveSettings() {
        var dlg = document.getElementById('ta-dlg'); if (!dlg) return;
        var caps = Array.from(dlg.querySelectorAll('.ta-capck')).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
        var det = dlg.querySelector('.ta-set');
        ls(KEY, {
            caps: caps.length ? caps : ['MONITOR'],
            interval: Math.min(3600, Math.max(10, +(dlg.querySelector('.ta-int') || {}).value || 60)),
            retries: Math.min(10, Math.max(1, +(dlg.querySelector('.ta-ret') || {}).value || 3)),
            open: !!(det && det.open)
        });
    }

    // ─── create + assign ───────────────────────────────────────────────────────
    function assignOne(g, t) {
        var r = st.rows[keyOf(t)];
        r.res = 'run'; r.msg = ''; render();
        return post('agents/' + encodeURIComponent(targetOf(g)) + '/trips', { tripId: t.id, tripName: 'Trip ' + t.id, instanceName: g.inst }).then(function (resp) {
            var o = okOf(resp);
            if (o.ok) r.res = 'ok';
            else if (/already assigned/i.test(o.msg)) r.res = 'already';
            else { r.res = 'fail'; r.msg = o.msg; }
            if (r.res !== 'fail') {
                var k = keyOf(t), list = cache.map[k] = cache.map[k] || [], id = String(targetOf(g));
                if (!list.some(function (a) { return a.id === id; })) list.push({ id: id, name: g.created ? g.created.name : ((cache.agents.find(function (a) { return a.id === id; }) || {}).name || 'Agent ' + id), status: 'PENDING' });
            }
        }).catch(function (e) { r.res = 'fail'; r.msg = e.message || String(e); }).then(function () { render(); });
    }
    function createAgent(g) {
        if (g.mode !== 'new' || g.created) return Promise.resolve(true);
        var s = settings(), name = String(g.name || '').trim().slice(0, 100), list = g.trips.filter(function (t) { return st.rows[keyOf(t)].sent; });
        st.step = 'creating ' + name; render();
        var body = {
            name: name,
            description: ('Made by Auto agent in Trip Management by ' + user() + ' for ' + list.length + ' trip' + (list.length === 1 ? '' : 's') + ': ' + list.map(function (t) { return t.id; }).join(', ')).slice(0, 500),
            instanceName: g.inst, capabilities: s.caps.join(','), checkIntervalSeconds: s.interval, maxRetries: s.retries, createdBy: user()
        };
        return post('agents/create', body).then(function (resp) {
            var o = okOf(resp), id = resp && (resp.agentId || resp.AGENTID || resp.agent_id);
            if (!o.ok || !id) throw new Error(o.ok ? 'APEX did not return the new agent id' : o.msg);
            g.created = { id: String(id), name: name };
            cache.agents.unshift({ id: String(id), name: name, inst: g.inst, status: 'IDLE', agentStatus: 'ACTIVE', trips: 0 });
            return true;
        }).catch(function (e) {
            list.forEach(function (t) { var r = st.rows[keyOf(t)]; r.res = 'fail'; r.msg = 'Agent not created: ' + (e.message || e); });
            return false;
        });
    }
    function exec(perGroup) {
        st.busy = true; st.t0 = Date.now(); render();
        var chain = Promise.resolve();
        perGroup.forEach(function (p) {
            if (!p.send.length) return;
            chain = chain.then(function () {
                p.send.forEach(function (t) { var r = st.rows[keyOf(t)]; r.sent = true; r.res = ''; r.msg = ''; });
                return createAgent(p.g).then(function (ok) {
                    if (!ok) return;
                    st.step = 'assigning to ' + (p.g.created ? p.g.created.name : (cache.agents.find(function (a) { return a.id === String(p.g.agentId); }) || {}).name || 'the agent');
                    return pool(p.send, POOL, function (t) { return assignOne(p.g, t); });
                });
            });
        });
        return chain.then(function () {
            st.busy = false; st.ran = true; st.step = ''; st.sum = tally();
            var fails = Object.keys(st.rows).filter(function (k) { return st.rows[k].res === 'fail'; }).length;
            var made = st.groups.filter(function (g) { return g.created; });
            note(made.length ? 'Agent ' + made.map(function (g) { return '"' + g.created.name + '"'; }).join(', ') + ' created · ' + st.sum.ok + ' trip(s) assigned' + (fails ? ' · ' + fails + ' failed' : '')
                : st.sum.ok + ' trip(s) assigned' + (fails ? ' · ' + fails + ' failed' : ''), fails ? 'warning' : 'success');
            try {
                if (window.WMSActivity && WMSActivity.track) WMSActivity.track('action', {
                    target: 'auto_agent', entity_type: 'agent', entity_id: st.groups.map(targetOf).filter(Boolean).join(','), dur_ms: Date.now() - st.t0,
                    meta: { trips: Object.keys(st.rows).filter(function (k) { return st.rows[k].sent; }).length, assigned: st.sum.ok, already: st.sum.already, failed: fails, created: made.length }
                });
            } catch (e) { /* logging is best effort */ }
            cache.at = Date.now();
            if (window._saAgentsLoaded && typeof window.saRefreshDashboard === 'function') window.saRefreshDashboard().catch(function () {});
            var d = document.getElementById('ta-dlg'); if (d) d.style.display = '';
            render(); paintHeader(st.tabId); paintCards(st.tabId);
        });
    }
    function run() {
        if (st.busy) return;
        var pl = plan().filter(function (p) { return p.send.length; });
        if (!pl.length) return;
        if (pl.some(function (p) { return p.g.mode === 'new' ? !String(p.g.name || '').trim() : !p.g.agentId; })) { note('Name the new agent or choose one.', 'warning'); return; }
        saveSettings();
        exec(pl);
    }
    function retry() {
        if (st.busy) return;
        var pl = st.groups.map(function (g) { return { g: g, send: g.trips.filter(function (t) { return st.rows[keyOf(t)].res === 'fail'; }) }; })
            .filter(function (p) { return p.send.length; });
        exec(pl);
    }

    // ─── open the agent on the Shipping Agents page ────────────────────────────
    function openAgent(start) {
        var ids = st.groups.map(targetOf).filter(Boolean), id = ids.length === 1 ? String(ids[0]) : '';
        var g = st.groups.find(function (x) { return String(targetOf(x)) === id; });
        st.ran = false; var dlg = document.getElementById('ta-dlg'); if (dlg) dlg.remove();
        document.removeEventListener('keydown', onKey, true);
        if (typeof window.navigateToPage === 'function') window.navigateToPage('shipping-agents');
        if (!id) return;
        var t0 = Date.now();
        (function wait() {
            if (typeof window.saSelectAgent !== 'function' || (!window._saAgentsLoaded && Date.now() - t0 < 15000)) { setTimeout(wait, 250); return; }
            var find = function () { return (window._saAgents || []).find(function (a) { return String(a.ID) === id; }); };
            var p = find() ? Promise.resolve() : (typeof window.saRefreshDashboard === 'function' ? window.saRefreshDashboard() : Promise.resolve());
            p.catch(function () {}).then(function () {
                var a = find() || {
                    ID: id, NAME: g ? (g.created ? g.created.name : (cache.agents.find(function (x) { return x.id === id; }) || {}).name) : 'Agent ' + id,
                    INSTANCE_NAME: g ? g.inst : '', STATUS: 'IDLE', AGENT_STATUS: 'ACTIVE', CHECK_INTERVAL_SECONDS: settings().interval, MAX_RETRIES: settings().retries, CREATED_DATE: new Date().toISOString()
                };
                return window.saSelectAgent(a);
            }).then(function () {
                if (start && typeof window.saStartAgent === 'function') window.saStartAgent();
            }).catch(function (e) { note('Could not open the agent: ' + (e.message || e), 'error'); });
        })();
    }

    // ─── wiring ────────────────────────────────────────────────────────────────
    function scan(root) {
        if (!root.querySelectorAll) return;
        Array.from(root.querySelectorAll('[id^="trips-count-"]')).forEach(function (el) { addButton(el.id.replace(/^trips-count-/, '')); });
        if (root.id && /^trips-count-/.test(root.id)) addButton(root.id.replace(/^trips-count-/, ''));
    }
    var AA = window.wmsAutoAgent = {
        open: open, close: close, refresh: function (tabId, force) { return refresh(tabId || st.tabId, force); },
        state: function () { return { tabId: st.tabId, busy: st.busy, ran: st.ran, groups: st.groups, rows: st.rows, sum: st.sum, cache: cache, trips: st.trips }; },
        shownTrips: shownTrips
    };
    document.addEventListener('DOMContentLoaded', function () {
        var hostEl = document.getElementById('trip-tab-content') || document.body;
        scan(hostEl);
        if (!window.MutationObserver) return;
        new MutationObserver(function (muts) {
            muts.forEach(function (m) { Array.from(m.addedNodes).forEach(function (n) { if (n.nodeType === 1) scan(n); }); });
        }).observe(hostEl, { childList: true, subtree: true });
    });
})();
