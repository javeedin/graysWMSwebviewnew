// ============================================================================
// Agent Flow — Monitor, Needs you, Schedules, Templates (window.AFM)
// ============================================================================
//   Monitor     every run of every PC (WMS_AI_FLOW_RUNS) + the live ones on this PC: KPIs, runs per day by status,
//               health per flow (last 20 runs as dots), the runs list; a run opens a drawer with its steps (time bars,
//               roads taken, agent tool calls), variables, people steps, and Retry / Run again / Stop / Show on canvas
//   Needs you   open people steps of every PC: approve / reject, fill the form, edit and approve a draft
//   Schedules   which PC runs the schedules (lease), this PC on / off, every scheduled flow with its next run
//   Templates   starter flows
// ============================================================================
(function () {
    'use strict';
    var C = window.AFC, E = window.AFE, H = window.AFH, S = window.AFS, R = window.AFR, U = window.AFU, esc = U.esc;
    var AFM = window.AFM = { m: { days: 7, flow: '', status: '', trigger: '', q: '', runs: [], sort: 'started', dir: -1 }, openTasks: [] };
    var COLORS = { OK: '#22c55e', FAILED: '#ef4444', WAITING: '#f59e0b', RUNNING: '#8b5cf6', CANCELLED: '#94a3b8', INTERRUPTED: '#fb923c', SKIPPED: '#cbd5e1' };

    AFM.show = function (v) {
        if (v === 'monitor') AFM.monitor();
        else if (v === 'tasks') AFM.tasks();
        else if (v === 'sched') AFM.sched();
        else if (v === 'tpl') AFM.templates();
    };
    AFM.filterFlow = function (key) { AFM.m.flow = key; AFM.monitor(); };
    function liveRuns() { return Object.keys(R.live).map(function (k) { return R.live[k]; }); }
    function liveRow(r) { return { key: r.key, flowKey: r.flowKey, flowName: r.flowName, trigger: r.trigger, status: r.status, steps: r.steps, started: E.stamp(r.startedAt), ms: r.done ? r.ms : Date.now() - r.startedAt.getTime(), pc: H.pc(), hb: E.stamp(new Date()), error: (r.result && r.result.error) || '', cost: r.cost || 0, by: H.user(), live: true, recorded: r.recorded }; }

    // ── badges ──────────────────────────────────────────────────────────────
    AFM.badges = function () {
        var running = liveRuns().filter(function (r) { return !r.done; }).length;
        var b = U.$('#b-running'); if (b) { b.textContent = running; b.classList.toggle('hidden', !running); }
        var local = R.waitingTasks().filter(function (x) { return !x.run.recorded; }).length, n = AFM.openTasks.length + local;
        var t = U.$('#b-tasks'); if (t) { t.textContent = n; t.classList.toggle('hidden', !n); }
    };
    AFM.pollTasks = function () {
        if (!H.hasHost()) return Promise.resolve();
        return S.ensure().then(function () { return S.tasks.list({ open: true }); }).then(function (ts) { AFM.openTasks = ts; AFM.badges(); if (AF_view() === 'tasks') AFM.tasks(true); }).catch(function () { });
    };
    function AF_view() { return window.AF && window.AF.current; }
    setInterval(AFM.pollTasks, 30000); setTimeout(AFM.pollTasks, 3000);

    // ── Monitor ─────────────────────────────────────────────────────────────
    AFM.monitor = function (quiet) {
        var box = U.$('#mon'), m = AFM.m;
        if (!quiet) box.innerHTML = head() + '<div class="empty"><i class="fas fa-circle-notch fa-spin"></i> Reading the runs…</div>';
        if (!H.hasHost()) { box.innerHTML = head() + '<div class="note-err">The monitor reads the run history from APEX — open Agent Flow inside the Gray\'s WMS app.</div>'; wireHead(); return; }
        S.ensure().then(function () { return S.runs.list({ days: m.days, flow: m.flow, max: 1000 }); }).then(function (rows) {
            var live = liveRuns().filter(function (r) { return !m.flow || r.flowKey === m.flow; });
            var byKey = {}; rows.forEach(function (r) { byKey[r.key] = r; });
            live.forEach(function (r) { var lr = liveRow(r); if (byKey[r.key]) Object.assign(byKey[r.key], { status: lr.status, steps: lr.steps, ms: lr.ms, live: true }); else if (!r.recorded) rows.unshift(lr); });
            rows.forEach(function (r) { if ((r.status === 'RUNNING' || r.status === 'WAITING') && !r.live && r.status === 'RUNNING' && R.isStale(r.hb)) r.stale = true; });
            m.runs = rows; render();
        }).catch(function (e) { box.innerHTML = head() + '<div class="note-err">' + esc(e.message) + '</div>'; wireHead(); });
        clearInterval(AFM.monTimer);
        AFM.monTimer = setInterval(function () { if (AF_view() === 'monitor' && !document.querySelector('.drawer') && !document.hidden) AFM.monitor(true); }, 15000);
    };
    function head() {
        var m = AFM.m, flows = (window.AF && window.AF.flows) || [];
        return '<div class="page-h"><h1><i class="fas fa-chart-line"></i> Monitor</h1><div class="filters">' +
            '<select id="m-days">' + [[1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(function (o) { return '<option value="' + o[0] + '"' + (m.days === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
            '<select id="m-flow"><option value="">All flows</option>' + flows.map(function (f) { return '<option value="' + esc(f.key) + '"' + (m.flow === f.key ? ' selected' : '') + '>' + esc(f.name) + '</option>'; }).join('') + '</select>' +
            '<select id="m-trig"><option value="">Any trigger</option>' + ['MANUAL', 'SCHEDULE', 'SUBFLOW', 'RETRY'].map(function (t) { return '<option' + (m.trigger === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select>' +
            '<div class="search" style="min-width:200px;background:#fff"><i class="fas fa-magnifying-glass"></i><input id="m-q" placeholder="Search runs, errors, PCs" value="' + esc(m.q) + '"></div>' +
            '<button class="btn" id="m-ref"><i class="fas fa-rotate"></i> Refresh</button></div></div>';
    }
    function wireHead() {
        var m = AFM.m;
        U.$('#m-days').onchange = function (e) { m.days = +e.target.value; AFM.monitor(); };
        U.$('#m-flow').onchange = function (e) { m.flow = e.target.value; AFM.monitor(); };
        U.$('#m-trig').onchange = function (e) { m.trigger = e.target.value; render(); };
        U.$('#m-q').oninput = U.debounce(function (e) { m.q = e.target.value; render(); }, 250);
        U.$('#m-ref').onclick = function () { AFM.monitor(); };
    }
    function filtered() {
        var m = AFM.m, q = m.q.toLowerCase();
        return m.runs.filter(function (r) { return (!m.status || r.status === m.status) && (!m.trigger || r.trigger === m.trigger) && (!q || (r.flowName + ' ' + r.error + ' ' + r.pc + ' ' + r.by + ' ' + r.key + ' ' + r.output).toLowerCase().indexOf(q) >= 0); });
    }
    function render() {
        var box = U.$('#mon'), m = AFM.m, all = m.runs.filter(function (r) { return (!m.trigger || r.trigger === m.trigger); });
        var count = function (st) { return all.filter(function (r) { return r.status === st; }).length; };
        var done = all.filter(function (r) { return r.status === 'OK' || r.status === 'FAILED'; }), ok = count('OK');
        var okMs = all.filter(function (r) { return r.status === 'OK' && r.ms != null; }).map(function (r) { return r.ms; });
        var avg = okMs.length ? okMs.reduce(function (a, b) { return a + b; }, 0) / okMs.length : null, cost = all.reduce(function (s, r) { return s + (r.cost || 0); }, 0);
        var running = all.filter(function (r) { return r.status === 'RUNNING' && !r.stale; }).length;
        var kpi = function (cls, label, icon, v, sub, st) { return '<div class="kpi ' + cls + (st !== undefined ? ' click' : '') + '"' + (st !== undefined ? ' data-st="' + st + '"' : '') + ' style="' + (m.status === st && st ? 'border-color:#7c3aed;box-shadow:0 0 0 3px rgba(124,58,237,.15)' : '') + '"><div class="l">' + U.icon(icon) + ' ' + label + '</div><div class="v">' + v + '</div><div class="s">' + (sub || '&nbsp;') + '</div></div>'; };
        box.innerHTML = head() +
            '<div class="kpis">' + kpi('', 'Runs', 'list', all.length, 'in the period', '') + kpi('ok', 'Succeeded', 'circle-check', done.length ? Math.round(ok / done.length * 100) + '%' : '—', ok + ' of ' + done.length + ' finished', 'OK') +
            kpi('err', 'Failed', 'circle-xmark', count('FAILED'), count('INTERRUPTED') ? count('INTERRUPTED') + ' interrupted' : '', 'FAILED') + kpi('warn', 'Waiting for a person', 'hand', count('WAITING'), 'answer in Needs you', 'WAITING') +
            kpi('run', 'Running now', 'circle-notch', running, liveRuns().filter(function (r) { return !r.done; }).length + ' on this PC', 'RUNNING') + kpi('', 'Average time', 'stopwatch', avg != null ? R.fmtMs(Math.round(avg)) : '—', 'of successful runs') +
            kpi('', 'AI cost', 'coins', '$' + cost.toFixed(cost < 10 ? 3 : 2), 'Claude, all runs') + '</div>' +
            '<div class="grid2"><div class="card"><div class="card-h"><i class="fas fa-chart-column" style="color:#7c3aed"></i> Runs ' + (m.days === 1 ? 'per hour' : 'per day') + '</div><div class="card-b chart-wrap">' + chart(all, m.days) + '</div></div>' +
            '<div class="card"><div class="card-h"><i class="fas fa-heart-pulse" style="color:#dc2626"></i> Flow health</div><div class="card-b" style="padding:0;max-height:260px;overflow:auto">' + health(all) + '</div></div></div>' +
            '<div class="card"><div class="card-h"><i class="fas fa-list" style="color:#2563eb"></i> Runs <span class="pill gray">' + filtered().length + '</span>' + (m.status ? '<span class="pill run">' + esc(m.status) + ' <a href="#" id="m-clr" style="color:inherit">×</a></span>' : '') + '<span class="sp"></span><span class="faint" style="font-weight:600;font-size:11px">refreshes every 15 s</span></div><div style="max-height:520px;overflow:auto">' + runsTable() + '</div></div>';
        wireHead();
        U.$$('[data-st]', box).forEach(function (k) { k.onclick = function () { var st = k.getAttribute('data-st'); m.status = m.status === st ? '' : st; render(); }; });
        var clr = U.$('#m-clr'); if (clr) clr.onclick = function (e) { e.preventDefault(); m.status = ''; render(); };
        U.$$('tr[data-run]', box).forEach(function (tr) { tr.onclick = function () { AFM.runDrawer(tr.getAttribute('data-run')); }; });
        U.$$('[data-hflow]', box).forEach(function (tr) { tr.onclick = function () { m.flow = tr.getAttribute('data-hflow'); AFM.monitor(); }; });
        U.$$('th[data-sort]', box).forEach(function (th) { th.onclick = function () { var k = th.getAttribute('data-sort'); if (m.sort === k) m.dir = -m.dir; else { m.sort = k; m.dir = -1; } render(); }; });
    }
    function chart(rows, days) {
        var buckets = [], now = new Date(), key, i, per = days === 1;
        var n = per ? 24 : Math.min(days, 31);
        for (i = n - 1; i >= 0; i--) { var d = new Date(now.getTime() - i * (per ? 3600000 : 86400000)); key = per ? E.stamp(d).slice(0, 13) : E.ymd(d); buckets.push({ key: key, label: per ? key.slice(11, 13) + 'h' : key.slice(8, 10) + '/' + key.slice(5, 7), c: {} }); }
        var idx = {}; buckets.forEach(function (b, j) { idx[b.key] = j; });
        rows.forEach(function (r) { var k = per ? String(r.started).slice(0, 13) : String(r.started).slice(0, 10); if (idx[k] != null) { var c = buckets[idx[k]].c; c[r.status] = (c[r.status] || 0) + 1; } });
        var max = Math.max(1, Math.max.apply(null, buckets.map(function (b) { return Object.keys(b.c).reduce(function (s, k) { return s + b.c[k]; }, 0); })));
        var W = 640, Hh = 170, pad = 24, bw = (W - pad * 2) / buckets.length, order = ['OK', 'FAILED', 'WAITING', 'RUNNING', 'INTERRUPTED', 'CANCELLED', 'SKIPPED'];
        var bars = buckets.map(function (b, j) {
            var y = Hh - 18, x = pad + j * bw + bw * 0.15, w = bw * 0.7, out = '', tot = 0;
            order.forEach(function (st) { var v = b.c[st] || 0; if (!v) return; var h = v / max * (Hh - 40); y -= h; tot += v; out += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" fill="' + COLORS[st] + '"><title>' + b.label + ': ' + v + ' ' + st + '</title></rect>'; });
            var show = buckets.length <= 16 || j % Math.ceil(buckets.length / 12) === 0;
            return out + (show ? '<text x="' + (x + w / 2) + '" y="' + (Hh - 4) + '" font-size="10" fill="#94a3b8" text-anchor="middle">' + b.label + '</text>' : '') + (tot ? '<text x="' + (x + w / 2) + '" y="' + (y - 3) + '" font-size="9.5" fill="#64748b" text-anchor="middle">' + tot + '</text>' : '');
        }).join('');
        var grid = [0.25, 0.5, 0.75, 1].map(function (f) { var y = Hh - 18 - f * (Hh - 40); return '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y + '" y2="' + y + '" stroke="#eef0f6"/><text x="' + (pad - 4) + '" y="' + (y + 3) + '" font-size="9" fill="#cbd5e1" text-anchor="end">' + Math.round(max * f) + '</text>'; }).join('');
        return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" preserveAspectRatio="none">' + grid + bars + '</svg><div class="legend">' + order.filter(function (st) { return rows.some(function (r) { return r.status === st; }); }).map(function (st) { return '<span><i style="background:' + COLORS[st] + '"></i>' + st.charAt(0) + st.slice(1).toLowerCase() + '</span>'; }).join('') + '</div>';
    }
    function health(rows) {
        var g = {}; rows.forEach(function (r) { (g[r.flowKey] = g[r.flowKey] || { name: r.flowName, runs: [] }).runs.push(r); });
        var flows = (window.AF && window.AF.flows) || [], fmap = {}; flows.forEach(function (f) { fmap[f.key] = f; });
        var keys = Object.keys(g).sort(function (a, b) { return g[b].runs.length - g[a].runs.length; });
        if (!keys.length) return '<div class="empty">No runs in this period.</div>';
        return '<table class="tbl"><thead><tr><th>Flow</th><th>Runs</th><th>OK</th><th>Last 20</th><th>Next</th></tr></thead><tbody>' + keys.map(function (k) {
            var rs = g[k].runs, fin = rs.filter(function (r) { return r.status === 'OK' || r.status === 'FAILED'; }), ok = rs.filter(function (r) { return r.status === 'OK'; }).length, f = fmap[k];
            var pct = fin.length ? Math.round(ok / fin.length * 100) : null;
            return '<tr class="click" data-hflow="' + esc(k) + '"><td><b>' + esc(g[k].name) + '</b></td><td class="num">' + rs.length + '</td><td><span class="pill ' + (pct == null ? 'gray' : pct >= 90 ? 'ok' : pct >= 60 ? 'warn' : 'err') + '">' + (pct == null ? '—' : pct + '%') + '</span></td><td><div class="dots">' + rs.slice(0, 20).reverse().map(function (r) { return '<i class="' + esc(r.status) + '" title="' + esc(r.started + ' · ' + r.status) + '"></i>'; }).join('') + '</div></td><td class="muted">' + (f && f.schedOn ? '<i class="fas fa-clock" style="color:#7c3aed"></i> ' + esc(U.when(f.nextRun)) : '') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    function runsTable() {
        var m = AFM.m, rows = filtered().slice();
        rows.sort(function (a, b) { var x = a[m.sort], y = b[m.sort]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * m.dir; });
        if (!rows.length) return '<div class="empty">No runs match.</div>';
        var th = function (k, l) { return '<th data-sort="' + k + '">' + l + (m.sort === k ? (m.dir < 0 ? ' ▾' : ' ▴') : '') + '</th>'; };
        return '<table class="tbl"><thead><tr>' + th('started', 'Started') + th('flowName', 'Flow') + th('status', 'Status') + th('trigger', 'Trigger') + th('ms', 'Time') + th('steps', 'Steps') + th('pc', 'PC / by') + th('cost', 'AI $') + '<th>Error / output</th></tr></thead><tbody>' +
            rows.slice(0, 500).map(function (r) {
                return '<tr class="click" data-run="' + esc(r.key) + '"><td style="white-space:nowrap">' + esc(U.when(r.started)) + ' <span class="faint">' + esc(U.ago(r.started)) + '</span></td><td><b>' + esc(r.flowName) + '</b></td><td>' + U.statusPill(r.stale ? 'INTERRUPTED' : r.status) + (r.live ? ' <span class="pill run" title="Running in this window">here</span>' : '') + '</td><td><span class="pill gray">' + esc(r.trigger) + '</span></td>' +
                    '<td class="num">' + (r.ms != null ? R.fmtMs(r.ms) : '') + '</td><td class="num">' + (r.steps || '') + '</td><td class="muted" style="white-space:nowrap">' + esc(String(r.pc || '').split(' ')[0]) + ' · ' + esc(r.by) + '</td><td class="num">' + (r.cost ? r.cost.toFixed(4) : '') + '</td>' +
                    '<td style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + (r.error ? '#b91c1c' : '#64748b') + '" title="' + esc(r.error || r.output) + '">' + esc(r.error || r.output || '') + '</td></tr>';
            }).join('') + '</tbody></table>';
    }

    // ── run drawer ──────────────────────────────────────────────────────────
    AFM.runDrawer = function (key) {
        U.$$('.drawer,.drawer-bg').forEach(function (x) { x.remove(); });
        var bg = document.createElement('div'); bg.className = 'drawer-bg'; var dr = document.createElement('div'); dr.className = 'drawer';
        dr.innerHTML = '<div class="db"><div class="empty"><i class="fas fa-circle-notch fa-spin"></i> Reading the run…</div></div>';
        document.body.appendChild(bg); document.body.appendChild(dr);
        var close = function () { bg.remove(); dr.remove(); document.removeEventListener('keydown', esck); };
        var esck = function (e) { if (e.key === 'Escape' && !document.querySelector('.modal-bg')) close(); };
        bg.onclick = close; document.addEventListener('keydown', esck);
        var live = R.live[key] || R.recent.filter(function (r) { return r.key === key; })[0];
        var load = live && !live.recorded ? Promise.resolve(null) : S.runs.get(key);
        load.then(function (meta) {
            if (!meta && live) meta = Object.assign(liveRow(live), { trace: live.trace && live.trace.length ? live.trace : live.liveTrace || [], state: { ctx: live.ctx, inputs: live.inputs } });
            if (!meta) { dr.innerHTML = '<div class="db"><div class="empty">Run not found.</div></div>'; return; }
            if (live && !live.done) { meta.status = live.status; meta.trace = (live.prior || []).concat(live.liveTrace || []); }
            drawRun(dr, meta, live, close);
        }).catch(function (e) { dr.innerHTML = '<div class="db"><div class="note-err">' + esc(e.message) + '</div></div>'; });
    };
    function drawRun(dr, meta, live, close) {
        var st = meta.stale ? 'INTERRUPTED' : meta.status, trace = meta.trace || [], maxMs = Math.max.apply(null, [1].concat(trace.map(function (s) { return s.ms || 0; })));
        var canRetry = ['FAILED', 'INTERRUPTED', 'CANCELLED'].indexOf(st) >= 0 || (st === 'RUNNING' && R.isStale(meta.hb) && !live);
        var running = (st === 'RUNNING' || st === 'WAITING') && !(meta.stale);
        var outVal = meta.state && meta.state.output !== undefined ? meta.state.output : (meta.output || undefined);
        if (live && live.result && live.result.output !== undefined) outVal = live.result.output;
        var tab = dr.getAttribute('data-tab') || (outVal !== undefined && st === 'OK' ? 'output' : 'steps');
        dr.setAttribute('data-tab', tab);
        dr.innerHTML = '<div class="dh"><h2>' + U.statusPill(st) + ' ' + esc(meta.flowName) + '<span style="flex:1"></span><button class="iconbtn" id="d-x"><i class="fas fa-xmark"></i></button></h2>' +
            '<div class="kv" style="grid-template-columns:90px 1fr 90px 1fr;font-size:12px"><span class="k">Started</span><span>' + esc(meta.started) + '</span><span class="k">Time</span><span>' + (meta.ms != null ? R.fmtMs(meta.ms) : '—') + ' · ' + (meta.steps || 0) + ' steps</span>' +
            '<span class="k">Trigger</span><span>' + esc(meta.trigger) + '</span><span class="k">PC / by</span><span>' + esc(meta.pc) + ' · ' + esc(meta.by) + '</span><span class="k">AI cost</span><span>$' + (meta.cost || 0).toFixed(4) + '</span><span class="k">Run</span><span class="faint">' + esc(meta.key) + '</span></div>' +
            (meta.error ? '<div class="note-err" style="margin:10px 0 0">' + esc(meta.error) + '</div>' : '') + (outVal !== undefined && !meta.error ? '<div class="info d-outline" style="margin:10px 0 0;cursor:pointer" title="See it formatted"><b>Output:</b> ' + esc(E.preview(outVal, 160)) + ' <a href="#" style="color:#6d28d9;font-weight:700;white-space:nowrap">formatted →</a></div>' : '') +
            '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">' + (meta.flowKey !== '(unsaved)' ? '<button class="btn" id="d-show"><i class="fas fa-diagram-project"></i> Show on the canvas</button>' : '') +
            (canRetry && meta.flowKey !== '(unsaved)' ? '<button class="btn pri" id="d-retry"><i class="fas fa-rotate-right"></i> Carry on from the failed step</button><button class="btn" id="d-again"><i class="fas fa-play"></i> Run again with the same inputs</button>' : '') +
            (running ? '<button class="btn stop" id="d-stop"><i class="fas fa-stop"></i> Stop</button>' : '') + (st === 'WAITING' ? '<button class="btn" id="d-task"><i class="fas fa-hand"></i> Answer</button>' : '') +
            '<button class="btn ghost" id="d-copy"><i class="fas fa-copy"></i> Copy</button></div></div>' +
            '<div class="ins-tabs" style="padding:0 14px">' + [['output', 'Output', 'file-lines'], ['steps', 'Steps', 'list-check'], ['vars', 'Variables', 'cube'], ['people', 'People', 'user-check']].concat(live ? [['log', 'Log', 'terminal']] : []).map(function (t) { return '<button data-tab="' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + U.icon(t[2]) + ' ' + t[1] + '</button>'; }).join('') + '</div><div class="db" id="d-body"></div>';
        var body = dr.querySelector('#d-body');
        var draw = function () {
            tab = dr.getAttribute('data-tab') || 'steps';
            U.$$('.ins-tabs button', dr).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
            body.classList.toggle('paper', tab === 'output');
            if (tab === 'output') {
                var vars = (meta.state && meta.state.ctx) || {}, names = Object.keys(vars).filter(function (k) { return k.charAt(0) !== '$' && vars[k] !== undefined; });
                body.innerHTML = '<div class="out-top"><b><i class="fas fa-flag-checkered"></i> Final output</b><span class="sp"></span>' + (outVal !== undefined || names.length ? '<button class="btn sm" id="d-ocopy"><i class="fas fa-copy"></i> Copy</button><button class="btn sm pri" id="d-obig"><i class="fas fa-up-right-and-down-left-from-center"></i> Open</button>' : '') + '</div>' +
                    (outVal !== undefined ? '<div class="out-doc">' + U.fmtValue(outVal) + '</div>' : '<div class="out-empty">This run has no final output' + (st === 'OK' ? ' — give the End node an output to see it here.' : '.') + '</div>') +
                    (names.length ? '<div class="out-steps-h">Variables at the end <span class="faint">(' + names.length + ')</span></div>' + names.map(function (k, i) { return '<details class="out-step" data-i="' + i + '"><summary><span class="ic" style="background:#64748b"><i class="fas fa-cube"></i></span><code>{' + esc(k) + '}</code><span class="pv">' + esc(E.preview(vars[k], 140)) + '</span></summary><div class="out-step-b"></div></details>'; }).join('') : '');
                U.wireLinks(body);
                U.$$('.out-step', body).forEach(function (det) { det.addEventListener('toggle', function () { var b2 = det.querySelector('.out-step-b'); if (det.open && !b2.innerHTML) b2.innerHTML = U.fmtValue(vars[names[+det.getAttribute('data-i')]]); }); });
                var steps = names.map(function (k) { return { title: k, name: k, icon: 'cube', color: '#64748b', value: vars[k] }; });
                var ob = body.querySelector('#d-obig'); if (ob) ob.onclick = function () { U.outputViewer({ title: meta.flowName, sub: meta.started + ' · ' + (meta.ms != null ? R.fmtMs(meta.ms) : '') + ' · run ' + meta.key, value: outVal, steps: steps }); };
                var oc = body.querySelector('#d-ocopy'); if (oc) oc.onclick = function () { var v = outVal !== undefined ? outVal : vars[names[0]]; U.copyRich(U.fmtValue(v), U.textValue(v)); };
            }
            else if (tab === 'steps') body.innerHTML = trace.length ? '<div class="steps">' + trace.map(function (s) {
                var t = C.TYPES[s.type] || {};
                return '<div class="s"><div class="ico ' + esc(s.status) + '"><i class="fas fa-' + ({ ok: 'check', failed: 'xmark', error: 'triangle-exclamation', skipped: 'forward', waiting: 'hand', running: 'circle-notch fa-spin' }[s.status] || 'circle') + '"></i></div><div style="min-width:0"><div class="t">' + (t.icon ? '<span style="color:' + t.color + '">' + U.icon(t.icon) + '</span> ' : '') + esc(s.title || s.node) + (s.branch && s.branch !== 'out' ? ' <span class="pill ' + (/^(true|approved|pass)$/.test(s.branch) ? 'ok' : /^(false|rejected|fail|error)$/.test(s.branch) ? 'err' : 'info') + '">→ ' + esc(branchLabel(meta, s)) + '</span>' : '') + (s.attempt > 1 ? ' <span class="pill warn">try ' + s.attempt + '</span>' : '') + '</div>' +
                    (s.err ? '<div class="o e">' + esc(s.err) + '</div>' : s.out ? '<div class="o">' + esc(s.out) + '</div>' : '') +
                    (s.sub && s.sub.length ? '<div class="sub">' + s.sub.map(function (x) { return (x.ok ? '✓ ' : '✗ ') + '<b>' + esc(x.tool) + '</b> ' + esc(x.input) + '<br><span class="faint">↳ ' + esc(x.out) + '</span>'; }).join('<br>') + '</div>' : '') + '</div>' +
                    '<div><div class="ms">' + (s.ms != null ? R.fmtMs(s.ms) : '') + ' <span class="faint">' + esc(String(s.at || '').slice(11)) + '</span></div><div class="bar"><i style="width:' + Math.max(2, Math.round((s.ms || 0) / maxMs * 100)) + '%"></i></div></div></div>';
            }).join('') + '</div>' : '<div class="empty">No steps recorded' + (running ? ' yet — the trace is saved when the run waits or ends.' : '.') + '</div>';
            else if (tab === 'vars') { var ctx = meta.state && meta.state.ctx; body.innerHTML = '<div class="fld"><label>Inputs</label><div class="out-box json">' + U.json((meta.state && meta.state.inputs) || {}) + '</div></div><div class="fld"><label>Variables at the end' + (st === 'WAITING' ? ' (when it started to wait)' : '') + '</label><div class="out-box json" style="max-height:none">' + (ctx ? U.json(ctx) : 'Not saved.') + '</div></div>'; }
            else if (tab === 'people') { body.innerHTML = '<div class="empty"><i class="fas fa-circle-notch fa-spin"></i></div>'; S.tasks.list({ run: meta.key, days: 365 }).then(function (ts) { body.innerHTML = ts.length ? '<table class="tbl"><thead><tr><th>Step</th><th>Status</th><th>By</th><th>When</th><th>Comment</th></tr></thead><tbody>' + ts.map(function (t) { return '<tr><td><b>' + esc(t.title) + '</b><br><span class="faint">' + esc(t.kind) + ' · ' + esc(t.nodeTitle) + '</span></td><td><span class="pill ' + (t.status === 'APPROVED' || t.status === 'SUBMITTED' ? 'ok' : t.status === 'OPEN' ? 'warn' : 'err') + '">' + esc(t.status) + '</span></td><td>' + esc(t.by) + '</td><td class="muted">' + esc(t.decided || t.created) + '</td><td>' + esc(t.comment) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="empty">No people steps in this run.</div>'; }).catch(function (e) { body.innerHTML = '<div class="note-err">' + esc(e.message) + '</div>'; }); }
            else if (tab === 'log' && live) body.innerHTML = '<div class="out-box" style="max-height:none;background:#0b1020">' + live.logs.map(function (l) { return esc(l.t + '  ' + l.text); }).join('\n') + '</div>';
        };
        U.$$('.ins-tabs button', dr).forEach(function (b) { b.onclick = function () { dr.setAttribute('data-tab', b.getAttribute('data-tab')); draw(); }; });
        var ol = dr.querySelector('.d-outline'); if (ol) ol.onclick = function (e) { e.preventDefault(); dr.setAttribute('data-tab', 'output'); draw(); };
        draw();
        dr.querySelector('#d-x').onclick = close;
        var b;
        if ((b = dr.querySelector('#d-show'))) b.onclick = function () { close(); window.AF.showStoredRun(meta); };
        if ((b = dr.querySelector('#d-retry'))) b.onclick = function () { R.retry(meta.key).then(function (run) { close(); U.toast('Carrying on from where it stopped…', 'ok'); window.AF.view('studio'); window.AF.open(meta.flowKey).then(function () { window.AF.watchRun(run); }); }).catch(function (e) { U.toast(e.message, 'err'); }); };
        if ((b = dr.querySelector('#d-again'))) b.onclick = function () { R.retry(meta.key, true).then(function (run) { close(); U.toast('Running again…', 'ok'); window.AF.view('studio'); window.AF.open(meta.flowKey).then(function () { window.AF.watchRun(run); }); }).catch(function (e) { U.toast(e.message, 'err'); }); };
        if ((b = dr.querySelector('#d-stop'))) b.onclick = function () { U.confirm('Stop this run?', 'Stop', 'stop').then(function (y) { if (y) R.cancel(meta.key).then(function (r) { U.toast(r.remote ? 'Stop sent — ' + r.remote + ' stops it within a minute.' : 'Stopped.', 'ok'); close(); AFM.monitor(true); }); }); };
        if ((b = dr.querySelector('#d-task'))) b.onclick = function () { close(); window.AF.view('tasks'); };
        if ((b = dr.querySelector('#d-copy'))) b.onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(JSON.stringify(meta, null, 2)); U.toast('Run details copied', 'ok', 1500); };
    }
    function branchLabel(meta, s) {
        var f = window.AF && window.AF.flow && window.AF.flow.key === meta.flowKey ? window.AF.flow : null, n = f && f.nodes.filter(function (x) { return x.id === s.node; })[0];
        if (!n) return s.branch === 'true' ? 'Yes' : s.branch === 'false' ? 'No' : s.branch;
        var p = C.ports(n).filter(function (x) { return x.id === s.branch; })[0]; return p ? p.label : s.branch;
    }

    // ── people steps ────────────────────────────────────────────────────────
    function mayAnswer(t) { var a = String(t.assignees || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean); return !a.length || a.indexOf(H.user().toUpperCase()) >= 0; }
    function taskBody(t, p) {
        p = p || {};
        var h = '<div class="msg">' + esc(t.message || p.message || '') + '</div>';
        if (!t.message && !p.message) h = '';
        if (p.show != null) h += '<div class="show">' + (Array.isArray(p.show) ? U.table(p.show, 100) : typeof p.show === 'object' ? '<div class="out-box json" style="border-radius:0">' + U.json(p.show) + '</div>' : '<div style="padding:8px 10px;white-space:pre-wrap;font-size:12.5px">' + esc(p.show) + '</div>') + '</div>';
        if (t.kind === 'INPUT') h += (p.form || []).map(function (f, i) {
            var id = 'tf-' + t.key + '-' + i, inp;
            if (f.type === 'textarea') inp = '<textarea class="inp" data-f="' + esc(f.key) + '" id="' + id + '" rows="3"></textarea>';
            else if (f.type === 'select') inp = '<select class="inp" data-f="' + esc(f.key) + '" id="' + id + '"><option value=""></option>' + String(f.options || '').split(',').map(function (o) { return '<option>' + esc(o.trim()) + '</option>'; }).join('') + '</select>';
            else if (f.type === 'bool') inp = '<select class="inp" data-f="' + esc(f.key) + '" id="' + id + '"><option value="true">Yes</option><option value="false">No</option></select>';
            else inp = '<input class="inp" data-f="' + esc(f.key) + '" id="' + id + '" type="' + (f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text') + '">';
            return '<div class="fld"><label for="' + id + '">' + esc(f.label || f.key) + (f.required ? ' <span class="req">*</span>' : '') + '</label>' + inp + '</div>';
        }).join('');
        if (t.kind === 'REVIEW') h += '<div class="fld"><label>Draft — edit it if needed</label><textarea class="inp" data-review="1" rows="9">' + esc(p.value || '') + '</textarea></div>';
        h += '<div class="fld"><label>Comment (optional)</label><input class="inp" data-comment="1" placeholder="' + (t.kind === 'APPROVAL' ? 'why you approve / reject' : 'a note for the log') + '"></div>';
        return h;
    }
    function collect(t, el, p) {
        var values = {}, missing = [];
        U.$$('[data-f]', el).forEach(function (x) { var f = (p.form || []).filter(function (y) { return y.key === x.getAttribute('data-f'); })[0] || {}; var v = x.value; if (f.type === 'number') v = v === '' ? null : +v; if (f.type === 'bool') v = v === 'true'; values[f.key] = v; if (f.required && (v === '' || v == null)) missing.push(f.label || f.key); });
        var rv = el.querySelector('[data-review]'); if (rv) values.text = rv.value;
        var c = el.querySelector('[data-comment]');
        return { values: values, comment: c ? c.value : '', missing: missing };
    }
    function answer(t, p, el, status, done) {
        var x = collect(t, el, p);
        if (status === 'SUBMITTED' && x.missing.length) { U.toast('Fill in: ' + x.missing.join(', '), 'warn'); return; }
        U.$$('button', el).forEach(function (b) { b.disabled = true; });
        R.answer(t.key, status, x.values, x.comment).then(function (r) {
            if (r.ok === false) U.toast(r.error, 'warn');
            else U.toast(r.how === 'here' ? 'Answered — the run carries on.' : r.how === 'resumed' ? 'Answered — the run carries on in this window.' : r.note || 'Answered.', 'ok');
            if (done) done(r); AFM.pollTasks();
        }).catch(function (e) { U.toast(e.message, 'err'); U.$$('button', el).forEach(function (b) { b.disabled = false; }); });
    }
    function footBtns(t) {
        var ok = mayAnswer(t), dis = ok ? '' : ' disabled title="Only ' + esc(t.assignees) + ' may answer"';
        if (t.kind === 'INPUT') return '<button class="btn" data-ans="REJECTED"' + dis + '>Cancel the run</button><button class="btn pri" data-ans="SUBMITTED"' + dis + '><i class="fas fa-paper-plane"></i> Submit</button>';
        return '<button class="btn stop" data-ans="REJECTED"' + dis + '><i class="fas fa-xmark"></i> Reject</button><button class="btn go" data-ans="APPROVED"' + dis + '><i class="fas fa-check"></i> ' + (t.kind === 'REVIEW' ? 'Approve the text' : 'Approve') + '</button>';
    }
    /** The dialog that opens at once when a run started here waits for a person. */
    AFM.taskDialog = function (t, run) {
        if (document.querySelector('.modal-bg[data-task="' + t.key + '"]')) return;
        var p = t.payload || {};
        var m = U.modal({ title: t.title || 'A person is needed', icon: { APPROVAL: 'user-check', INPUT: 'clipboard-question', REVIEW: 'user-pen' }[t.kind] || 'hand', cls: 'mid',
            body: '<div class="muted" style="font-size:12px;margin-bottom:6px"><b>' + esc(run ? run.flowName : t.flowName) + '</b> · ' + esc(t.nodeTitle || '') + ' — the run waits for an answer. You can also close this and answer later in <b>Needs you</b> (any PC).</div>' + taskBody(t, p) + (mayAnswer(t) ? '' : '<div class="note-err" style="margin:6px 0 0">Only ' + esc(t.assignees) + ' may answer this.</div>'),
            foot: footBtns(t), buttons: [{ label: 'Later' }] });
        m.el.setAttribute('data-task', t.key);
        AFM.dialogs[t.key] = m;
        U.$$('[data-ans]', m.el).forEach(function (b) { b.onclick = function () { answer(t, p, m.el, b.getAttribute('data-ans'), function () { m.close(); }); }; });
    };
    AFM.dialogs = {};
    /** A step answered somewhere else (Needs you, another PC, the time limit) closes its dialog here. */
    AFM.taskDone = function (key) { var m = AFM.dialogs[key]; if (m) { delete AFM.dialogs[key]; m.close(); } };
    AFM.tasks = function (quiet) {
        var box = U.$('#tasks');
        if (!quiet) box.innerHTML = '<div class="page-h"><h1><i class="fas fa-user-check"></i> Needs you</h1></div><div class="empty"><i class="fas fa-circle-notch fa-spin"></i></div>';
        if (!H.hasHost()) { box.innerHTML = '<div class="page-h"><h1><i class="fas fa-user-check"></i> Needs you</h1></div><div class="note-err">People steps are kept in APEX — open Agent Flow inside the Gray\'s WMS app.</div>'; return; }
        if (quiet && box.querySelector('textarea:focus,input:focus')) return;
        Promise.all([S.ensure().then(function () { return S.tasks.list({ open: true }); }), S.tasks.list({ days: 3 })]).then(function (x) {
            var open = x[0], recent = x[1].filter(function (t) { return t.status !== 'OPEN'; }).slice(0, 30);
            var local = R.waitingTasks().filter(function (w) { return !w.run.recorded; }).map(function (w) { return Object.assign({ local: true, flowName: w.run.flowName, created: E.stamp(new Date(w.run.waiting.since)) }, w.task); });
            AFM.openTasks = open; AFM.badges();
            var all = local.concat(open);
            box.innerHTML = '<div class="page-h"><h1><i class="fas fa-user-check"></i> Needs you <span class="pill ' + (all.length ? 'warn' : 'ok') + '">' + all.length + ' open</span></h1><button class="btn" id="t-ref"><i class="fas fa-rotate"></i> Refresh</button></div>' +
                (all.length ? '<div class="tasks">' + all.map(function (t) { return '<div class="task ' + esc(t.kind) + '" data-t="' + esc(t.key) + '"><div class="th"><h3>' + esc(t.title) + '</h3><div class="muted" style="font-size:11.5px"><b>' + esc(t.flowName) + '</b> · ' + esc(t.nodeTitle || '') + ' · waiting ' + esc(U.ago(t.created).replace(' ago', '')) + (t.due ? ' · ' + (new Date(String(t.due).replace(' ', 'T')) < new Date() ? '<span style="color:#b91c1c">overdue</span>' : 'until ' + esc(U.when(t.due))) : '') + (t.assignees ? ' · for ' + esc(t.assignees) : '') + (t.pc ? ' · from ' + esc(String(t.pc).split(' ')[0]) : '') + '</div></div><div class="tb"><div class="empty" style="padding:10px"><i class="fas fa-circle-notch fa-spin"></i></div></div><div class="tf"><button class="btn ghost sm" data-run="' + esc(t.run || '') + '"><i class="fas fa-diagram-project"></i> The run</button><span style="flex:1"></span>' + footBtns(t) + '</div></div>'; }).join('') + '</div>'
                    : '<div class="card"><div class="empty"><i class="fas fa-mug-hot big"></i>Nothing waits for a person right now.<br>Approval, Ask a person and Human review steps show up here — from every PC.</div></div>') +
                '<div class="card" style="margin-top:18px"><div class="card-h"><i class="fas fa-clock-rotate-left" style="color:#64748b"></i> Answered in the last 3 days</div><div style="max-height:320px;overflow:auto">' + (recent.length ? '<table class="tbl"><thead><tr><th>Step</th><th>Flow</th><th>Answer</th><th>By</th><th>When</th><th>Comment</th></tr></thead><tbody>' + recent.map(function (t) { return '<tr><td><b>' + esc(t.title) + '</b></td><td>' + esc(t.flowName) + '</td><td><span class="pill ' + (t.status === 'APPROVED' || t.status === 'SUBMITTED' ? 'ok' : 'err') + '">' + esc(t.status) + '</span></td><td>' + esc(t.by) + '</td><td class="muted">' + esc(t.decided) + '</td><td>' + esc(t.comment) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="empty">None.</div>') + '</div></div>';
            U.$('#t-ref').onclick = function () { AFM.tasks(); };
            all.forEach(function (t) {
                var card = box.querySelector('.task[data-t="' + t.key + '"]'); if (!card) return;
                var got = t.local ? Promise.resolve(t) : S.tasks.get(t.key);
                got.then(function (full) {
                    var p = full.payload || {};
                    card.querySelector('.tb').innerHTML = taskBody(t, p);
                    U.$$('[data-ans]', card).forEach(function (b) { b.onclick = function () { answer(t, p, card, b.getAttribute('data-ans'), function () { card.style.opacity = '.4'; setTimeout(function () { AFM.tasks(true); }, 600); }); }; });
                }).catch(function (e) { card.querySelector('.tb').innerHTML = '<div class="note-err">' + esc(e.message) + '</div>'; });
                var rb = card.querySelector('[data-run]'); if (rb) rb.onclick = function () { if (rb.getAttribute('data-run')) AFM.runDrawer(rb.getAttribute('data-run')); };
            });
        }).catch(function (e) { box.innerHTML = '<div class="page-h"><h1><i class="fas fa-user-check"></i> Needs you</h1></div><div class="note-err">' + esc(e.message) + '</div>'; });
    };

    // ── schedules ───────────────────────────────────────────────────────────
    AFM.sched = function () {
        var box = U.$('#sched'), st = R.sched.state, on = R.sched.enabled();
        var flows = ((window.AF && window.AF.flows) || []).slice().sort(function (a, b) { return (b.schedOn - a.schedOn) || String(a.nextRun || 'z').localeCompare(String(b.nextRun || 'z')); });
        box.innerHTML = '<div class="page-h"><h1><i class="fas fa-clock"></i> Schedules</h1><button class="btn" id="s-ref"><i class="fas fa-rotate"></i> Refresh</button></div>' +
            '<div class="card"><div class="card-b sched-card"><div class="sched-big"><i class="fas fa-' + (st.leader ? 'circle-play" style="color:#16a34a' : 'circle-pause" style="color:#94a3b8') + '"></i> ' + (st.leader ? 'This PC runs the schedules' : st.lease && st.lease.live ? 'Schedules run on ' + esc(st.lease.holder) : 'No PC is running the schedules right now') + '</div>' +
            '<div class="muted" style="font-size:12px;flex:1;min-width:280px;line-height:1.5">Scheduled flows run in an open Agent Flow window. One PC at a time holds the scheduler (it renews a 3-minute lease every 30 s); if that window closes, another open one takes over. People steps wait in <b>Needs you</b> on every PC.' + (st.last ? '<br>Last check ' + esc(st.last) : '') + (st.error ? '<br><span style="color:#b91c1c">' + esc(st.error) + '</span>' : '') + '</div>' +
            '<label class="toggle"><input type="checkbox" id="s-on"' + (on ? ' checked' : '') + '><span class="sw"></span>This PC may run schedules</label></div></div>' +
            (st.started.length ? '<div class="card"><div class="card-h"><i class="fas fa-play" style="color:#16a34a"></i> Started by this PC</div><div class="card-b" style="font-size:12px">' + st.started.slice(0, 8).map(function (x) { return '<div style="padding:2px 0;cursor:pointer" data-run="' + esc(x.run) + '">' + esc(x.at.slice(11)) + ' · <b>' + esc(x.flow) + '</b></div>'; }).join('') + '</div></div>' : '') +
            '<div class="card"><div class="card-h"><i class="fas fa-calendar-days" style="color:#7c3aed"></i> Flows<span class="sp"></span></div><div style="overflow:auto"><table class="tbl"><thead><tr><th>Flow</th><th>On</th><th>Schedule</th><th>Next run</th><th>Last run</th><th></th></tr></thead><tbody>' +
            (flows.length ? flows.map(function (f) {
                return '<tr><td><b>' + esc(f.name) + '</b><br><span class="faint">' + esc(f.key) + '</span></td><td><label class="toggle"><input type="checkbox" data-son="' + esc(f.key) + '"' + (f.schedOn ? ' checked' : '') + (f.sched ? '' : ' disabled') + '><span class="sw"></span></label></td>' +
                    '<td>' + (f.sched ? esc(E.sched.describe(f.sched)) : '<span class="faint">not scheduled</span>') + '</td><td>' + (f.schedOn ? esc(f.nextRun) + ' <span class="faint">' + esc(U.ago(f.nextRun)) + '</span>' : '') + '</td>' +
                    '<td>' + (f.lastRun ? U.statusPill(f.lastStatus) + ' <span class="faint">' + esc(U.ago(f.lastRun)) + '</span>' : '<span class="faint">never</span>') + '</td>' +
                    '<td style="white-space:nowrap"><button class="btn sm" data-sedit="' + esc(f.key) + '"><i class="fas fa-clock"></i> ' + (f.sched ? 'Edit' : 'Schedule') + '</button> <button class="btn sm" data-snow="' + esc(f.key) + '"><i class="fas fa-play"></i> Run now</button> <button class="btn sm ghost" data-sopen="' + esc(f.key) + '">Open</button></td></tr>';
            }).join('') : '<tr><td colspan="6"><div class="empty">No flows yet.</div></td></tr>') + '</tbody></table></div></div>';
        U.$('#s-ref').onclick = function () { window.AF.loadList().then(function () { R.sched.tick().then(AFM.sched); }); };
        U.$('#s-on').onchange = function (e) { R.sched.enable(e.target.checked); setTimeout(AFM.sched, 1500); };
        U.$$('[data-run]', box).forEach(function (d) { d.onclick = function () { AFM.runDrawer(d.getAttribute('data-run')); }; });
        U.$$('[data-sedit]', box).forEach(function (b) { b.onclick = function () { AFM.schedDialog(b.getAttribute('data-sedit')); }; });
        U.$$('[data-sopen]', box).forEach(function (b) { b.onclick = function () { window.AF.view('studio'); window.AF.open(b.getAttribute('data-sopen')); }; });
        U.$$('[data-snow]', box).forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-snow'), f = flows.filter(function (x) { return x.key === k; })[0]; R.loadFlow(k).then(function (fl) { var r = R.start(fl, { trigger: 'MANUAL', interactive: true, inputs: (f.sched && f.sched.inputs) || {} }); U.toast('“' + fl.name + '” started — follow it in the Monitor.', 'ok'); void r; }).catch(function (e) { U.toast(e.message, 'err'); }); }; });
        U.$$('[data-son]', box).forEach(function (c) { c.onchange = function () { var k = c.getAttribute('data-son'), f = flows.filter(function (x) { return x.key === k; })[0]; S.flows.setSched(k, f.sched, c.checked, c.checked ? E.sched.next(f.sched, new Date()) : null).then(function () { H.audit('flow_schedule_' + (c.checked ? 'on' : 'off'), k, { refId: k }); return window.AF.loadList(); }).then(AFM.sched).catch(function (e) { U.toast(e.message, 'err'); }); }; });
    };
    AFM.schedDialog = function (key, preset) {
        return Promise.all([S.flows.meta(key), R.loadFlow(key)]).then(function (x) {
            var meta = x[0], flow = x[1], s = E.clone(preset || meta.sched || { mode: 'daily', time: '07:00', days: [1, 2, 3, 4, 5], skipIfRunning: true, notifyFail: true });
            s.inputs = s.inputs || {}; if (s.skipIfRunning === undefined) s.skipIfRunning = true;
            var start = flow.nodes.filter(function (n) { return n.type === 'start'; })[0], inputs = (start && start.config.inputs) || [];
            var on = preset ? true : meta.schedOn || !meta.sched;
            var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            var m = U.modal({ title: 'Schedule “' + meta.name + '”', icon: 'clock', cls: 'mid', body: '<div id="sd"></div>', foot: '<label class="toggle"><input type="checkbox" id="sd-on"' + (on ? ' checked' : '') + '><span class="sw"></span>Schedule is on</label>',
                buttons: [{ label: 'Cancel' }, { label: 'Save schedule', cls: 'pri', icon: 'check', act: function (close, el) {
                    try { E.sched.next(s, new Date()); } catch (e) { U.toast(e.message, 'err'); return false; }
                    var enabled = el.querySelector('#sd-on').checked, next = enabled ? E.sched.next(s, new Date()) : null;
                    if (enabled && !next) { U.toast('This schedule never runs — check it.', 'err'); return false; }
                    S.flows.setSched(key, s, enabled, next).then(function () {
                        H.audit('flow_schedule', key + ' · ' + E.sched.describe(s) + (enabled ? '' : ' (off)'), { refId: key });
                        U.toast(enabled ? 'Scheduled: ' + E.sched.describe(s) + ' — next ' + E.stamp(next).slice(0, 16) : 'Schedule saved (off).', 'ok');
                        if (window.AF.flow && window.AF.flow.key === key) { window.AF.flow.sched = s; window.AF.flow.schedOn = enabled; window.AF.flow.nextRun = next ? E.stamp(next) : ''; window.AF.toolbar(); window.AF.renderInspector(); }
                        window.AF.loadList().then(function () { if (AF_view() === 'sched') AFM.sched(); }); R.sched.tick(); close();
                    }).catch(function (e) { U.toast(e.message, 'err'); });
                    return false;
                } }] });
            var el = m.el.querySelector('#sd');
            var draw = function () {
                var md = s.mode;
                var days = '<div class="days">' + [1, 2, 3, 4, 5, 6, 0].map(function (d) { var onD = (s.days || []).indexOf(d) >= 0; return '<label class="' + (onD ? 'on' : '') + '"><input type="checkbox" data-day="' + d + '"' + (onD ? ' checked' : '') + '>' + DOW[d] + '</label>'; }).join('') + '</div>';
                var up = ''; try { up = E.sched.upcoming(s, new Date(), 5).map(function (d) { return DOW[d.getDay()] + ' ' + E.stamp(d).slice(0, 16); }).join('<br>') || 'Never — check the settings.'; } catch (e) { up = '<span style="color:#b91c1c">' + esc(e.message) + '</span>'; }
                el.innerHTML = '<div class="modes">' + [['interval', 'Every N minutes'], ['hourly', 'Every hour'], ['daily', 'Daily / weekdays'], ['monthly', 'Monthly'], ['cron', 'Cron']].map(function (o) { return '<button data-mode="' + o[0] + '" class="' + (md === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>' +
                    (md === 'interval' ? '<div class="form-row"><label>Every</label><input class="inp" type="number" min="1" max="1440" data-s="every" value="' + esc(s.every || 30) + '" style="width:90px"> minutes</div><div class="form-row"><label>Only between</label><input class="inp" data-s="from" placeholder="07:00" value="' + esc(s.from || '') + '" style="width:80px"> and <input class="inp" data-s="to" placeholder="19:00" value="' + esc(s.to || '') + '" style="width:80px"> <span class="faint">(empty = all day)</span></div><div class="form-row"><label>On</label>' + days + '</div>' : '') +
                    (md === 'hourly' ? '<div class="form-row"><label>At minute</label><input class="inp" type="number" min="0" max="59" data-s="minute" value="' + esc(s.minute || 0) + '" style="width:90px"></div><div class="form-row"><label>Only between</label><input class="inp" data-s="from" placeholder="07:00" value="' + esc(s.from || '') + '" style="width:80px"> and <input class="inp" data-s="to" placeholder="19:00" value="' + esc(s.to || '') + '" style="width:80px"></div><div class="form-row"><label>On</label>' + days + '</div>' : '') +
                    (md === 'daily' ? '<div class="form-row"><label>At</label><input class="inp" type="time" data-s="time" value="' + esc(s.time || '07:00') + '" style="width:120px"></div><div class="form-row"><label>On</label>' + days + ' <span class="faint">(none = every day)</span></div>' : '') +
                    (md === 'monthly' ? '<div class="form-row"><label>On day</label><input class="inp" data-s="dom" value="' + esc(s.dom || '1') + '" style="width:80px"> <span class="faint">(1–31, or L for the last day)</span></div><div class="form-row"><label>At</label><input class="inp" type="time" data-s="time" value="' + esc(s.time || '07:00') + '" style="width:120px"></div>' : '') +
                    (md === 'cron' ? '<div class="form-row"><label>Cron</label><input class="inp" data-s="cron" value="' + esc(s.cron || '0 7 * * 1-5') + '" style="width:200px;font-family:Consolas,monospace"> <span class="faint">minute hour day month weekday</span></div>' : '') +
                    (inputs.length ? '<div style="font-size:11px;font-weight:800;color:#64748b;margin:14px 0 6px">INPUTS FOR SCHEDULED RUNS</div>' + inputs.map(function (i) { return '<div class="form-row"><label>' + esc(i.label || i.key) + '</label><input class="inp" data-in="' + esc(i.key) + '" value="' + esc(s.inputs[i.key] != null ? s.inputs[i.key] : i.default || '') + '" style="flex:1"></div>'; }).join('') : '') +
                    '<div style="display:flex;gap:18px;margin:12px 0"><label class="toggle"><input type="checkbox" data-sb="skipIfRunning"' + (s.skipIfRunning !== false ? ' checked' : '') + '><span class="sw"></span>Skip when the last run is still going</label><label class="toggle"><input type="checkbox" data-sb="notifyFail"' + (s.notifyFail ? ' checked' : '') + '><span class="sw"></span>Alert when it fails (Teams / e-mail)</label></div>' +
                    '<div class="upcoming"><b>Next runs</b> (' + esc(E.sched.describe(s)) + ')<br>' + up + '</div>';
                U.$$('[data-mode]', el).forEach(function (b) { b.onclick = function () { s.mode = b.getAttribute('data-mode'); draw(); }; });
                U.$$('[data-s]', el).forEach(function (i) { i.onchange = function () { var k = i.getAttribute('data-s'); s[k] = i.type === 'number' ? +i.value : i.value; draw(); }; });
                U.$$('[data-day]', el).forEach(function (c) { c.onchange = function () { var d = +c.getAttribute('data-day'); s.days = (s.days || []).filter(function (x) { return x !== d; }); if (c.checked) s.days.push(d); draw(); }; });
                U.$$('[data-in]', el).forEach(function (i) { i.oninput = function () { s.inputs[i.getAttribute('data-in')] = i.value; }; });
                U.$$('[data-sb]', el).forEach(function (c) { c.onchange = function () { s[c.getAttribute('data-sb')] = c.checked; }; });
            };
            draw();
        }).catch(function (e) { U.toast(e.message, 'err'); });
    };

    // ── templates ───────────────────────────────────────────────────────────
    AFM.templates = function () {
        var box = U.$('#tpl'), T = window.AF_TEMPLATES || [];
        box.innerHTML = '<div class="page-h"><h1><i class="fas fa-shapes"></i> Templates</h1><span class="muted" style="font-size:12px">Open one in the studio, change it, save it — nothing is saved until you do.</span><button class="btn ai" id="tp-ai"><i class="fas fa-wand-magic-sparkles"></i> Or describe your own</button></div>' +
            '<div class="tpls">' + T.map(function (t, i) { return '<div class="tpl" data-i="' + i + '"><div class="mini">' + U.miniFlow(t.def) + '</div><div class="tb"><h3><span style="color:' + t.color + '">' + U.icon(t.icon) + '</span> ' + esc(t.name) + '</h3><p>' + esc(t.desc) + '</p><div class="tags">' + (t.sched ? '<span class="pill info"><i class="fas fa-clock"></i> ' + esc(E.sched.describe(t.sched)) + '</span>' : '') + t.tags.map(function (g) { return '<span class="pill gray">' + esc(g) + '</span>'; }).join('') + '</div></div></div>'; }).join('') + '</div>' +
            '<div class="card" style="margin-top:18px"><div class="card-h"><i class="fas fa-circle-info" style="color:#2563eb"></i> Building blocks</div><div class="card-b" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px">' +
            C.GROUPS.filter(function (g) { return g.id !== 'canvas'; }).map(function (g) { return '<div><div style="font-weight:800;font-size:12px;margin-bottom:4px">' + U.icon(g.icon) + ' ' + esc(g.label) + '</div>' + Object.keys(C.TYPES).filter(function (k) { return C.TYPES[k].group === g.id; }).map(function (k) { var t = C.TYPES[k]; return '<div style="font-size:11.5px;color:#475569;margin:3px 0"><span style="color:' + t.color + '">' + U.icon(t.icon) + '</span> <b>' + esc(t.label) + '</b> — ' + esc(t.desc) + '</div>'; }).join('') + '</div>'; }).join('') + '</div></div>';
        U.$('#tp-ai').onclick = function () { window.AFAI.build(); };
        U.$$('.tpl', box).forEach(function (c) { c.onclick = function () { var t = T[+c.getAttribute('data-i')]; window.AF.guard().then(function (ok) { if (!ok) return; window.AF.newFlow(E.clone(t.def), { name: t.name, description: t.desc, sched: t.sched || null, tags: t.tags.join(', ') }); window.AF.view('studio'); U.toast('Template opened — set the e-mail addresses / SQL to yours, then Save' + (t.sched ? ' (the schedule is offered after saving)' : '') + '.', 'ok', 6000); }); }; });
    };
})();
