/* Fusion Academy · practice and reference views on top of academy-core.js (AC):
 *   #maps / #map-<id>       swimlane process maps — click a step for its tables, jobs, errors and lesson
 *   #trace / #trace-<id>    Follow a document: read-only SQL steps that hand keys to the next step and show where the
 *                           document stopped (example data outside the app)
 *   #clinic                 every exception of every lesson, searchable by the error text, with its check query
 *   #sims / #sim-<id>       simulators: average cost, standard cost, cycle count, item attributes, transfer pricing,
 *                           3PL stock reconciliation
 *   #cards #exam #glossary #landscape #team #tutor, and Present mode (slides from a lesson) */
(function () {
    'use strict';
    var A = window.ACADEMY, E = window.ACE, S = window.ACS, AC = window.AC, esc = E.esc, $ = AC.$;
    var P = AC.P();
    function hasDemo(t) { return (t.steps || []).some(function (s) { return s.demo && s.demo.length; }); }
    function head(eyebrow, title, lead) { return '<div class="eyebrow" style="color:var(--ink-3)">' + esc(eyebrow) + '</div><h1>' + esc(title) + '</h1>' + (lead ? '<p class="lead">' + lead + '</p>' : ''); }

    // ═══ process maps ═════════════════════════════════════════════
    AC.views.maps = function () { return AC.views.map(A.maps[0] && A.maps[0].id); };
    AC.views.map = function (id) {
        var m = A.maps.filter(function (x) { return x.id === id; })[0] || A.maps[0];
        if (!m) return head('Practise', 'Process maps') + '<div class="note">No maps loaded.</div>';
        var h = head('Practise', 'Process maps', 'End-to-end flows across the modules. Every box is a step you can open: the table it writes, the process that moves it on, the errors that stop it there, and the lesson that teaches it.') +
            '<div class="maplist">' + A.maps.map(function (x) { return '<a class="btn ' + (x.id === m.id ? '' : 'ghost') + ' sm" href="#map-' + x.id + '">' + esc(x.title) + '</a>'; }).join('') + '</div>' +
            '<div class="card pad-s" style="margin-bottom:12px"><b style="font-family:var(--f-sign)">' + esc(m.title) + '</b><p class="muted" style="margin:4px 0 0">' + E.inline(m.blurb || '') + '</p>' +
            (m.trace ? '<div class="row" style="margin-top:10px"><a class="btn sm" href="#trace-' + m.trace + '">' + AC.ico('trace', 13) + ' Follow one of your documents through it</a></div>' : '') + '</div>' +
            '<div class="swim">' + lanesSvg(m) + '</div><div class="mapdetail" id="map-detail"><div class="card"><p class="muted" style="margin:0">Click a step on the map.</p></div><div class="card"><h3>How to read it</h3><p class="muted" style="margin:4px 0 0">Lanes are the modules (who owns the step). Arrows are hand-offs; most hand-offs are a scheduled process or a status change. A red dot means the step has well-known exceptions — open it to see them.</p></div></div>';
        AC.after.push(function () { var first = m.steps[0]; if (first) mapDetail(m, first.id); });
        return h;
    };
    function lanesSvg(m) {
        var LH = 86, CW = 168, NW = 140, NH = 48, X0 = 132, cols = 0;
        m.steps.forEach(function (s) { cols = Math.max(cols, (s.col || 0) + 1); });
        var W = X0 + cols * CW + 20, H = m.lanes.length * LH + 10, pos = {};
        m.steps.forEach(function (s) { var li = m.lanes.indexOf(s.lane); pos[s.id] = { x: X0 + (s.col || 0) * CW + (CW - NW) / 2, y: 5 + li * LH + (LH - NH) / 2 }; });
        var svg = '<svg class="lanes" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(m.title) + '"><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--ink-3)"/></marker></defs>';
        m.lanes.forEach(function (ln, i) { svg += '<rect class="lane-bg' + (i % 2 ? ' alt' : '') + '" x="0" y="' + (5 + i * LH) + '" width="' + W + '" height="' + LH + '"/><text class="lane-t" x="14" y="' + (5 + i * LH + LH / 2 + 4) + '">' + esc(ln) + '</text>'; });
        var byId = {}; m.steps.forEach(function (s) { byId[s.id] = s; });
        /** a step of this lane sits between the two columns (a horizontal run there would cross it) */
        function blocked(lane, c1, c2) { return m.steps.some(function (s) { return s.lane === lane && (s.col || 0) > Math.min(c1, c2) && (s.col || 0) < Math.max(c1, c2); }); }
        (m.edges || []).forEach(function (e) {
            var a = pos[e[0]], b = pos[e[1]], sa = byId[e[0]], sb = byId[e[1]]; if (!a || !b) return;
            var d, lx = null;
            if (Math.abs(a.x - b.x) < 2) { var ay = a.y < b.y ? a.y + NH : a.y, by = a.y < b.y ? b.y : b.y + NH; d = 'M' + (a.x + NW / 2) + ' ' + ay + ' V' + by; }
            else if (b.x > a.x) {
                var sx = a.x + NW, sy = a.y + NH / 2, ex = b.x, ey = b.y + NH / 2, ca = sa.col || 0, cb = sb.col || 0;
                // run along the lane that is free between the two columns: the source lane (turn late) or the target lane (turn early)
                var turn = !blocked(sa.lane, ca, cb) ? ex - 14 : !blocked(sb.lane, ca, cb) ? sx + 14 : (sx + ex) / 2;
                d = 'M' + sx + ' ' + sy + ' H' + turn + ' V' + ey + ' H' + (ex - 2);
                lx = turn;
            }
            else { var sx2 = a.x + NW / 2, sy2 = a.y + NH, ex2 = b.x + NW / 2, ey2 = b.y + NH; d = 'M' + sx2 + ' ' + sy2 + ' V' + (Math.max(sy2, ey2) + 16) + ' H' + ex2 + ' V' + (ey2 + 2); }
            svg += '<path class="edge" d="' + d + '" marker-end="url(#arr)"/>';
            if (e[2]) { var tx = lx != null ? lx + 6 : a.x + NW / 2 + 6; svg += '<text class="lane-t" style="letter-spacing:0;text-transform:none;font-weight:600" x="' + tx + '" y="' + (a.y + NH / 2 + (b.y > a.y ? 16 : -8)) + '" text-anchor="start">' + esc(e[2]) + '</text>'; }
        });
        m.steps.forEach(function (s) {
            var p = pos[s.id], f = s.lesson && AC.find(s.lesson), tone = f ? f.course.tone : '';
            var words = String(s.label).split(' '), l1 = '', l2 = '';
            words.forEach(function (w) { if ((l1 + ' ' + w).trim().length <= 18 && !l2) l1 = (l1 + ' ' + w).trim(); else l2 = (l2 + ' ' + w).trim(); });
            if (l2.length > 20) l2 = l2.slice(0, 19) + '…';
            svg += '<g class="node ' + (tone ? 't-' + tone : '') + '" data-act="mapStep" data-m="' + m.id + '" data-s="' + s.id + '" tabindex="0" role="button" aria-label="' + esc(s.label) + '"><rect x="' + p.x + '" y="' + p.y + '" width="' + NW + '" height="' + NH + '" rx="8"/>' +
                '<text x="' + (p.x + NW / 2) + '" y="' + (p.y + (l2 ? 20 : 28)) + '" text-anchor="middle">' + esc(l1) + '</text>' + (l2 ? '<text x="' + (p.x + NW / 2) + '" y="' + (p.y + 36) + '" text-anchor="middle">' + esc(l2) + '</text>' : '') +
                ((s.errs || []).length ? '<circle class="er" cx="' + (p.x + NW - 8) + '" cy="' + (p.y + 8) + '" r="5"/>' : '') + '</g>';
        });
        return svg + '</svg>';
    }
    function mapDetail(m, sid) {
        var s = m.steps.filter(function (x) { return x.id === sid; })[0], box = $('map-detail'); if (!s || !box) return;
        Array.prototype.forEach.call(document.querySelectorAll('svg.lanes .node'), function (n) { n.classList.toggle('on', n.getAttribute('data-s') === sid); });
        var f = s.lesson && AC.find(s.lesson);
        box.innerHTML = '<div class="card ' + (f ? 't-' + f.course.tone : '') + '"><div class="eyebrow">' + esc(s.lane) + '</div><h3 style="margin:4px 0 8px">' + esc(s.label) + '</h3><p style="margin:0">' + E.inline(s.note || '') + '</p>' +
            ((s.tables || []).length ? '<h4 style="margin:14px 0 6px">Tables</h4><div class="chips">' + s.tables.map(function (t) { return '<button type="button" class="chip tbl" data-act="describe" data-t="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' : '') +
            ((s.jobs || []).length ? '<h4 style="margin:14px 0 6px">Moved on by</h4><div class="chips">' + s.jobs.map(function (t) { return '<span class="chip job">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
            (f ? '<div class="row" style="margin-top:14px"><a class="btn sm tone" href="#lesson-' + f.lesson.id + '">' + AC.ico('book', 13) + ' ' + esc(f.lesson.title) + '</a></div>' : '') + '</div>' +
            '<div class="card"><h3>What stops it here</h3>' + ((s.errs || []).length ? '<ul class="ul2">' + s.errs.map(function (e) { return '<li>' + E.inline(e) + '</li>'; }).join('') + '</ul>' : '<p class="muted" style="margin:4px 0 0">No well-known stoppers at this step.</p>') + '</div>';
    }
    AC.ACT.mapStep = function (el) { var m = A.maps.filter(function (x) { return x.id === el.getAttribute('data-m'); })[0]; if (m) mapDetail(m, el.getAttribute('data-s')); };
    document.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('svg.lanes .node')) { e.preventDefault(); AC.ACT.mapStep(e.target); } });

    // ═══ follow a document ════════════════════════════════════════
    AC.views.trace = function (id) {
        var t = A.traces.filter(function (x) { return x.id === id; })[0];
        if (!t) return head('Practise', 'Follow a document', 'Type one of your document numbers. Each step reads Fusion read-only and hands its keys to the next step, so you see the document walk through the tables — and exactly where it stopped.') +
            '<div class="grid3 sec">' + A.traces.map(function (x) { var f = x.steps[0] && x.steps[0].lesson && AC.find(x.steps[0].lesson); return '<a class="card ' + (f ? 't-' + f.course.tone : '') + '" href="#trace-' + x.id + '" style="text-decoration:none;color:var(--ink);display:grid;gap:6px"><span class="eyebrow">' + x.steps.length + ' steps</span><h3>' + esc(x.title) + '</h3><p class="muted" style="margin:0">' + E.inline(x.blurb) + '</p></a>'; }).join('') + '</div>';
        var st = AC.cache['tr:' + t.id];
        var params = (t.params || []).map(function (p) { return '<label class="f">' + esc(p.l) + '<input type="text" id="tp-' + p.n + '" value="' + esc((st && st.vars && st.vars[p.n]) || S.ls('trace.' + p.n, '') || '') + '" placeholder="' + esc(p.ph || '') + '"></label>'; }).join('');
        var h = '<div class="crumbs"><a href="#trace">Follow a document</a> › ' + esc(t.title) + '</div>' + head('Practise', t.title, E.inline(t.blurb)) +
            '<div class="card" style="margin-top:14px"><div class="row" style="align-items:flex-end">' + params + '<button type="button" class="btn" data-act="runTrace" data-id="' + t.id + '">' + AC.ico('play', 13) + ' Follow it on ' + esc(S.pod()) + '</button>' +
            (!AC.inApp && hasDemo(t) ? '<button type="button" class="btn ghost" data-act="demoTrace" data-id="' + t.id + '">Show with example data</button>' : '') + '</div>' +
            (!AC.inApp ? '<div class="note warn" style="margin-top:12px"><b>Live tracing runs inside the Gray\'s WMS app.</b> Here you can read every step and its SQL' + (hasDemo(t) ? ', or play it with example data' : '') + '.</div>' : '') + '</div>' +
            '<div id="tr-verdict" class="sec" hidden></div><div class="tl sec" id="tr-steps">' + t.steps.map(function (s, i) { return stepHtml(t, s, i, st && st.res[i]); }).join('') + '</div>';
        return h;
    };
    function stepHtml(t, s, i, r) {
        var f = s.lesson && AC.find(s.lesson), cls = r ? r.state : '';
        var lbl = { ok: (r && r.rows ? r.rows.length + ' row' + (r.rows.length === 1 ? '' : 's') : 'found'), stop: 'stops here', err: 'error', run: 'reading…', skip: 'not reached' }[cls] || 'waiting';
        return '<div class="tstep ' + cls + (f ? ' t-' + f.course.tone : '') + '" id="trs-' + i + '"><span class="tdot"></span><div class="tbody"><div class="th"><b>' + esc(s.name) + '</b><span class="st">' + lbl + '</span>' + (f ? '<a class="small" href="#lesson-' + f.lesson.id + '">' + esc(f.course.code) + ' · ' + esc(f.lesson.title) + '</a>' : '') + '</div>' +
            '<div class="muted small">' + E.inline(s.what || '') + '</div>' +
            (r && r.state === 'stop' ? '<div class="note warn" style="margin-top:6px">' + E.inline(s.hint || 'Nothing found at this step.') + '</div>' : '') +
            (r && r.state === 'err' ? '<div class="note bad" style="margin-top:6px">' + esc(r.error) + '</div>' : '') +
            (r && r.state === 'skip' ? '<div class="note" style="margin-top:6px">Not read — an earlier step found nothing to follow.</div>' : '') +
            '<div class="res" id="trg-' + i + '" style="padding:6px 0 0"></div>' +
            '<details style="margin-top:4px"><summary class="small muted" style="cursor:pointer">SQL of this step</summary><pre class="code" style="margin-top:6px">' + esc(r && r.sql || s.sql) + '</pre></details></div></div>';
    }
    function runTrace(t, demo) {
        var vars = {}, res = [], missing = [];
        (t.params || []).forEach(function (p) { var el = $('tp-' + p.n), v = el ? el.value.trim() : ''; if (!v) missing.push(p.l); vars[p.n] = v; S.lsSet('trace.' + p.n, v); });
        if (missing.length && !demo) { AC.toast('Fill in ' + missing.join(', ')); return; }
        var st = AC.cache['tr:' + t.id] = { vars: vars, res: res };
        var box = $('tr-steps'); box.innerHTML = t.steps.map(function (s, i) { return stepHtml(t, s, i, null); }).join('');
        $('tr-verdict').hidden = true;
        var stopAt = null;
        return t.steps.reduce(function (p, s, i) {
            return p.then(function () {
                var f = E.fill(s.sql, vars), r = { sql: f.sql };
                res[i] = r;
                if (f.empty.length || f.missing.length) { r.state = 'skip'; paint(i); return; }
                r.state = 'run'; paint(i);
                var job = demo ? Promise.resolve({ cols: s.demo && s.demo[0] ? Object.keys(s.demo[0]) : [], rows: (s.demo || []).map(function (x) { return Object.assign({}, x); }), ms: 0 }) : S.fusionSql(f.sql, s.max || 500);
                return job.then(function (x) {
                    r.rows = x.rows; r.cols = x.cols.length ? x.cols : (x.rows[0] ? Object.keys(x.rows[0]) : []); r.ms = x.ms;
                    r.state = x.rows.length ? 'ok' : 'stop';
                    if (!x.rows.length && !stopAt && !s.optional) stopAt = { i: i, s: s };
                    var got = E.collect(x.rows, s.outputs || []); Object.keys(got).forEach(function (k) { vars[k] = got[k]; });
                    paint(i, demo);
                }).catch(function (e) { r.state = 'err'; r.error = e.message || String(e); if (!stopAt) stopAt = { i: i, s: s, err: true }; paint(i); });
            });
        }, Promise.resolve()).then(function () {
            var v = $('tr-verdict'); v.hidden = false;
            var okN = res.filter(function (r) { return r && r.state === 'ok'; }).length;
            v.innerHTML = '<div class="verdict">' + (demo ? '<span class="pill warn">Example data</span> ' : '') + (stopAt ? '<b>' + (stopAt.err ? 'Stopped by an error at: ' : 'Your document stopped at: ') + esc(stopAt.s.name) + '</b><p style="margin:6px 0 0">' + E.inline(stopAt.err ? 'The query of this step failed on this pod — open its SQL, describe the tables and adjust the columns.' : stopAt.s.hint || '') + '</p>'
                : '<b>The document went all the way through.</b><p style="margin:6px 0 0">' + okN + ' of ' + t.steps.length + ' steps found data.</p>') + '</div>';
        });
        function paint(i, isDemo) {
            var el = $('trs-' + i); if (!el) return;
            var tmp = document.createElement('div'); tmp.innerHTML = stepHtml(t, t.steps[i], i, res[i]); el.replaceWith(tmp.firstChild);
            var r = res[i]; if (r && r.state === 'ok') AC.grid($('trg-' + i), r.cols, r.rows, { ms: isDemo ? null : r.ms, src: isDemo ? 'example data' : S.pod() });
        }
    }
    AC.ACT.runTrace = function (el) { var t = A.traces.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; if (!AC.inApp) { AC.toast(hasDemo(t) ? 'Live tracing runs in the app — showing example data' : 'Live tracing runs inside the app'); if (hasDemo(t)) runTrace(t, true); return; } runTrace(t, false); };
    AC.ACT.demoTrace = function (el) { var t = A.traces.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; runTrace(t, true); };

    // ═══ exception clinic ═════════════════════════════════════════
    var CL = { q: '', c: '' };
    AC.views.clinic = function () {
        var all = [];
        A.courses.forEach(function (c) { c.lessons.forEach(function (l) { (l.pitfalls || []).forEach(function (p, k) { all.push({ c: c, l: l, p: p, k: k }); }); }); });
        var h = head('Reference', 'Exception clinic', 'Every known exception from every lesson in one place. Paste the message Fusion shows you, or describe what you see — the clinic ranks the likely causes, with the fix and a query that checks it on your pod.') +
            '<div class="card" style="margin-top:14px"><label class="f">The error or the symptom<textarea id="cl-q" rows="2" placeholder="e.g. The item is not assigned to the organization · receipt stuck in the interface · transaction not costed">' + esc(CL.q) + '</textarea></label>' +
            '<div class="row" style="margin-top:10px"><div class="seg" id="cl-c"><button type="button" data-c=""' + (CL.c ? '' : ' class="on"') + '>All</button>' + A.courses.map(function (c) { return '<button type="button" data-c="' + c.id + '"' + (CL.c === c.id ? ' class="on"' : '') + '>' + esc(c.code) + '</button>'; }).join('') + '</div><span class="muted small" id="cl-n"></span></div></div>' +
            '<div class="sec" id="cl-list"></div>';
        AC.after.push(function () {
            function draw() {
                var list = all.filter(function (x) { return !CL.c || x.c.id === CL.c; });
                if (CL.q.trim()) {
                    var docs = list.map(function (x, i) { return { kind: 'pitfall', id: String(i), title: x.p.s, text: [x.p.s, x.p.c, x.p.f, x.l.title].join(' '), tw: [], w: [] }; });
                    docs.forEach(function (d) { d.tw = String(d.title).toLowerCase().replace(/[^a-z0-9_]+/g, ' ').split(' ').filter(function (w) { return w.length > 1; }); d.w = String(d.text).toLowerCase().replace(/[^a-z0-9_]+/g, ' ').split(' ').filter(function (w) { return w.length > 1; }); });
                    var words = CL.q.toLowerCase().replace(/[^a-z0-9_]+/g, ' ').split(' ').filter(function (w) { return w.length > 2 && ['the', 'and', 'not', 'for', 'with', 'this', 'that', 'was', 'are', 'can', 'isn', 'don'].indexOf(w) < 0; });
                    var scored = docs.map(function (d, i) { var s = 0; words.forEach(function (w) { if (d.tw.some(function (x) { return x.indexOf(w) === 0; })) s += 3; else if (d.w.some(function (x) { return x.indexOf(w) === 0; })) s += 1; }); return { i: i, s: s }; }).filter(function (x) { return x.s > 0; }).sort(function (a, b) { return b.s - a.s; });
                    list = scored.slice(0, 12).map(function (x) { return list[x.i]; });
                }
                $('cl-n').textContent = list.length + ' of ' + all.length + ' exceptions';
                $('cl-list').innerHTML = list.length ? list.map(function (x) { return '<div class="t-' + x.c.tone + '" style="margin-bottom:10px"><div class="small" style="margin-bottom:4px"><span class="eyebrow">' + esc(x.c.code) + '</span> · <a href="#lesson-' + x.l.id + '">' + esc(x.l.title) + '</a></div>' + AC.pitHtml(x.l, x.p, x.k) + '</div>'; }).join('') : '<div class="note">No exception matches. Try fewer words, or the table or process name from the message.</div>';
            }
            var t = null;
            $('cl-q').addEventListener('input', function () { CL.q = this.value; clearTimeout(t); t = setTimeout(draw, 160); });
            $('cl-c').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; CL.c = b.getAttribute('data-c'); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); draw(); });
            draw();
        });
        return h;
    };

    // ═══ simulators ═══════════════════════════════════════════════
    var SIMS = [
        ['avg', 'Perpetual average cost', 'How receipts, issues, negative on-hand and invoice price differences move an average cost.', 'cst'],
        ['std', 'Standard cost variances', 'Purchase price variance at receipt and the revaluation when a new standard is published.', 'cst'],
        ['count', 'Cycle count tolerances', 'When a count adjusts by itself, when it needs an approver and when it asks for a recount.', 'inv'],
        ['item', 'Item attributes', 'Tick the operational attributes and see what the item can and cannot do in Fusion.', 'pdh'],
        ['transfer', 'Transfer pricing', 'A transfer between two legal entities: transfer price, both sides\' entries and the group elimination.', 'scfo'],
        ['recon', '3PL stock reconciliation', 'Paste the stock file of a 3PL / WMS / hub and compare it with Fusion on-hand.', 'inv']
    ];
    AC.views.sims = function () { return AC.views.sim(S.ls('sim', 'avg')); };
    AC.views.sim = function (id) {
        var s = SIMS.filter(function (x) { return x[0] === id; })[0] || SIMS[0]; S.lsSet('sim', s[0]);
        var h = head('Practise', 'Simulators', 'Try the rules without touching a pod. Each one shows the numbers and the reason behind them.') +
            '<div class="simtabs">' + SIMS.map(function (x) { return '<a class="btn sm ' + (x[0] === s[0] ? '' : 'ghost') + '" href="#sim-' + x[0] + '">' + esc(x[1]) + '</a>'; }).join('') + '</div>' +
            '<div class="t-' + s[3] + '"><h2 style="margin-bottom:4px">' + esc(s[1]) + '</h2><p class="muted" style="margin:0 0 16px">' + esc(s[2]) + '</p><div id="sim-box"></div></div>';
        AC.after.push(function () { SIM[s[0]]($('sim-box')); });
        return h;
    };
    var SIM = {};
    function evRows(box, list, types, onChange) {
        function draw() {
            box.innerHTML = list.map(function (e, i) {
                return '<div class="evrow" data-i="' + i + '"><select data-k="type" aria-label="Event">' + types.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === e.type ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') + '</select>' +
                    '<input type="number" step="any" data-k="qty" value="' + esc(e.qty) + '" aria-label="Quantity" placeholder="Qty">' +
                    '<input type="number" step="any" data-k="cost" value="' + esc(e.cost == null ? '' : e.cost) + '" aria-label="Unit cost" placeholder="Unit cost">' +
                    '<button type="button" class="xbtn" data-x="' + i + '" aria-label="Remove">×</button></div>';
            }).join('') + '<div class="row" style="margin-top:4px"><button type="button" class="btn sm ghost" data-add="1">+ Add an event</button></div>';
        }
        box.addEventListener('input', function (e) { var r = e.target.closest('.evrow'); if (!r) return; list[+r.getAttribute('data-i')][e.target.getAttribute('data-k')] = e.target.value; onChange(); });
        box.addEventListener('change', function (e) { var r = e.target.closest('.evrow'); if (!r) return; list[+r.getAttribute('data-i')][e.target.getAttribute('data-k')] = e.target.value; onChange(); });
        box.addEventListener('click', function (e) {
            var x = e.target.closest('[data-x]'); if (x) { list.splice(+x.getAttribute('data-x'), 1); draw(); onChange(); return; }
            if (e.target.closest('[data-add]')) { list.push({ type: types[0][0], qty: 10, cost: '' }); draw(); onChange(); }
        });
        draw();
    }
    function spark(vals, label) {
        if (vals.length < 2) return '';
        var w = 520, h = 120, pad = 26, min = Math.min.apply(null, vals), max = Math.max.apply(null, vals); if (max === min) { max += 1; min -= 1; }
        var pts = vals.map(function (v, i) { return [pad + i * (w - pad * 2) / (vals.length - 1), h - pad - (v - min) / (max - min) * (h - pad * 2)]; });
        return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;max-width:560px;height:auto" role="img" aria-label="' + esc(label) + '"><line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="var(--line-2)"/>' +
            '<polyline points="' + pts.map(function (p) { return p.join(','); }).join(' ') + '" fill="none" stroke="var(--tone)" stroke-width="3" stroke-linejoin="round"/>' +
            pts.map(function (p, i) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i === pts.length - 1 ? 5 : 3) + '" fill="var(--tone)"/><text x="' + p[0] + '" y="' + (p[1] - 9) + '" text-anchor="middle" style="font:600 10.5px var(--f-mono);fill:var(--ink-2)">' + E.round(vals[i], 2) + '</text>'; }).join('') +
            '<text x="' + pad + '" y="14" style="font:700 11px var(--f-sign);fill:var(--ink-3)">' + esc(label) + '</text></svg>';
    }
    SIM.avg = function (box) {
        var st = S.ls('sim.avg', null) || { q: 0, c: 0, ev: [{ type: 'receipt', qty: 100, cost: 10 }, { type: 'receipt', qty: 50, cost: 13 }, { type: 'issue', qty: 120 }, { type: 'issue', qty: 60 }, { type: 'receipt', qty: 100, cost: 12 }, { type: 'ipv', qty: 100, cost: 0.5 }] };
        box.innerHTML = '<div class="sim"><div class="in card"><div class="two"><label class="f">Opening quantity<input type="number" id="av-q" value="' + st.q + '"></label><label class="f">Opening unit cost<input type="number" step="any" id="av-c" value="' + st.c + '"></label></div><div class="small muted">Events in date order. For an invoice price difference enter the quantity invoiced and the difference per unit (invoice − PO price).</div><div id="av-ev"></div><div class="row"><button type="button" class="btn sm ghost" id="av-reset">Reset the example</button></div></div><div class="ledger" id="av-out"></div></div>';
        function calc() {
            st.q = +$('av-q').value || 0; st.c = +$('av-c').value || 0; S.lsSet('sim.avg', st);
            var r = E.sim.avgCost(st.ev, { qty: st.q, cost: st.c });
            $('av-out').innerHTML = '<div class="kpis"><div class="kpi"><b class="num">' + AC.fmtN(r.onhand) + '</b><span>On hand</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.avg) + '</b><span>Average unit cost</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.value) + '</b><span>Inventory value</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.variance) + '</b><span>Variances expensed</span></div></div>' +
                '<div class="card pad-s">' + spark((+st.q ? [st.c] : []).concat(r.rows.map(function (x) { return x.avg; })), 'Average unit cost after each event') + '</div>' +
                '<div class="tblwrap"><table class="g"><thead><tr><th>#</th><th>Event</th><th>Qty</th><th>Unit cost</th><th>Value moved</th><th>Variance</th><th>On hand</th><th>Value</th><th>Average</th><th>Why</th></tr></thead><tbody>' +
                r.rows.map(function (x) { return '<tr><td>' + x.n + '</td><td>' + esc({ receipt: 'Receipt', issue: 'Issue', adjust: 'Cost adjustment', ipv: 'Invoice price difference' }[x.type]) + '</td><td class="n">' + AC.fmtN(x.qty) + '</td><td class="n">' + (x.type === 'issue' ? '' : AC.fmtN(x.cost)) + '</td><td class="n">' + AC.fmtN(x.value) + '</td><td class="n">' + (x.variance ? AC.fmtN(x.variance) : '') + '</td><td class="n">' + AC.fmtN(x.onhand) + '</td><td class="n">' + AC.fmtN(x.total) + '</td><td class="n"><b>' + AC.fmtN(x.avg) + '</b></td><td style="white-space:normal;min-width:240px">' + esc(x.note) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
                '<div class="callout key"><b class="cl">Key point</b><p>Issues never change the average — only receipts, cost adjustments and invoice differences on stock still held do. That is why a wrong receipt cost (a missing PO price, a wrong UOM) poisons every later issue until it is corrected with a cost adjustment.</p></div>';
        }
        evRows($('av-ev'), st.ev, [['receipt', 'Receipt'], ['issue', 'Issue'], ['adjust', 'Cost adjustment (new unit cost)'], ['ipv', 'Invoice price difference']], calc);
        $('av-q').addEventListener('input', calc); $('av-c').addEventListener('input', calc);
        $('av-reset').addEventListener('click', function () { S.lsSet('sim.avg', null); SIM.avg(box); });
        calc();
    };
    SIM.std = function (box) {
        var st = S.ls('sim.std', null) || { std: 10, ev: [{ type: 'receipt', qty: 100, cost: 10.6 }, { type: 'issue', qty: 40 }, { type: 'receipt', qty: 50, cost: 9.8 }, { type: 'update', qty: 0, cost: 10.5 }, { type: 'issue', qty: 30 }] };
        box.innerHTML = '<div class="sim"><div class="in card"><label class="f">Current standard cost<input type="number" step="any" id="sd-s" value="' + st.std + '"></label><div class="small muted">Receipts carry their PO price in the cost column; a <b>New standard</b> event carries the new cost (quantity is ignored).</div><div id="sd-ev"></div><div class="row"><button type="button" class="btn sm ghost" id="sd-reset">Reset the example</button></div></div><div class="ledger" id="sd-out"></div></div>';
        function calc() {
            st.std = +$('sd-s').value || 0; S.lsSet('sim.std', st);
            var r = E.sim.stdCost(st.std, st.ev);
            $('sd-out').innerHTML = '<div class="kpis"><div class="kpi"><b class="num">' + AC.fmtN(r.onhand) + '</b><span>On hand</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.std) + '</b><span>Standard now</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.value) + '</b><span>Inventory value</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.ppv) + '</b><span>Purchase price variance</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.adjustment) + '</b><span>Standard cost adjustment</span></div></div>' +
                '<div class="tblwrap"><table class="g"><thead><tr><th>#</th><th>Event</th><th>Qty</th><th>Price / new std</th><th>Inventory at std</th><th>Variance</th><th>On hand</th><th>Value</th><th>Why</th></tr></thead><tbody>' +
                r.rows.map(function (x) { return '<tr><td>' + x.n + '</td><td>' + esc({ receipt: 'Receipt', issue: 'Issue', update: 'New standard' }[x.type]) + '</td><td class="n">' + (x.type === 'update' ? '' : AC.fmtN(x.qty)) + '</td><td class="n">' + (x.type === 'issue' ? '' : AC.fmtN(x.cost)) + '</td><td class="n">' + AC.fmtN(x.inv) + '</td><td class="n">' + (x.variance ? AC.fmtN(x.variance) : '') + '</td><td class="n">' + AC.fmtN(x.onhand) + '</td><td class="n">' + AC.fmtN(x.value) + '</td><td style="white-space:normal;min-width:220px">' + esc(x.note) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
                '<div class="callout key"><b class="cl">Key point</b><p>Under standard costing the inventory value never drifts: the difference between what you paid and the standard is booked as purchase price variance the moment the goods are received, and a new standard revalues what is on hand in one adjustment entry.</p></div>';
        }
        evRows($('sd-ev'), st.ev, [['receipt', 'Receipt at PO price'], ['issue', 'Issue'], ['update', 'New standard']], calc);
        $('sd-s').addEventListener('input', calc);
        $('sd-reset').addEventListener('click', function () { S.lsSet('sim.std', null); SIM.std(box); });
        calc();
    };
    SIM.count = function (box) {
        var st = S.ls('sim.count', null) || { sys: 200, count: 188, unitCost: 4.5, qtyPos: 2, qtyNeg: 5, valPos: 100, valNeg: 100, approval: 'OUT_OF_TOLERANCE', recount: true };
        function f(id, label, v, step) { return '<label class="f">' + label + '<input type="number" step="' + (step || 'any') + '" id="cc-' + id + '" value="' + esc(v) + '"></label>'; }
        box.innerHTML = '<div class="sim"><div class="in card"><div class="two">' + f('sys', 'System quantity', st.sys) + f('count', 'Counted quantity', st.count) + '</div>' + f('unitCost', 'Unit cost', st.unitCost) +
            '<div class="two">' + f('qtyPos', 'Qty tolerance + (%)', st.qtyPos) + f('qtyNeg', 'Qty tolerance − (%)', st.qtyNeg) + f('valPos', 'Value tolerance + (amount)', st.valPos) + f('valNeg', 'Value tolerance − (amount)', st.valNeg) + '</div>' +
            '<label class="f">Approval required<select id="cc-approval"><option value="OUT_OF_TOLERANCE">If out of tolerance</option><option value="ALWAYS">Always</option><option value="NEVER">Never</option></select></label>' +
            '<label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="cc-recount"> Recount automatically when out of tolerance</label><div class="small muted">Blank or 0 tolerance = no limit on that side.</div></div><div id="cc-out"></div></div>';
        $('cc-approval').value = st.approval; $('cc-recount').checked = !!st.recount;
        function calc() {
            ['sys', 'count', 'unitCost', 'qtyPos', 'qtyNeg', 'valPos', 'valNeg'].forEach(function (k) { st[k] = $('cc-' + k).value; });
            st.approval = $('cc-approval').value; st.recount = $('cc-recount').checked; S.lsSet('sim.count', st);
            var r = E.sim.cycleCount(st);
            $('cc-out').innerHTML = '<div class="kpis"><div class="kpi"><b class="num">' + AC.fmtN(r.adjQty) + '</b><span>Adjustment quantity</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.pct) + '%</b><span>Of the system quantity</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.adjValue) + '</b><span>Adjustment value</span></div></div>' +
                '<div class="card" style="margin-top:12px"><div class="row"><span class="pill ' + (r.inQty ? 'ok' : 'bad') + '">Quantity ' + (r.inQty ? 'within' : 'outside') + ' tolerance</span><span class="pill ' + (r.inValue ? 'ok' : 'bad') + '">Value ' + (r.inValue ? 'within' : 'outside') + ' tolerance</span><span class="pill ' + (r.needsApproval ? 'warn' : 'ok') + '">' + (r.needsApproval ? 'Needs approval' : 'Posts automatically') + '</span></div><p style="font-size:16px;margin:12px 0 0"><b>' + esc(r.outcome) + '</b></p></div>' +
                '<div class="callout key"><b class="cl">Key point</b><p>Both the quantity and the value tolerance must hold for an automatic adjustment. A tight value tolerance on expensive items with a looser quantity tolerance on cheap ones is the usual design — set it per cycle count, and per ABC class when the classes behave differently.</p></div>';
        }
        box.addEventListener('input', calc); box.addEventListener('change', calc); calc();
    };
    SIM.item = function (box) {
        var PRE = {
            stock: { label: 'Bought & stocked & sold', a: { inventoryItem: 1, stockable: 1, transactable: 1, reservable: 1, purchased: 1, purchasable: 1, customerOrdered: 1, customerOrderable: 1, shippable: 1, invoiceEnabled: 1, invoiceable: 1, costingEnabled: 1, assetValue: 1 } },
            expense: { label: 'Expense item (not stocked)', a: { purchased: 1, purchasable: 1 } },
            raw: { label: 'Raw material (bought, consumed)', a: { inventoryItem: 1, stockable: 1, transactable: 1, reservable: 1, purchased: 1, purchasable: 1, costingEnabled: 1, assetValue: 1, lotControl: 1 } },
            inactive: { label: 'Inactive / phase-out', a: { inventoryItem: 1, stockable: 1, transactable: 1, purchased: 1, customerOrdered: 1, shippable: 1, invoiceable: 1, costingEnabled: 1, assetValue: 1 } },
            service: { label: 'Service sold', a: { customerOrdered: 1, customerOrderable: 1, invoiceEnabled: 1, invoiceable: 1 } }
        };
        var st = S.ls('sim.item', null) || Object.assign({}, PRE.stock.a);
        box.innerHTML = '<div class="row" style="margin-bottom:12px"><span class="small muted">Start from:</span>' + Object.keys(PRE).map(function (k) { return '<button type="button" class="btn sm ghost" data-pre="' + k + '">' + esc(PRE[k].label) + '</button>'; }).join('') + '</div>' +
            '<div class="sim"><div class="in card"><div class="attrgrid" id="it-attrs">' + E.sim.ITEM_ATTRS.map(function (x) { return '<label title="' + esc(x[2]) + '"><input type="checkbox" data-a="' + x[0] + '"' + (st[x[0]] ? ' checked' : '') + '><span>' + esc(x[1]) + '</span></label>'; }).join('') + '</div><div class="small muted" style="margin-top:6px">Hover an attribute for what it controls. In Fusion the item status (Active, Inactive, Phase-out …) sets several of these at once.</div></div><div id="it-out"></div></div>';
        function calc() {
            var a = {}; Array.prototype.forEach.call(box.querySelectorAll('[data-a]'), function (x) { a[x.getAttribute('data-a')] = x.checked; }); S.lsSet('sim.item', a);
            var r = E.sim.itemCan(a);
            $('it-out').innerHTML = '<div class="can">' + r.can.map(function (x) { return '<div class="' + (x.ok ? 'y' : 'n') + '"><span><b>' + esc(x.label) + '</b><small>' + esc(x.why) + '</small></span></div>'; }).join('') + '</div>' +
                (r.warnings.length ? '<div class="callout warn"><b class="cl">Watch out</b>' + r.warnings.map(function (w) { return '<p>' + esc(w) + '</p>'; }).join('') + '</div>' : '') +
                '<p class="small muted">A teaching model of the main operational attributes. Fusion has more (e.g. Build in WIP, Returnable, Enable lot expiration); attributes controlled at the master organization cannot differ between organizations.</p>';
        }
        box.addEventListener('change', calc);
        box.addEventListener('click', function (e) { var b = e.target.closest('[data-pre]'); if (!b) return; var a = PRE[b.getAttribute('data-pre')].a; Array.prototype.forEach.call(box.querySelectorAll('[data-a]'), function (x) { x.checked = !!a[x.getAttribute('data-a')]; }); calc(); });
        calc();
    };
    SIM.transfer = function (box) {
        var st = S.ls('sim.tr', null) || { qty: 100, cost: 80, method: 'MARKUP', markup: 25, price: 100, sellCcy: 'MUR', buyCcy: 'MUR', rate: 1 };
        function f(id, label, v, type) { return '<label class="f">' + label + '<input type="' + (type || 'number') + '" step="any" id="tr-' + id + '" value="' + esc(v) + '"></label>'; }
        box.innerHTML = '<div class="sim"><div class="in card"><div class="two">' + f('qty', 'Quantity', st.qty) + f('cost', 'Unit cost in the selling org', st.cost) + '</div>' +
            '<label class="f">Transfer price rule<select id="tr-method"><option value="MARKUP">Cost plus a markup</option><option value="FIXED">A fixed price (price list)</option></select></label>' +
            '<div class="two">' + f('markup', 'Markup %', st.markup) + f('price', 'Fixed price', st.price) + '</div>' +
            '<div class="two">' + f('sellCcy', 'Selling LE currency', st.sellCcy, 'text') + f('buyCcy', 'Buying LE currency', st.buyCcy, 'text') + '</div>' + f('rate', 'Conversion rate (selling → buying)', st.rate) + '</div><div class="ledger" id="tr-out"></div></div>';
        $('tr-method').value = st.method;
        function je(title, ccy, rows, total) {
            return '<div class="card pad-s"><h3>' + esc(title) + '</h3><div class="tblwrap"><table class="g"><thead><tr><th>Account</th><th>Debit ' + esc(ccy) + '</th><th>Credit ' + esc(ccy) + '</th>' + (rows[0].src ? '<th>Created by</th>' : '') + '</tr></thead><tbody>' +
                rows.map(function (r) { return '<tr><td style="white-space:normal">' + esc(r.acct) + '</td><td class="n">' + (r.dr ? AC.fmtN(r.dr) : '') + '</td><td class="n">' + (r.cr ? AC.fmtN(r.cr) : '') + '</td>' + (r.src ? '<td style="white-space:normal" class="muted">' + esc(r.src) + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table></div></div>';
        }
        function calc() {
            ['qty', 'cost', 'markup', 'price', 'sellCcy', 'buyCcy', 'rate'].forEach(function (k) { st[k] = $('tr-' + k).value; }); st.method = $('tr-method').value; S.lsSet('sim.tr', st);
            var r = E.sim.transfer(st);
            $('tr-out').innerHTML = '<div class="kpis"><div class="kpi"><b class="num">' + AC.fmtN(r.price) + '</b><span>Transfer price per unit (' + esc(r.sellCcy) + ')</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.value) + '</b><span>Intercompany sale</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.margin) + '</b><span>Intercompany margin (' + AC.fmtN(r.marginPct) + '%)</span></div><div class="kpi"><b class="num">' + AC.fmtN(r.recvValue) + '</b><span>Inventory value in the buyer (' + esc(r.buyCcy) + ')</span></div></div>' +
                je('Selling legal entity', r.sellCcy, r.sell) + je('Buying legal entity', r.buyCcy, r.buy) + je('Group consolidation (eliminated while the goods are unsold)', r.sellCcy, r.elim) +
                '<div class="callout key"><b class="cl">Key point</b><p>Supply Chain Financial Orchestration turns one physical movement into two legal transactions: a sale in the selling entity and a purchase in the buying entity, at the transfer price. The group margin (' + AC.fmtN(r.margin) + ') is real for each entity\'s books but must be eliminated on consolidation until the goods are sold outside the group.</p></div>';
        }
        box.addEventListener('input', calc); box.addEventListener('change', calc); calc();
    };
    SIM.recon = function (box) {
        var st = S.ls('sim.recon', null) || { org: '', ext: 'ITEM\tSUBINVENTORY\tQTY\nAS54888\tSTORES\t120\nAS54889\tSTORES\t48\nAS60001\tFG\t300', fus: 'ITEM\tSUBINVENTORY\tQTY\nAS54888\tSTORES\t120\nAS54889\tSTORES\t50\nAS70002\tFG\t12' };
        box.innerHTML = '<div class="grid2"><div class="card"><h3>External stock (3PL / WMS / hub)</h3><p class="muted small" style="margin:4px 0 8px">Paste from Excel or CSV with columns ITEM, SUBINVENTORY (optional), QTY.</p><textarea id="rc-ext" rows="9" class="code" style="font-family:var(--f-mono);font-size:12.5px">' + esc(st.ext) + '</textarea></div>' +
            '<div class="card"><h3>Fusion on-hand</h3><div class="row" style="margin:4px 0 8px"><label class="f">Inventory organization code<input type="text" id="rc-org" value="' + esc(st.org) + '" placeholder="e.g. M1"></label>' + (AC.inApp ? '<button type="button" class="btn sm" id="rc-read" style="align-self:flex-end">' + AC.ico('db', 12) + ' Read from ' + esc(S.pod()) + '</button>' : '') + '</div>' +
            '<textarea id="rc-fus" rows="7" class="code" style="font-family:var(--f-mono);font-size:12.5px">' + esc(st.fus) + '</textarea><div class="small muted" id="rc-src" style="margin-top:6px">' + (AC.inApp ? 'Read it live, or paste an on-hand extract.' : 'Paste an on-hand extract (example data shown). Inside the app this side is read live from INV_ONHAND_QUANTITIES_DETAIL.') + '</div></div></div>' +
            '<div class="row sec" style="margin-top:14px"><div class="seg" id="rc-key"><button type="button" data-k="item" class="on">Compare by item</button><button type="button" data-k="sub">By item + subinventory</button></div><button type="button" class="btn sm ghost" id="rc-csv">' + AC.ico('copy', 12) + ' Copy differences</button></div><div id="rc-out" class="sec" style="margin-top:12px"></div>';
        var key = 'item', last = [];
        function calc() {
            st.ext = $('rc-ext').value; st.fus = $('rc-fus').value; st.org = $('rc-org').value; S.lsSet('sim.recon', st);
            var a = E.parseTable(st.ext).rows, b = E.parseTable(st.fus).rows;
            function col(r, names) { for (var i = 0; i < names.length; i++) if (r[names[i]] != null && r[names[i]] !== '') return r[names[i]]; return ''; }
            var IT = ['ITEM', 'ITEM_NUMBER', 'SKU', 'ITEM_CODE', 'PRODUCT'], SB = ['SUBINVENTORY', 'SUBINVENTORY_CODE', 'SUB', 'LOCATION'], QT = ['QTY', 'QUANTITY', 'ON_HAND', 'ONHAND', 'TRANSACTION_QUANTITY', 'PRIMARY_QUANTITY'];
            var keyOf = function (r) { var it = String(col(r, IT)).trim().toUpperCase(); if (!it) return ''; return key === 'sub' ? it + ' · ' + String(col(r, SB)).trim().toUpperCase() : it; };
            last = E.sim.reconcile(a, b, keyOf, function (r) { return col(r, QT); }, function (r) { return col(r, QT); });
            var n = { MATCH: 0, DIFFERENT: 0, ONLY_EXTERNAL: 0, ONLY_FUSION: 0 }; last.forEach(function (x) { n[x.status]++; });
            var L = { MATCH: ['ok', 'Match'], DIFFERENT: ['bad', 'Different'], ONLY_EXTERNAL: ['warn', 'Only external'], ONLY_FUSION: ['warn', 'Only in Fusion'] };
            $('rc-out').innerHTML = '<div class="kpis"><div class="kpi"><b class="num">' + n.MATCH + '</b><span>Match</span></div><div class="kpi"><b class="num">' + n.DIFFERENT + '</b><span>Different quantity</span></div><div class="kpi"><b class="num">' + n.ONLY_EXTERNAL + '</b><span>Only in the external file</span></div><div class="kpi"><b class="num">' + n.ONLY_FUSION + '</b><span>Only in Fusion</span></div></div>' +
                '<div class="tblwrap"><table class="g"><thead><tr><th>' + (key === 'sub' ? 'Item · subinventory' : 'Item') + '</th><th>External</th><th>Fusion</th><th>Difference</th><th>Status</th></tr></thead><tbody>' +
                last.map(function (x) { return '<tr><td>' + esc(x.key) + '</td><td class="n">' + AC.fmtN(x.ext) + '</td><td class="n">' + AC.fmtN(x.fusion) + '</td><td class="n"><b>' + (x.diff ? AC.fmtN(x.diff) : '') + '</b></td><td><span class="pill ' + L[x.status][0] + '">' + L[x.status][1] + '</span></td></tr>'; }).join('') + '</tbody></table></div>' +
                '<div class="callout tip"><b class="cl">Working the differences</b><p>Check timing first (transactions sent but still pending in Fusion — Manage Pending Transactions — or not yet sent by the 3PL), then units of measure, then lot / subinventory mapping, and only then post an adjustment with a reason. Never adjust a difference you have not explained.</p></div>';
        }
        ['rc-ext', 'rc-fus', 'rc-org'].forEach(function (id) { $(id).addEventListener('input', calc); });
        $('rc-key').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; key = b.getAttribute('data-k'); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); calc(); });
        $('rc-csv').addEventListener('click', function () { var rows = last.filter(function (x) { return x.status !== 'MATCH'; }); AC.copy(E.csv(['key', 'ext', 'fusion', 'diff', 'status'], rows), rows.length + ' differences copied'); });
        if ($('rc-read')) $('rc-read').addEventListener('click', function () {
            var org = $('rc-org').value.trim().toUpperCase(); if (!org) { AC.toast('Type the organization code'); return; }
            $('rc-src').innerHTML = '<span class="spin"></span> Reading on-hand of ' + esc(org) + '…';
            S.fusionSql("SELECT i.item_number AS item, q.subinventory_code AS subinventory, SUM(q.transaction_quantity) AS qty FROM fusion.inv_onhand_quantities_detail q JOIN fusion.inv_org_parameters o ON o.organization_id = q.organization_id JOIN fusion.egp_system_items_b i ON i.inventory_item_id = q.inventory_item_id AND i.organization_id = q.organization_id WHERE o.organization_code = " + E.lit(org) + " GROUP BY i.item_number, q.subinventory_code ORDER BY 1, 2", 50000)
                .then(function (r) { $('rc-fus').value = E.csv(['ITEM', 'SUBINVENTORY', 'QTY'], r.rows); $('rc-src').textContent = r.rows.length + ' item × subinventory rows read from ' + S.pod() + ' in ' + (r.ms / 1000).toFixed(1) + ' s.'; calc(); })
                .catch(function (e) { $('rc-src').innerHTML = '<span style="color:var(--bad)">' + esc(e.message) + '</span>'; });
        });
        calc();
    };

    // ═══ flashcards ═══════════════════════════════════════════════
    var FC = { c: '', all: false, cur: null, flip: false };
    AC.views.cards = function () {
        var cards = E.allCards(A.courses);
        var h = head('Practise', 'Flashcards', 'Spaced repetition: a card you know comes back in 1, 2, 4, 8 and then 16 days; one you miss comes back today. Space flips, 1 = didn\'t know, 2 = knew it.') +
            '<div class="row" style="margin:14px 0"><div class="seg" id="fc-c"><button type="button" data-c=""' + (FC.c ? '' : ' class="on"') + '>All courses</button>' + A.courses.map(function (c) { return '<button type="button" data-c="' + c.id + '"' + (FC.c === c.id ? ' class="on"' : '') + '>' + esc(c.code) + '</button>'; }).join('') + '</div>' +
            '<label style="display:flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" id="fc-all"' + (FC.all ? ' checked' : '') + '> Study every card, not only the ones due</label></div><div class="deck" id="fc-deck"></div>';
        AC.after.push(function () {
            function pool() { return cards.filter(function (k) { return !FC.c || k.course === FC.c; }); }
            function next() { var p = pool(), due = FC.all ? E.shuffle(p) : E.cardsDue(p, P.cards); FC.cur = due[0] || null; FC.flip = false; draw(due.length); }
            function draw(nDue) {
                var p = pool(), boxes = [0, 0, 0, 0, 0, 0]; p.forEach(function (k) { var s = P.cards[k.id]; boxes[s ? s.box : 0]++; });
                var stats = '<div class="boxes"><span>New ' + boxes[0] + '</span>' + [1, 2, 3, 4, 5].map(function (b) { return '<span>Box ' + b + ' · ' + boxes[b] + '</span>'; }).join('') + '</div>';
                if (!FC.cur) { $('fc-deck').innerHTML = '<div class="note ok" style="max-width:560px"><b>Nothing due right now.</b> Come back tomorrow, or tick "Study every card".</div>' + stats; return; }
                var c = AC.course(FC.cur.course), f = AC.find(FC.cur.lesson);
                $('fc-deck').innerHTML = '<div class="muted small">' + nDue + ' to go · ' + esc(c.code) + ' · ' + esc(f ? f.lesson.title : '') + '</div>' +
                    '<div class="fcard t-' + c.tone + (FC.flip ? ' flip' : '') + '" id="fc-card" tabindex="0" role="button" aria-label="Flashcard — click to turn"><div class="in"><div class="face"><b>' + E.inline(FC.cur.front) + '</b><span class="muted small">Click or press space to turn</span></div><div class="face back"><p>' + E.inline(FC.cur.back) + '</p></div></div></div>' +
                    '<div class="row"><button type="button" class="btn ghost" id="fc-no">1 · Didn\'t know</button><button type="button" class="btn" id="fc-yes">2 · Knew it</button><a class="btn ghost" href="#lesson-' + FC.cur.lesson + '">Open the lesson</a></div>' + stats;
                $('fc-card').addEventListener('click', function () { FC.flip = !FC.flip; this.classList.toggle('flip', FC.flip); });
                $('fc-no').addEventListener('click', function () { answer(false); }); $('fc-yes').addEventListener('click', function () { answer(true); });
            }
            function answer(ok) { if (!FC.cur) return; P.cards[FC.cur.id] = E.cardAnswer(P.cards[FC.cur.id], ok); S.save(); AC.paintNav(); next(); }
            $('fc-c').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; FC.c = b.getAttribute('data-c'); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); next(); });
            $('fc-all').addEventListener('change', function () { FC.all = this.checked; next(); });
            document.onkeydown = function (e) {
                if (location.hash !== '#cards' || /input|textarea|select/i.test((e.target || {}).tagName || '')) return;
                if (e.key === ' ') { e.preventDefault(); var x = $('fc-card'); if (x) x.click(); } else if (e.key === '1') answer(false); else if (e.key === '2') answer(true);
            };
            next();
        });
        return h;
    };

    // ═══ exam ═════════════════════════════════════════════════════
    var EX = null;
    AC.views.exam = function () {
        if (EX && EX.qs && !EX.result) return examPage();
        if (EX && EX.result) return examResult();
        var pool = E.pool(A.courses);
        var past = P.exams.slice(-5).reverse();
        return head('Practise', 'Exam', 'Questions drawn from every lesson of the courses you choose, spread evenly over them, options shuffled. 70 % passes, 90 % is a distinction.') +
            '<div class="grid2 sec" style="margin-top:18px"><div class="card"><h3>Courses</h3><div class="stack" style="gap:6px;margin-top:8px" id="ex-c">' + A.courses.map(function (c) { var n = pool.filter(function (q) { return q.course === c.id; }).length; return '<label class="t-' + c.tone + '" style="display:flex;gap:8px;align-items:center"><input type="checkbox" value="' + c.id + '" checked><span style="width:10px;height:10px;border-radius:50%;background:var(--tone)"></span>' + esc(c.title) + ' <span class="muted small">(' + n + ' questions)</span></label>'; }).join('') + '</div></div>' +
            '<div class="card"><h3>Format</h3><label class="f" style="margin-top:8px">Questions<select id="ex-n"><option>10</option><option selected>20</option><option>30</option><option>45</option></select></label><label class="f" style="margin-top:10px">Time limit<select id="ex-t"><option value="0">No limit</option><option value="20">20 minutes</option><option value="30" selected>30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></label>' +
            '<label class="f" style="margin-top:10px">Name on the certificate<input type="text" id="ex-name" value="' + esc(S.ls('certName', '') || S.user()) + '"></label><div class="row" style="margin-top:14px"><button type="button" class="btn" data-act="examStart">' + AC.ico('play', 13) + ' Start the exam</button></div></div></div>' +
            (past.length ? '<section class="sec"><h2 style="margin-bottom:10px">Your last exams</h2><div class="tblwrap"><table class="g"><thead><tr><th>When</th><th>Questions</th><th>Score</th><th>Result</th></tr></thead><tbody>' + past.map(function (x) { return '<tr><td>' + esc(AC.when(x.at)) + '</td><td class="n">' + x.n + '</td><td class="n">' + x.pct + '%</td><td>' + esc(x.grade) + '</td></tr>'; }).join('') + '</tbody></table></div></section>' : '');
    };
    AC.ACT.examStart = function () {
        var ids = Array.prototype.filter.call(document.querySelectorAll('#ex-c input'), function (x) { return x.checked; }).map(function (x) { return x.value; });
        if (!ids.length) { AC.toast('Choose at least one course'); return; }
        var n = +$('ex-n').value, mins = +$('ex-t').value, name = $('ex-name').value.trim(); S.lsSet('certName', name);
        var qs = E.examPick(E.pool(A.courses, ids), n, Date.now() % 100000);
        EX = { qs: qs, ans: qs.map(function () { return null; }), i: 0, start: Date.now(), mins: mins, name: name, courses: ids };
        AC.render();
    };
    function examPage() {
        var q = EX.qs[EX.i], c = AC.course(q.course);
        clearInterval(EX.timer);
        EX.timer = setInterval(function () {
            var el = $('ex-tmr'); if (!el) { clearInterval(EX.timer); return; }
            if (!EX.mins) { el.textContent = fmtT((Date.now() - EX.start) / 1000); return; }
            var left = EX.mins * 60 - (Date.now() - EX.start) / 1000;
            el.textContent = fmtT(Math.max(0, left));
            if (left <= 0) { clearInterval(EX.timer); AC.toast('Time is up'); finish(); }
        }, 500);
        return '<div class="row" style="justify-content:space-between"><div><div class="eyebrow" style="color:var(--ink-3)">Exam · question ' + (EX.i + 1) + ' of ' + EX.qs.length + '</div></div><span class="tmr" id="ex-tmr">' + (EX.mins ? fmtT(EX.mins * 60) : '0:00') + '</span></div>' +
            '<div class="bar" style="margin:10px 0 18px"><i style="width:' + Math.round(EX.ans.filter(function (a) { return a != null; }).length / EX.qs.length * 100) + '%"></i></div>' +
            '<div class="q t-' + c.tone + '" style="max-width:760px"><div class="eyebrow" style="margin-bottom:6px">' + esc(c.title) + '</div><b style="font-size:18px">' + E.inline(q.q) + '</b>' + q.o.map(function (o, j) { return '<label class="opt"><input type="radio" name="exq" value="' + j + '"' + (EX.ans[EX.i] === j ? ' checked' : '') + '><span>' + E.inline(o) + '</span></label>'; }).join('') + '</div>' +
            '<div class="row" style="margin-top:16px"><button type="button" class="btn ghost" data-act="exMove" data-d="-1"' + (EX.i ? '' : ' disabled') + '>' + AC.ico('prev', 13) + ' Back</button>' + (EX.i + 1 < EX.qs.length ? '<button type="button" class="btn" data-act="exMove" data-d="1">Next ' + AC.ico('next', 13) + '</button>' : '<button type="button" class="btn" data-act="exFinish">Hand in</button>') +
            '<span style="flex:1"></span><div class="row" style="gap:4px">' + EX.qs.map(function (_, i) { return '<button type="button" data-act="exGo" data-i="' + i + '" class="btn sm ' + (i === EX.i ? '' : 'ghost') + '" style="min-width:34px;justify-content:center' + (EX.ans[i] != null && i !== EX.i ? ';border-color:var(--ok);color:var(--ok)' : '') + '">' + (i + 1) + '</button>'; }).join('') + '</div></div>';
    }
    function fmtT(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    function keep() { var x = document.querySelector('input[name="exq"]:checked'); if (x) EX.ans[EX.i] = +x.value; }
    AC.ACT.exMove = function (el) { keep(); EX.i = Math.max(0, Math.min(EX.qs.length - 1, EX.i + (+el.getAttribute('data-d')))); AC.render(); };
    AC.ACT.exGo = function (el) { keep(); EX.i = +el.getAttribute('data-i'); AC.render(); };
    AC.ACT.exFinish = function () { keep(); var open = EX.ans.filter(function (a) { return a == null; }).length; if (open && !EX.confirmOpen) { EX.confirmOpen = true; AC.toast(open + ' question' + (open === 1 ? ' is' : 's are') + ' not answered — press Hand in again to finish'); return; } finish(); };
    function finish() {
        clearInterval(EX.timer);
        var r = E.examResult(EX.qs, EX.ans.map(function (a) { return a == null ? -1 : a; }));
        EX.result = r; EX.end = Date.now();
        P.exams.push({ at: Date.now(), n: EX.qs.length, pct: r.pct, grade: r.grade, courses: EX.courses }); S.save();
        S.sync('EXAM', 'EX-' + Date.now(), EX.courses.join(','), r.pass ? 'PASS' : 'FAIL', r.pct, EX.qs.length + ' questions · ' + EX.courses.join(' '));
        AC.render();
    }
    function examResult() {
        var r = EX.result, wrong = r.wrong.map(function (i) { return EX.qs[i]; });
        var h = head('Practise', 'Exam result') + '<div class="kpis" style="margin-top:14px"><div class="kpi"><b>' + r.pct + '%</b><span>Score</span></div><div class="kpi"><b>' + r.right + ' / ' + r.total + '</b><span>Right</span></div><div class="kpi"><b>' + esc(r.grade) + '</b><span>Result</span></div><div class="kpi"><b>' + fmtT((EX.end - EX.start) / 1000) + '</b><span>Time</span></div></div>' +
            '<section class="sec"><h2 style="margin-bottom:10px">By course</h2><div class="stack" style="gap:8px">' + Object.keys(r.per).map(function (k) { var c = AC.course(k), p = r.per[k]; return '<div class="t-' + c.tone + '" style="display:grid;grid-template-columns:minmax(0,260px) minmax(0,1fr) 70px;gap:12px;align-items:center"><span>' + esc(c.title) + '</span><span class="bar"><i style="width:' + p.pct + '%"></i></span><span class="num">' + p.right + '/' + p.total + '</span></div>'; }).join('') + '</div></section>';
        if (r.pass) h += '<section class="sec"><div class="cert" id="cert"><div class="strip"><span style="background:var(--c-pdh)"></span><span style="background:var(--c-inv)"></span><span style="background:var(--c-po)"></span><span style="background:var(--c-cst)"></span><span style="background:var(--c-sco)"></span><span style="background:var(--c-scfo)"></span></div><div class="eyebrow" style="color:var(--ink-3)">Fusion Academy</div><h2>Certificate of achievement — ' + esc(r.grade) + '</h2><p style="margin:0">This certifies that</p><div class="nm">' + esc(EX.name || S.user() || 'the learner') + '</div><p style="margin:0">passed the Oracle Fusion SCM exam with <b>' + r.pct + '%</b> (' + r.right + ' of ' + r.total + ' questions) on ' + esc(new Date(EX.end).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })) + '.</p><p class="muted small" style="margin:6px 0 0">Courses: ' + esc(EX.courses.map(function (k) { return AC.course(k).title; }).join(' · ')) + '</p></div>' + (AC.inApp ? '<div class="row" style="margin-top:10px"><button type="button" class="btn ghost" data-act="printCert">' + AC.ico('print', 13) + ' Print the certificate</button></div>' : '') + '</section>';
        if (wrong.length) h += '<section class="sec"><h2 style="margin-bottom:10px">Review what you missed</h2><div class="quiz">' + wrong.map(function (q) { var f = AC.find(q.lesson); return '<div class="q t-' + f.course.tone + '"><b>' + E.inline(q.q) + '</b><div class="opt right"><span>' + E.inline(q.o[q.a]) + '</span></div><div class="why">' + E.inline(q.why) + ' <a href="#lesson-' + q.lesson + '">' + esc(f.lesson.title) + '</a></div></div>'; }).join('') + '</div></section>';
        return h + '<div class="row sec"><button type="button" class="btn" data-act="examAgain">New exam</button></div>';
    }
    AC.ACT.examAgain = function () { EX = null; AC.render(); };
    AC.ACT.printCert = function () { var c = $('cert'); if (!c) return; var css = Array.prototype.map.call(document.querySelectorAll('link[rel=stylesheet]'), function (l) { return '<link rel="stylesheet" href="' + l.href + '">'; }).join(''); var fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;width:0;height:0;border:0'; document.body.appendChild(fr); fr.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8">' + css + '<style>body{background:#fff;padding:40px}.cert .strip{display:flex}.cert .strip span{flex:1}</style></head><body>' + c.outerHTML + '</body></html>'; fr.onload = function () { setTimeout(function () { try { fr.contentWindow.print(); } catch (e) { } setTimeout(function () { fr.remove(); }, 2000); }, 500); }; };

    // ═══ glossary ═════════════════════════════════════════════════
    var GL = { q: '', l: '' };
    AC.views.glossary = function () {
        var terms = Object.keys(A.glossaryTerms).sort(function (a, b) { return a.toLowerCase().localeCompare(b.toLowerCase()); });
        var used = {};
        A.courses.forEach(function (c) { c.lessons.forEach(function (l) { String(l.body).replace(/\{\{g:([^}|]+)/g, function (m, k) { k = k.trim(); (used[k] = used[k] || []).push(l); return m; }); }); });
        var letters = []; terms.forEach(function (t) { var L = t[0].toUpperCase(); if (letters.indexOf(L) < 0) letters.push(L); });
        var h = head('Reference', 'Glossary', terms.length + ' Fusion SCM terms in plain words. Underlined terms in the lessons show these definitions when you point at them.') +
            '<div class="row" style="margin:14px 0"><input type="search" id="gl-q" placeholder="Find a term" value="' + esc(GL.q) + '" style="width:280px;max-width:100%"></div><div class="az" id="gl-az"><button type="button" data-l=""' + (GL.l ? '' : ' class="on"') + '>All</button>' + letters.map(function (L) { return '<button type="button" data-l="' + L + '"' + (GL.l === L ? ' class="on"' : '') + '>' + L + '</button>'; }).join('') + '</div><div id="gl-list"></div>';
        AC.after.push(function () {
            function draw() {
                var q = GL.q.toLowerCase().trim();
                var list = terms.filter(function (t) { var g = A.glossaryTerms[t]; return (!GL.l || t[0].toUpperCase() === GL.l) && (!q || t.toLowerCase().indexOf(q) >= 0 || String(g.d || g).toLowerCase().indexOf(q) >= 0); });
                $('gl-list').innerHTML = list.map(function (t) { var g = A.glossaryTerms[t], u = (used[t] || []).filter(function (x, i, a) { return a.indexOf(x) === i; }); return '<div class="gterm" data-term="' + esc(t) + '"><b>' + esc(t) + '</b><div><p>' + E.inline(g.d || g) + '</p>' + (u.length ? '<div class="small muted" style="margin-top:4px">In: ' + u.map(function (l) { return '<a href="#lesson-' + l.id + '">' + esc(l.title) + '</a>'; }).join(' · ') + '</div>' : '') + '</div></div>'; }).join('') || '<div class="note">No term matches.</div>';
            }
            $('gl-q').addEventListener('input', function () { GL.q = this.value; draw(); });
            $('gl-az').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; GL.l = b.getAttribute('data-l'); Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); draw(); });
            draw();
        });
        return h;
    };

    // ═══ the client's landscape ═══════════════════════════════════
    AC.views.landscape = function () {
        var h = head('Reference', 'Your landscape', 'The systems around Fusion in this implementation — Hub2U, IIP, the 3PL / WMS and the downstream applications. The academy teaches the integration patterns; this page records how <b>your</b> integrations really work, so every trainee learns the same answers. Saved in APEX for the whole team when the app is open.') +
            '<div class="row" style="margin:14px 0"><button type="button" class="btn sm ghost" data-act="lsAdd">+ Add a system</button><span class="muted small" id="ls-src"></span></div><div class="sys" id="ls-list"><div class="muted"><span class="spin"></span> Loading…</div></div>' +
            '<div class="callout tip"><b class="cl">What to write down for each system</b><p>Direction (into Fusion, out of Fusion, both), the objects (items, receipts, shipments, adjustments, on-hand), the channel (OIC flow, REST resource, FBDI file, BI Publisher extract, business event), how often, who owns it, and — the one people forget — where a rejected message lands and who reprocesses it. Mark a row CONFIRMED once the integration owner agrees.</p></div>';
        AC.after.push(function () {
            S.landscape.list().then(function (r) { $('ls-src').textContent = 'Source: ' + r.src; draw(r.rows); });
        });
        return h;
    };
    var LS_F = [['name', 'Name'], ['kind', 'Kind'], ['direction', 'Direction (IN / OUT / BOTH)'], ['status', 'Status (TO_CONFIRM / CONFIRMED)'], ['objects', 'Objects that flow', 1], ['channel', 'Channel', 1], ['frequency', 'Frequency'], ['owner', 'Owner'], ['errors', 'Where errors land and who fixes them', 1], ['notes', 'Notes', 1]];
    function draw(rows) {
        $('ls-list').innerHTML = rows.map(function (r, i) {
            return '<div class="card" data-i="' + i + '"><div class="row" style="margin-bottom:10px"><b style="font:800 16px var(--f-sign)">' + esc(r.name || r.system_code) + '</b><span class="pill ' + (r.status === 'CONFIRMED' ? 'ok' : 'warn') + '">' + esc(r.status === 'CONFIRMED' ? 'Confirmed' : 'To confirm') + '</span><span class="muted small mono">' + esc(r.system_code) + '</span>' + (r.changed_by ? '<span class="muted small">· ' + esc(r.changed_by) + ' ' + esc(r.changed || '') + '</span>' : '') + '<span style="flex:1"></span><button type="button" class="btn sm" data-act="lsSave" data-i="' + i + '">Save</button></div>' +
                '<div class="sysrow">' + LS_F.filter(function (f) { return !f[2]; }).map(function (f) { return '<label class="f">' + esc(f[1]) + '<input type="text" data-f="' + f[0] + '" value="' + esc(r[f[0]] || '') + '"></label>'; }).join('') + '</div>' +
                '<div class="grid2" style="margin-top:10px">' + LS_F.filter(function (f) { return f[2]; }).map(function (f) { return '<label class="f">' + esc(f[1]) + '<textarea rows="2" data-f="' + f[0] + '">' + esc(r[f[0]] || '') + '</textarea></label>'; }).join('') + '</div></div>';
        }).join('');
        AC.cache.landscape = rows;
    }
    AC.ACT.lsSave = function (el) {
        var i = +el.getAttribute('data-i'), card = el.closest('.card'), r = Object.assign({}, AC.cache.landscape[i]);
        Array.prototype.forEach.call(card.querySelectorAll('[data-f]'), function (x) { r[x.getAttribute('data-f')] = x.value.trim(); });
        r.status = /^conf/i.test(r.status) ? 'CONFIRMED' : 'TO_CONFIRM';
        S.landscape.save(r).then(function (where) { AC.cache.landscape[i] = r; AC.toast('Saved (' + where + ')'); }).catch(function (e) { AC.toast('Not saved in APEX: ' + e.message + ' — kept on this PC'); });
    };
    AC.ACT.lsAdd = function () {
        var rows = AC.cache.landscape || [], code = 'SYS' + (rows.length + 1);
        rows.push({ system_code: code, name: 'New system', kind: '', direction: 'BOTH', objects: '', channel: '', frequency: '', owner: '', errors: '', notes: '', status: 'TO_CONFIRM' });
        draw(rows);
    };

    // ═══ team progress ════════════════════════════════════════════
    AC.views.team = function () {
        var h = head('Together', 'Team progress', 'Everyone\'s stations, quiz averages and exams, from APEX. Progress is saved there automatically while the academy runs inside the app.');
        if (!AC.inApp) return h + '<div class="note warn" style="margin-top:14px"><b>Team progress lives in APEX.</b> It shows inside the Gray\'s WMS app, where each trainee\'s progress is saved as they go. Your own progress in this browser: ' + E.progress(A.courses, P.lessons).done + ' of ' + AC.lessonCount() + ' stations.</div>';
        AC.after.push(function () {
            Promise.all([S.team(), S.teamLessons()]).then(function (x) {
                var team = x[0], done = x[1], per = {};
                done.forEach(function (r) { var f = AC.find(r.I); if (!f) return; var u = per[r.U] = per[r.U] || {}; u[f.course.id] = (u[f.course.id] || 0) + 1; });
                $('tm-out').innerHTML = team.length ? '<div class="tblwrap"><table class="g"><thead><tr><th>Login</th>' + A.courses.map(function (c) { return '<th class="t-' + c.tone + '"><span style="color:var(--tone)">●</span> ' + esc(c.code) + '</th>'; }).join('') + '<th>Stations</th><th>Quiz avg</th><th>Exams</th><th>Best exam</th><th>Last activity</th></tr></thead><tbody>' +
                    team.map(function (u) { return '<tr><td><b>' + esc(u.user) + '</b></td>' + A.courses.map(function (c) { var n = (per[u.user] || {})[c.id] || 0; return '<td class="n">' + n + '/' + c.lessons.length + '</td>'; }).join('') + '<td class="n">' + u.lessons + '</td><td class="n">' + (u.quiz == null ? '' : u.quiz + '%') + '</td><td class="n">' + u.exams + '</td><td class="n">' + (u.best == null ? '' : u.best + '%') + '</td><td>' + esc(u.last || '') + '</td></tr>'; }).join('') + '</tbody></table></div>'
                    : '<div class="note">Nobody has saved progress yet.</div>';
            }).catch(function (e) { $('tm-out').innerHTML = '<div class="note bad">APEX did not answer: ' + esc(e.message) + '</div>'; });
        });
        return h + '<div class="sec" id="tm-out"><span class="spin"></span> Reading APEX…</div>';
    };

    // ═══ AI tutor (the AI Agent embedded, module academy) ═════════
    var TU = { frame: null, ready: false, queue: [] };
    AC.views.tutor = function () {
        var h = head('Together', 'AI tutor', 'The app\'s AI Agent with the Fusion Analyst: it explains, quizzes you, and looks things up in your pod\'s data dictionary (read-only). Ask "why", ask for an example on our data, or ask it to test you.');
        if (!AC.inApp) return h + '<div class="note warn" style="margin-top:14px"><b>The tutor runs inside the Gray\'s WMS app.</b> Outside the app, copy a lesson\'s prompt with "Ask the AI tutor" on any lesson and use it with your own assistant.</div>';
        AC.after.push(mountTutor);
        return h + '<div class="tutor-host sec" id="tu-host"><div class="tb">' + AC.ico('tutor', 16) + ' <b>Tutor</b><span class="muted">Try:</span>' + ['Quiz me on cost profiles', 'Explain item classes with an example from our pod', 'Why would a receipt stay in the interface?', 'Show me the transfer orders created this week'].map(function (q) { return '<button type="button" class="btn sm ghost" data-act="tutorAsk" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div></div>';
    };
    function mountTutor() {
        var host = $('tu-host'); if (!host) return;
        if (TU.frame && TU.frame.isConnected) return;
        var f = document.createElement('iframe'); f.src = '../aiagent/index.html?embed=1&module=academy'; f.title = 'AI tutor'; f.setAttribute('allow', 'microphone *; clipboard-read *; clipboard-write *');
        host.appendChild(f); TU.frame = f; TU.ready = false;
        setTimeout(function () { if (TU.ready || !host.isConnected) return; var n = document.createElement('div'); n.className = 'note warn'; n.style.margin = '12px'; n.innerHTML = '<b>The tutor did not start.</b> It is the AI Agent page (folder <code>aiagent</code>) and the AI Hub — this installation may not include them. Open <a href="../aiagent/index.html">the AI Agent</a> to see why.'; host.insertBefore(n, f); }, 12000);
    }
    function toFrame(m) { if (TU.frame && TU.frame.contentWindow) TU.frame.contentWindow.postMessage(m, '*'); }
    window.addEventListener('message', function (e) {
        if (!TU.frame || e.source !== TU.frame.contentWindow || !e.data) return;
        var d = e.data;
        if (d.__agRelay) { if (window.chrome && window.chrome.webview) window.chrome.webview.postMessage(d.msg); return; }
        if (d.__agReady) { TU.ready = true; TU.queue.splice(0).forEach(toFrame); return; }
        if (d.__agModule && d.op === 'open' && d.lesson) AC.go('lesson-' + d.lesson);
    });
    if (window.chrome && window.chrome.webview) window.chrome.webview.addEventListener('message', function (ev) { if (TU.frame) toFrame({ __agHost: 1, data: ev.data }); });
    AC.tutorAsk = function (text) {
        if (!AC.inApp) { AC.copy(text, 'Prompt copied — paste it into your assistant'); return; }
        if (location.hash !== '#tutor') AC.go('tutor');
        var m = { __agAsk: 1, text: text, send: true };
        setTimeout(function () { if (TU.ready) toFrame(m); else TU.queue.push(m); }, 50);
    };
    AC.ACT.tutorAsk = function (el) { AC.tutorAsk(el.getAttribute('data-q')); };
    AC.ACT.askTutor = function (el) {
        var f = AC.find(el.getAttribute('data-id')); if (!f) return;
        var t = 'I am studying the Fusion Academy lesson "' + f.lesson.title + '" (' + f.course.title + '). Goal: ' + E.plain(f.lesson.goal) + ' Key tables: ' + (f.lesson.tables || []).map(function (x) { return x[0]; }).join(', ') + '. Explain the key ideas with a short example, then ask me three questions one at a time and tell me if I am right. Where it helps, look at our pod\'s data dictionary (read-only).';
        AC.tutorAsk(t);
    };

    // ═══ present a lesson as slides ═══════════════════════════════
    AC.ACT.present = function (el) {
        var f = AC.find(el.getAttribute('data-id')); if (!f) return;
        var l = f.lesson, c = f.course, slides = [];
        slides.push('<div class="eyebrow">' + esc(c.code) + ' · ' + esc(c.title) + '</div><h1>' + esc(l.title) + '</h1><p>' + E.inline(l.goal) + '</p>');
        if (l.story) slides.push('<div class="eyebrow">On the floor</div><h2>Why it matters</h2><p>' + E.inline(l.story) + '</p>');
        var parts = String(l.body).split(/\n(?=##\s)/);
        parts.forEach(function (p) { var m = /^##\s+(.*)/.exec(p.trim()); if (!m) { if (p.trim()) slides.push('<div class="art">' + E.md(p) + '</div>'); return; } slides.push('<div class="art">' + E.md(p.trim().replace(/```sql[\s\S]*?```/g, '')) + '</div>'); });
        if ((l.setup || []).length) slides.push('<h2>Where you do it in Fusion</h2><ul>' + l.setup.map(function (t) { return '<li><b>' + esc(t[0]) + '</b>' + (t[2] ? ' — ' + E.inline(t[2]) : '') + '</li>'; }).join('') + '</ul>');
        if ((l.tables || []).length) slides.push('<h2>Under the hood</h2><ul>' + l.tables.map(function (t) { return '<li><code>' + esc(t[0]) + '</code> — ' + E.inline(t[1]) + '</li>'; }).join('') + '</ul>');
        if ((l.pitfalls || []).length) slides.push('<h2>When it goes wrong</h2><ul>' + l.pitfalls.slice(0, 4).map(function (p) { return '<li><b>' + E.inline(p.s) + '</b><br><span class="muted">' + E.inline(p.f) + '</span></li>'; }).join('') + '</ul>');
        (l.quiz || []).slice(0, 3).forEach(function (q, i) { slides.push('<div class="eyebrow">Check yourself · ' + (i + 1) + '</div><h2>' + E.inline(q.q) + '</h2><ol type="A">' + q.o.map(function (o) { return '<li>' + E.inline(o) + '</li>'; }).join('') + '</ol><details><summary style="cursor:pointer;font-size:18px">Answer</summary><p><b>' + E.inline(q.o[q.a]) + '</b> — ' + E.inline(q.why) + '</p></details>'); });
        var i = 0, ov = document.createElement('div'); ov.className = 'present t-' + c.tone; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Presenting ' + l.title);
        function draw() { ov.innerHTML = '<div class="ph"><span class="eyebrow">Fusion Academy · ' + esc(c.code) + '</span><span style="flex:1"></span><span class="muted small">← → to move · Esc to close</span><button type="button" class="iconbtn" data-x="1" aria-label="Close">✕</button></div><div class="slide">' + slides[i] + '</div><div class="pf"><button type="button" class="btn ghost" data-d="-1"' + (i ? '' : ' disabled') + '>' + AC.ico('prev', 13) + '</button><div class="prog"><i style="width:' + Math.round((i + 1) / slides.length * 100) + '%"></i></div><span class="num small">' + (i + 1) + ' / ' + slides.length + '</span><button type="button" class="btn" data-d="1"' + (i + 1 < slides.length ? '' : ' disabled') + '>' + AC.ico('next', 13) + '</button></div>'; }
        function close() { document.removeEventListener('keydown', key); ov.remove(); }
        function key(e) { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight' || e.key === 'PageDown') { if (i + 1 < slides.length) { i++; draw(); } } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { if (i) { i--; draw(); } } }
        ov.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-x')) close(); else if (b.hasAttribute('data-d')) { i = Math.max(0, Math.min(slides.length - 1, i + (+b.getAttribute('data-d')))); draw(); } });
        document.addEventListener('keydown', key);
        draw(); document.body.appendChild(ov);
        try { if (ov.requestFullscreen) ov.requestFullscreen().catch(function () { }); } catch (e) { }
    };
})();
