/* Fusion Academy · the page (window.AC): shell, router (#home, #course-<id>, #lesson-<id> …), the line map, courses,
 * lessons with live labs on the pod, quizzes, scenarios, search and the table describer. academy-tools.js adds the
 * process maps, Follow a document, the exception clinic, simulators, flashcards, the exam, the glossary, the
 * landscape, team progress, the AI tutor and Present mode through AC.views / AC.ACT. */
(function () {
    'use strict';
    var A = window.ACADEMY, E = window.ACE, S = window.ACS;
    var AC = window.AC = { views: {}, ACT: {}, after: [], cache: {} };
    var esc = E.esc;
    function $(id) { return document.getElementById(id); }
    AC.$ = $;

    // ── icons (stroke icons, 24 px grid) ──────────────────────────
    var IC = {
        map: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6H14a4 4 0 0 1 0 8h-4a4 4 0 0 0 0 8"/>',
        book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M8 7h7"/>',
        flow: '<rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="4" width="6" height="5" rx="1"/><rect x="9" y="15" width="6" height="5" rx="1"/><path d="M9 6.5h6M18 9v3H12v3"/>',
        trace: '<circle cx="5" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="12" r="2"/><path d="M5 7v10M7 5h4a6 6 0 0 1 6 6M7 19h4a6 6 0 0 0 6-6"/>',
        alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.5"/>',
        sim: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
        cards: '<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/>',
        exam: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
        gloss: '<path d="M4 4h10l6 6v10H4z"/><path d="M14 4v6h6M8 14h8M8 17h5"/>',
        land: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M10 6.5h4a3 3 0 0 1 3 3V14"/>',
        team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
        tutor: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
        play: '<path d="M7 4l13 8-13 8z"/>',
        check: '<path d="M4 12l5 5L20 6"/>',
        copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
        db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
        present: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M12 16v4M8 20h8"/>',
        print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M7 14h10v7H7z"/>',
        ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
        path: '<path d="M5 20c0-6 14-4 14-10a4 4 0 0 0-8 0"/><circle cx="5" cy="20" r="1.5"/><circle cx="15" cy="4" r="1.5"/>',
        home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
        next: '<path d="M9 5l7 7-7 7"/>',
        prev: '<path d="M15 5l-7 7 7 7"/>',
        edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
        refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'
    };
    AC.ico = function (n, s) { return '<svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[n] || '') + '</svg>'; };

    // ── small UI helpers ──────────────────────────────────────────
    var toastT = null;
    AC.toast = function (msg) {
        var t = $('ac-toast'); if (!t) { t = document.createElement('div'); t.id = 'ac-toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
        t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200);
    };
    AC.modal = function (title, body, foot) {
        AC.closeModal();
        var bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'ac-modal';
        bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="mh"><h3>' + esc(title) + '</h3><button type="button" class="iconbtn" data-act="mclose" aria-label="Close">✕</button></div><div class="mb">' + body + '</div>' + (foot ? '<div class="mf">' + foot + '</div>' : '') + '</div>';
        bg.addEventListener('mousedown', function (e) { if (e.target === bg) AC.closeModal(); });
        document.body.appendChild(bg);
        return bg;
    };
    AC.closeModal = function () { var m = $('ac-modal'); if (m) m.remove(); };
    AC.ACT.mclose = function () { AC.closeModal(); };
    AC.copy = function (text, msg) {
        function fallback() { var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); AC.toast(msg || 'Copied'); } catch (e) { AC.toast('Select the text and copy it'); } ta.remove(); }
        try { var p = navigator.clipboard.writeText(text); if (p && p.then) p.then(function () { AC.toast(msg || 'Copied'); }, fallback); else fallback(); } catch (e) { fallback(); }
    };
    AC.fmtN = function (v) { if (v == null || v === '') return ''; var n = +v; if (isNaN(n) || typeof v === 'string' && /^0\d/.test(v)) return String(v); return Math.abs(n) >= 1000 || n % 1 ? n.toLocaleString(undefined, { maximumFractionDigits: 4 }) : String(n); };
    AC.when = function (t) { if (!t) return ''; var d = new Date(t); return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
    AC.inApp = S.hasHost();

    // ── content lookups ───────────────────────────────────────────
    AC.course = function (id) { return A.courses.filter(function (c) { return c.id === id; })[0]; };
    AC.find = function (lessonId) { return E.lesson(A.courses, lessonId); };
    AC.lessonCount = function () { return A.courses.reduce(function (n, c) { return n + c.lessons.length; }, 0); };
    var LEVEL = { 1: 'Foundation', 2: 'Practitioner', 3: 'Expert' };
    AC.level = function (n) { return LEVEL[n] || 'Foundation'; };

    // ── progress ──────────────────────────────────────────────────
    var P = S.load();
    AC.P = function () { return P; };
    AC.done = function (id) { return !!(P.lessons[id] && P.lessons[id].done); };
    AC.markSeen = function (id) { var l = P.lessons[id] = P.lessons[id] || {}; if (!l.seen) l.seen = Date.now(); P.last = id; S.save(); };
    AC.setDone = function (id, on) {
        var f = AC.find(id); if (!f) return;
        var l = P.lessons[id] = P.lessons[id] || {}; l.done = on ? Date.now() : null; S.save();
        S.sync('LESSON', id, f.course.id, on ? 'DONE' : 'OPEN', null, f.lesson.title);
        paintNav();
    };

    // ── shell: nav + header ───────────────────────────────────────
    function paintNav() {
        var pr = E.progress(A.courses, P.lessons), due = E.cardsDue(E.allCards(A.courses), P.cards).length, cur = location.hash.slice(1) || 'home';
        function a(href, label, ico, extra, tone) { return '<a href="#' + href + '"' + (tone ? ' class="t-' + tone + '"' : '') + ' data-nav="' + href + '">' + (ico ? AC.ico(ico) : '<span class="dot"></span>') + '<span>' + esc(label) + '</span>' + (extra != null ? '<span class="bdg">' + esc(extra) + '</span>' : '') + '</a>'; }
        $('nav').innerHTML = '<h6>Learn</h6>' + a('home', 'Line map', 'map', pr.pct + '%') +
            A.courses.map(function (c) { return a('course-' + c.id, c.short || c.title, null, pr.per[c.id].done + '/' + pr.per[c.id].total, c.tone); }).join('') +
            a('paths', 'Learning paths', 'path') +
            '<h6>Practise</h6>' + a('maps', 'Process maps', 'flow') + a('trace', 'Follow a document', 'trace') + a('sims', 'Simulators', 'sim') + a('cards', 'Flashcards', 'cards', due || null) + a('exam', 'Exam', 'exam') +
            '<h6>Reference</h6>' + a('clinic', 'Exception clinic', 'alert') + a('glossary', 'Glossary', 'gloss') + a('landscape', 'Your landscape', 'land') +
            '<h6>Together</h6>' + a('team', 'Team progress', 'team') + a('tutor', 'AI tutor', 'tutor');
        Array.prototype.forEach.call($('nav').querySelectorAll('a'), function (x) {
            var h = x.getAttribute('data-nav'), on = h === cur || (cur.indexOf('lesson-') === 0 && h === 'course-' + ((AC.find(cur.slice(7)) || {}).course || {}).id) || (cur.indexOf('map-') === 0 && h === 'maps') || (cur.indexOf('trace-') === 0 && h === 'trace') || (cur.indexOf('sim-') === 0 && h === 'sims') || (cur.indexOf('path-') === 0 && h === 'paths');
            x.classList.toggle('on', !!on);
        });
    }
    AC.paintNav = paintNav;
    function paintHeader() {
        var u = S.user(); $('who').textContent = u || 'Guest';
        $('avatar').textContent = u ? u.replace(/[^A-Za-z0-9]/g, ' ').trim().split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase() || u.slice(0, 2).toUpperCase() : '?';
        var pod = S.pod();
        Array.prototype.forEach.call($('pods').querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-pod') === pod); });
        if (!AC.inApp) { $('pods').title = 'Live labs run on the pod inside the Gray\'s WMS app'; }
    }
    $('pods').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; S.setPod(b.getAttribute('data-pod')); paintHeader(); AC.toast('Live labs now read ' + S.pod()); });

    // ── router ────────────────────────────────────────────────────
    AC.go = function (h) { if (location.hash.slice(1) === h) render(); else location.hash = h; };
    function render() {
        var h = location.hash.slice(1) || 'home', m = /^([a-z]+)(?:-(.+))?$/.exec(h) || ['', 'home'];
        var name = m[1], arg = m[2];
        var fn = AC.views[name] || AC.views.home;
        var html;
        try { html = fn(arg); } catch (err) { console.error(err); html = '<div class="note bad"><b>This page could not be drawn.</b> ' + esc(err.message) + '</div>'; }
        $('view').innerHTML = html || '';
        paintNav();
        window.scrollTo(0, 0);
        AC.after.splice(0).forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
        var t = document.title = (name === 'home' ? 'Fusion Academy' : ((document.querySelector('#view h1') || {}).textContent || 'Fusion Academy') + ' · Fusion Academy');
        return t;
    }
    AC.render = render;
    window.addEventListener('hashchange', render);

    // ── events ────────────────────────────────────────────────────
    document.addEventListener('click', function (e) {
        var el = e.target.closest('[data-act]'); if (!el) return;
        var f = AC.ACT[el.getAttribute('data-act')]; if (!f) return;
        if (el.tagName === 'A' && el.getAttribute('href') && el.getAttribute('href').charAt(0) === '#' && el.getAttribute('data-act') === 'lesson') return;   // plain link
        e.preventDefault(); f(el, e);
    });
    document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); var q = $('q'); if (q && q.offsetParent) q.focus(); else AC.go('glossary'); }
        if (e.key === 'Escape') { AC.closeModal(); hideSearch(); }
    });

    // glossary tooltips
    var tipEl = null;
    function showTip(el) {
        var k = el.getAttribute('data-g'), g = A.glossaryTerms[k] || A.glossaryTerms[Object.keys(A.glossaryTerms).filter(function (x) { return x.toLowerCase() === String(k).toLowerCase(); })[0]];
        if (!g) return;
        if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'ttip'; tipEl.setAttribute('role', 'tooltip'); document.body.appendChild(tipEl); }
        tipEl.innerHTML = '<b>' + esc(k) + '</b>' + esc(g.d || g);
        var r = el.getBoundingClientRect(); tipEl.hidden = false;
        var w = Math.min(340, window.innerWidth - 24), x = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
        tipEl.style.left = x + 'px'; tipEl.style.top = (r.bottom + 8 + 120 > window.innerHeight ? Math.max(8, r.top - 8 - tipEl.offsetHeight) : r.bottom + 8) + 'px';
    }
    function hideTip() { if (tipEl) tipEl.hidden = true; }
    document.addEventListener('mouseover', function (e) { var g = e.target.closest && e.target.closest('.gl'); if (g) showTip(g); else hideTip(); });
    document.addEventListener('focusin', function (e) { if (e.target.classList && e.target.classList.contains('gl')) showTip(e.target); });
    document.addEventListener('focusout', hideTip);

    // ── search ────────────────────────────────────────────────────
    var IDX = null, sel = 0, hits = [];
    function hideSearch() { var r = $('sres'); if (r) r.hidden = true; }
    function openHit(d) {
        hideSearch(); $('q').value = '';
        if (d.kind === 'lesson') AC.go('lesson-' + d.id);
        else if (d.kind === 'pitfall') { AC.go('lesson-' + d.lesson); AC.after.push(function () { var x = document.getElementById('s-when-it-goes-wrong'); if (x) x.scrollIntoView({ block: 'start' }); }); }
        else if (d.kind === 'table') AC.describe(d.id);
        else if (d.kind === 'term') { AC.go('glossary'); AC.after.push(function () { var x = document.querySelector('[data-term="' + CSS.escape(d.id) + '"]'); if (x) { x.scrollIntoView({ block: 'center' }); x.style.background = 'var(--accent-2)'; } }); }
        else if (d.kind === 'map') AC.go('map-' + d.id);
    }
    function paintHits() {
        var r = $('sres');
        if (!hits.length) { r.innerHTML = '<div class="muted small" style="padding:10px">Nothing matches — try a table name, an error message or a term.</div>'; r.hidden = false; return; }
        var K = { lesson: 'Lesson', pitfall: 'Error', table: 'Table', term: 'Term', map: 'Map' };
        r.innerHTML = hits.map(function (d, i) { return '<button type="button" data-i="' + i + '"' + (i === sel ? ' class="on"' : '') + '><span class="k">' + K[d.kind] + '</span><span><span class="tt">' + esc(d.title) + '</span><span class="ss">' + esc(d.sub || '') + '</span></span></button>'; }).join('');
        r.hidden = false;
    }
    $('q').addEventListener('input', function () { IDX = IDX || E.index(A); hits = E.search(IDX, this.value, 14); sel = 0; if (this.value.trim()) paintHits(); else hideSearch(); });
    $('q').addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); paintHits(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); paintHits(); e.preventDefault(); }
        else if (e.key === 'Enter' && hits[sel]) { openHit(hits[sel]); e.preventDefault(); }
    });
    $('sres').addEventListener('click', function (e) { var b = e.target.closest('button[data-i]'); if (b) openHit(hits[+b.getAttribute('data-i')]); });
    document.addEventListener('mousedown', function (e) { if (!e.target.closest('#search')) hideSearch(); });

    // ── results grid ──────────────────────────────────────────────
    /** a sortable, filterable table of rows into el (≤ 500 drawn) */
    AC.grid = function (el, cols, rows, opts) {
        opts = opts || {};
        var st = { sort: null, dir: 1, f: '' };
        function draw() {
            var list = rows;
            if (st.f) { var w = st.f.toLowerCase().split(/\s+/).filter(Boolean); list = list.filter(function (r) { var s = cols.map(function (c) { return r[c]; }).join(' ').toLowerCase(); return w.every(function (x) { return s.indexOf(x) >= 0; }); }); }
            if (st.sort) list = list.slice().sort(function (a, b) { var x = a[st.sort], y = b[st.sort], nx = +x, ny = +y; if (x == null) return 1; if (y == null) return -1; if (!isNaN(nx) && !isNaN(ny) && x !== '' && y !== '') return (nx - ny) * st.dir; return String(x).localeCompare(String(y)) * st.dir; });
            var shown = list.slice(0, 500);
            el.querySelector('.cnt').textContent = (list.length === rows.length ? rows.length.toLocaleString() + ' row' + (rows.length === 1 ? '' : 's') : list.length.toLocaleString() + ' of ' + rows.length.toLocaleString() + ' rows') + (list.length > 500 ? ' · first 500 shown' : '') + (opts.ms != null ? ' · ' + (opts.ms / 1000).toFixed(1) + ' s' : '') + (opts.src ? ' · ' + opts.src : '');
            el.querySelector('tbody').innerHTML = shown.map(function (r) { return '<tr>' + cols.map(function (c) { var v = r[c], n = v != null && v !== '' && !isNaN(+v) && !/^0\d/.test(String(v)); return '<td' + (n ? ' class="n"' : '') + ' title="' + esc(v == null ? '' : v) + '">' + esc(n ? AC.fmtN(v) : v == null ? '' : v) + '</td>'; }).join('') + '</tr>'; }).join('') || '<tr><td colspan="' + cols.length + '" class="muted">No rows.</td></tr>';
            Array.prototype.forEach.call(el.querySelectorAll('th'), function (th) { var c = th.getAttribute('data-c'); th.textContent = c + (st.sort === c ? (st.dir > 0 ? ' ▲' : ' ▼') : ''); });
        }
        el.innerHTML = '<div class="rbar"><span class="cnt"></span><span style="flex:1"></span><input type="search" placeholder="Filter rows" aria-label="Filter rows"><button type="button" class="btn sm ghost" data-g="csv">' + AC.ico('copy', 13) + ' Copy as CSV</button></div>' +
            '<div class="gwrap"><table class="g"><thead><tr>' + cols.map(function (c) { return '<th data-c="' + esc(c) + '">' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody></tbody></table></div>';
        el.querySelector('input').addEventListener('input', function () { st.f = this.value; draw(); });
        el.querySelector('thead').addEventListener('click', function (e) { var th = e.target.closest('th'); if (!th) return; var c = th.getAttribute('data-c'); if (st.sort === c) st.dir = -st.dir; else { st.sort = c; st.dir = 1; } draw(); });
        el.querySelector('[data-g="csv"]').addEventListener('click', function () { AC.copy(E.csv(cols, rows), rows.length + ' rows copied as CSV'); });
        draw();
    };

    // ── running SQL (labs, blocks, describe) ──────────────────────
    AC.notInApp = function (sql) {
        return '<div class="note warn"><b>Runs live inside the Gray\'s WMS app.</b> Open Fusion Academy from the app\'s Home page and this query runs read-only on ' + esc(S.pod()) + ' through the Fusion SQL runner. Until then, copy it into Fusion SQL or any SQL tool.</div>' + (sql ? '<pre class="code" style="margin-top:8px">' + esc(sql) + '</pre>' : '');
    };
    /** run read-only SQL into out (a .res container): grid, or the error with Describe buttons for the tables it reads */
    AC.runSql = function (out, sql, opts) {
        opts = opts || {};
        var ro = E.readOnly(sql);
        if (!ro.ok) { out.innerHTML = '<div class="note bad">' + esc(ro.why) + '</div>'; return Promise.resolve(null); }
        if (!AC.inApp) { out.innerHTML = AC.notInApp(); return Promise.resolve(null); }
        out.innerHTML = '<div class="muted small"><span class="spin"></span> Reading ' + esc(S.pod()) + '…</div>';
        return S.fusionSql(sql, opts.max || 500).then(function (r) {
            var cols = r.cols.length ? r.cols : (r.rows[0] ? Object.keys(r.rows[0]) : []);
            if (!r.rows.length) { out.innerHTML = '<div class="note">No rows on ' + esc(S.pod()) + '. ' + esc(opts.empty || 'That is an answer too — read the lab notes for what it means.') + '</div>'; return r; }
            AC.grid(out, cols, r.rows, { ms: r.ms, src: S.pod() });
            return r;
        }).catch(function (err) {
            var t = E.tablesOf(sql);
            out.innerHTML = '<div class="note bad"><b>Fusion answered with an error.</b> ' + esc(err.message || err) + '</div>' +
                '<div class="small muted" style="margin-top:6px">Pods differ by release and by what is licensed. Describe a table to see the columns your pod really has, then edit the query.</div>' +
                (t.length ? '<div class="chips" style="margin-top:6px">' + t.map(function (x) { return '<button type="button" class="chip tbl" data-act="describe" data-t="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' : '');
            return null;
        });
    };
    AC.toFusionSql = function (sql) {
        try { localStorage.setItem('fusionSql.editor', JSON.stringify(String(sql))); localStorage.setItem('fusionSql.tab', JSON.stringify('builder')); } catch (e) { }
        AC.copy(sql, 'SQL copied — opening Fusion SQL');
        if (AC.inApp) { try { window.open('../fusionsql/index.html', '_blank'); } catch (e) { } }
    };
    AC.describe = function (t) {
        t = String(t || '').toUpperCase();
        var sql = E.describeSql(t), body = '<p class="muted small" style="margin-top:0">The columns of <b class="mono">' + esc(t) + '</b> on ' + esc(S.pod()) + ', read from ALL_TAB_COLUMNS — the truth for your pod and release.</p><div class="res" id="desc-out" style="padding:0"></div><div class="res" id="desc-sample" style="padding:12px 0 0"></div>';
        AC.modal('Describe ' + t, body, '<button type="button" class="btn ghost" data-act="descSample" data-t="' + esc(t) + '">' + AC.ico('db', 14) + ' 20 sample rows</button><button type="button" class="btn ghost" data-act="fsql" data-sql="' + esc(E.sampleSql(t)) + '">' + AC.ico('ext', 14) + ' Open in Fusion SQL</button><button type="button" class="btn" data-act="mclose">Close</button>');
        var out = $('desc-out');
        if (!AC.inApp) { out.innerHTML = AC.notInApp(sql); return; }
        if (AC.cache['d:' + S.pod() + ':' + t]) { var c = AC.cache['d:' + S.pod() + ':' + t]; AC.grid(out, c.cols, c.rows, { src: S.pod() + ' · kept from earlier' }); return; }
        AC.runSql(out, sql, { max: 2000, empty: 'No such table on this pod (or the report user cannot see it). Search for similar names with the Discovery lab in the lesson.' }).then(function (r) { if (r && r.rows.length) AC.cache['d:' + S.pod() + ':' + t] = r; });
    };
    AC.ACT.describe = function (el) { AC.describe(el.getAttribute('data-t')); };
    AC.ACT.descSample = function (el) { var o = $('desc-sample'); if (o) AC.runSql(o, E.sampleSql(el.getAttribute('data-t')), { max: 20 }); };
    AC.ACT.fsql = function (el) { AC.toFusionSql(el.getAttribute('data-sql')); };

    // ── the line map (home) ───────────────────────────────────────
    /** octilinear path through points: straight, then 45° to the next point */
    function octi(p, q) {
        var dx = q[0] - p[0], dy = q[1] - p[1], ax = Math.abs(dx), ay = Math.abs(dy), sx = Math.sign(dx), sy = Math.sign(dy);
        if (ax === 0 || ay === 0 || ax === ay) return [q];
        if (ax > ay) return [[p[0] + sx * (ax - ay), p[1]], q];
        return [[p[0], p[1] + sy * (ay - ax)], q];
    }
    AC.metro = function (opts) {
        var L = A.lineMap; if (!L) return '';
        opts = opts || {};
        var pt = function (id) { var s = L.stations[id]; return s ? [s[0], s[1]] : null; };
        var used = {};
        Object.keys(L.lines).forEach(function (cid) { L.lines[cid].forEach(function (n) { if (typeof n === 'string') used[n] = (used[n] || 0) + 1; }); });
        var svg = '<svg class="metro" viewBox="0 0 ' + L.w + ' ' + L.h + '" role="img" aria-label="Line map of the six courses: each line is a course, each station a lesson">';
        // interchange passages first (under the lines)
        (L.links || []).forEach(function (k) {
            var a = pt(k[0]), b = pt(k[1]); if (!a || !b) return;
            svg += '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="var(--ink)" stroke-width="16" stroke-linecap="round"/><line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="var(--station)" stroke-width="9" stroke-linecap="round"/>';
        });
        Object.keys(L.lines).forEach(function (cid) {
            var c = AC.course(cid); if (!c) return;
            var nodes = L.lines[cid].map(function (n) { return typeof n === 'string' ? pt(n) : n; }).filter(Boolean), d = 'M' + nodes[0][0] + ' ' + nodes[0][1];
            for (var i = 1; i < nodes.length; i++) octi(nodes[i - 1], nodes[i]).forEach(function (q) { d += ' L' + q[0] + ' ' + q[1]; });
            svg += '<path class="ln" d="' + d + '" stroke="var(--c-' + cid + ')"/>';
        });
        // stations
        Object.keys(L.stations).forEach(function (id) {
            var f = AC.find(id); if (!f) return;
            var s = L.stations[id], x = s[0], y = s[1], side = s[2] || 'b', hub = used[id] > 1 || (L.links || []).some(function (k) { return k[0] === id || k[1] === id; });
            var done = AC.done(id), tone = f.course.id;
            var lx = side === 'r' ? x + 16 : side === 'l' ? x - 16 : x, ly = side === 't' ? y - 16 : side === 'b' ? y + 26 : y + 4, anchor = side === 'r' ? 'start' : side === 'l' ? 'end' : 'middle';
            if (side === 'tr') { lx = x + 10; ly = y - 14; anchor = 'start'; } if (side === 'tl') { lx = x - 10; ly = y - 14; anchor = 'end'; }
            if (side === 'br') { lx = x + 10; ly = y + 24; anchor = 'start'; } if (side === 'bl') { lx = x - 10; ly = y + 24; anchor = 'end'; }
            svg += '<g class="stn" tabindex="0" role="link" data-act="openStation" data-id="' + id + '" style="color:var(--c-' + tone + ')" aria-label="' + esc(f.lesson.title) + (done ? ' (done)' : '') + '">' +
                (hub ? '<circle class="ic" cx="' + x + '" cy="' + y + '" r="11"/>' + (done ? '<circle cx="' + x + '" cy="' + y + '" r="5" fill="var(--c-' + tone + ')"/>' : '')
                    : '<circle class="st' + (done ? ' done' : '') + '" cx="' + x + '" cy="' + y + '" r="8" stroke="var(--c-' + tone + ')"/>') +
                '<text class="lb" x="' + lx + '" y="' + ly + '" text-anchor="' + anchor + '">' + esc(f.lesson.short || f.lesson.title) + '</text></g>';
        });
        // line badges
        Object.keys(L.badges || {}).forEach(function (cid) {
            var c = AC.course(cid), b = L.badges[cid]; if (!c) return;
            var w = 12 + c.code.length * 10;
            svg += '<g data-act="openCourse" data-id="' + cid + '" style="cursor:pointer"><rect x="' + (b[0] - w / 2) + '" y="' + (b[1] - 12) + '" width="' + w + '" height="24" rx="12" fill="var(--c-' + cid + ')"/><text class="term" x="' + b[0] + '" y="' + (b[1] + 5) + '" text-anchor="middle">' + esc(c.code) + '</text></g>';
        });
        (L.notes || []).forEach(function (n) { svg += '<text class="lb2" x="' + n[0] + '" y="' + n[1] + '" text-anchor="' + (n[3] || 'middle') + '">' + esc(n[2]) + '</text>'; });
        return svg + '</svg>';
    };
    AC.ACT.openStation = function (el) { AC.go('lesson-' + el.getAttribute('data-id')); };
    AC.ACT.openCourse = function (el) { AC.go('course-' + el.getAttribute('data-id')); };
    document.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('g.stn')) { e.preventDefault(); AC.go('lesson-' + e.target.getAttribute('data-id')); } });

    // ── home ──────────────────────────────────────────────────────
    AC.views.home = function () {
        var pr = E.progress(A.courses, P.lessons), next = E.nextLesson(A.courses, P.lessons, P.path ? A.paths.filter(function (p) { return p.id === P.path; })[0] : null), nf = next && AC.find(next);
        var cards = E.allCards(A.courses), due = E.cardsDue(cards, P.cards).length, lastExam = P.exams[P.exams.length - 1];
        var nL = AC.lessonCount(), nLabs = 0, nPit = 0, nQ = 0;
        A.courses.forEach(function (c) { c.lessons.forEach(function (l) { nLabs += (l.labs || []).length; nPit += (l.pitfalls || []).length; nQ += (l.quiz || []).length; }); });
        var h = '<section class="hero"><div><div class="eyebrow" style="color:var(--ink-3)">Oracle Fusion Cloud SCM · ' + A.courses.length + ' courses · ' + nL + ' lessons</div>' +
            '<h1>Six lines, one supply chain.</h1><p class="lead">Every course below is a line on the map and every lesson a station. The white interchanges are where one module hands data to the next — an item reaching an organization, a receipt becoming on-hand, a transaction reaching costing, a transfer crossing legal entities. Those hand-offs are where most real problems sit, so this academy teaches them on purpose, with ' + nLabs + ' live labs that read your own pod.</p></div>' +
            '<div class="resume"><div class="row"><b>Your progress</b><span style="flex:1"></span><span class="num">' + pr.done + ' of ' + pr.total + ' lessons</span></div><div class="bar"><i style="width:' + pr.pct + '%"></i></div>' +
            (nf ? '<div class="row" style="margin-top:6px"><div style="min-width:0;flex:1"><div class="muted small">' + (P.last && AC.find(P.last) && !AC.done(P.last) ? 'Continue' : 'Next station') + ' · ' + esc(nf.course.title) + '</div><b style="font-family:var(--f-sign)">' + esc(nf.lesson.title) + '</b></div><a class="btn t-' + nf.course.tone + ' tone" href="#lesson-' + nf.lesson.id + '">' + AC.ico('play', 13) + ' Go</a></div>' : '<div class="note ok">Every lesson is done — take the exam.</div>') +
            '<div class="row small muted"><span>' + due + ' flashcard' + (due === 1 ? '' : 's') + ' due</span><span>·</span><span>' + (lastExam ? 'Last exam ' + lastExam.pct + ' %' : 'No exam yet') + '</span><span>·</span><span>' + nPit + ' exceptions in the clinic</span></div></div></section>' +
            '<div class="mapwrap">' + AC.metro() + '</div><div class="legend">' + A.courses.map(function (c) { return '<span class="t-' + c.tone + '"><i></i><b>' + esc(c.code) + '</b>' + esc(c.title) + '</span>'; }).join('') + '<span><b class="ich"></b>Interchange: a hand-off between modules</span></div>';
        h += '<section class="sec"><div class="sh"><h2>Courses</h2><p>' + nQ + ' quiz questions, ' + cards.length + ' flashcards and a scenario per course.</p></div><div class="cgrid">' + A.courses.map(function (c) {
            var p = pr.per[c.id];
            return '<a class="ccard t-' + c.tone + '" href="#course-' + c.id + '"><span class="code">' + esc(c.code) + ' LINE</span><h3>' + esc(c.title) + '</h3><p>' + esc(c.blurb) + '</p><span class="meta"><span>' + c.lessons.length + ' lessons</span><span>' + c.lessons.reduce(function (n, l) { return n + (l.mins || 20); }, 0) + ' min</span><span class="bar"><i style="width:' + p.pct + '%"></i></span><span class="num">' + p.pct + '%</span></span></a>';
        }).join('') + '</div></section>';
        h += '<section class="sec"><div class="sh"><h2>Practise on your own pod</h2><p>These read live data when the academy runs inside the app.</p></div><div class="grid3">' +
            prac('trace', 'trace', 'Follow a document', 'Type a purchase order, an item or a transfer order and watch it walk through Fusion table by table — and see exactly where it stopped.') +
            prac('clinic', 'alert', 'Exception clinic', 'Paste the error you see. The clinic finds the likely causes, the fix and the query that proves it on your pod.') +
            prac('sims', 'sim', 'Simulators', 'Average cost, standard cost variances, cycle count tolerances, item attributes, transfer pricing and a 3PL stock reconciliation — no pod needed.') + '</div></section>';
        h += '<section class="sec"><div class="sh"><h2>Learning paths</h2><p>Pick the path for your role; the map and the Next station follow it.</p></div>' + pathsHtml() + '</section>';
        return h;
        function prac(href, ico, t, d) { return '<a class="card" href="#' + href + '" style="text-decoration:none;color:var(--ink);display:grid;gap:6px"><span style="color:var(--accent)">' + AC.ico(ico, 22) + '</span><h3>' + esc(t) + '</h3><p class="muted" style="margin:0">' + esc(d) + '</p></a>'; }
    };
    function pathsHtml() {
        return '<div class="pathgrid">' + A.paths.map(function (p) {
            var done = p.lessons.filter(AC.done).length;
            return '<button type="button" class="pcard" data-act="openPath" data-id="' + p.id + '"' + (P.path === p.id ? ' style="border-color:var(--accent)"' : '') + '><span class="eyebrow" style="color:var(--ink-3)">' + esc(p.role) + (P.path === p.id ? ' · your path' : '') + '</span><b>' + esc(p.title) + '</b><span class="muted small">' + esc(p.blurb) + '</span><span class="dots">' +
                p.lessons.map(function (id) { var f = AC.find(id); return f ? '<i class="t-' + f.course.tone + (AC.done(id) ? ' d' : '') + '" title="' + esc(f.lesson.title) + '"></i>' : ''; }).join('') + '</span><span class="small muted">' + done + ' of ' + p.lessons.length + ' stations</span></button>';
        }).join('') + '</div>';
    }
    AC.ACT.openPath = function (el) { AC.go('path-' + el.getAttribute('data-id')); };
    AC.views.paths = function () { return '<div class="eyebrow" style="color:var(--ink-3)">Learn</div><h1>Learning paths</h1><p class="lead">Curated routes across the lines for each role. Choose one and the home page sends you to its next station.</p><div class="sec">' + pathsHtml() + '</div>'; };
    AC.views.path = function (id) {
        var p = A.paths.filter(function (x) { return x.id === id; })[0]; if (!p) return AC.views.paths();
        return '<div class="crumbs"><a href="#paths">Learning paths</a> › ' + esc(p.title) + '</div><div class="eyebrow" style="color:var(--ink-3)">' + esc(p.role) + '</div><h1>' + esc(p.title) + '</h1><p class="lead">' + esc(p.blurb) + '</p>' +
            '<div class="row" style="margin:14px 0"><button type="button" class="btn" data-act="setPath" data-id="' + p.id + '">' + (P.path === p.id ? AC.ico('check', 13) + ' This is your path' : 'Make this my path') + '</button>' + (P.path === p.id ? '<button type="button" class="btn ghost" data-act="setPath" data-id="">Leave the path</button>' : '') + '</div>' +
            '<div class="lessons">' + p.lessons.map(function (lid) { var f = AC.find(lid); if (!f) return ''; return lessonRow(f.lesson, f.course); }).join('') + '</div>';
    };
    AC.ACT.setPath = function (el) { P.path = el.getAttribute('data-id') || null; S.save(); AC.toast(P.path ? 'Path chosen — the home page follows it' : 'Path left'); render(); };

    // ── course ────────────────────────────────────────────────────
    function lessonRow(l, c) {
        var d = AC.done(l.id), q = P.lessons[l.id] && P.lessons[l.id].quiz;
        return '<a class="lrow t-' + c.tone + (d ? ' done' : '') + '" href="#lesson-' + l.id + '"><span class="stn"></span><span><b>' + esc(l.title) + '</b><small>' + esc(l.goal) + '</small></span><span class="lvl">' + AC.level(l.level) + ' · ' + (l.mins || 20) + ' min' + (q != null ? ' · quiz ' + q + '%' : '') + (d ? ' · done' : '') + '</span></a>';
    }
    AC.views.course = function (id) {
        var c = AC.course(id); if (!c) return AC.views.home();
        var p = E.progress(A.courses, P.lessons).per[c.id], sc = P.scen[c.id];
        return '<div class="t-' + c.tone + '"><div class="crumbs"><a href="#home">Line map</a> › ' + esc(c.title) + '</div>' +
            '<div class="cband"><div class="eyebrow">' + esc(c.code) + ' line · ' + c.lessons.length + ' stations</div><h1>' + esc(c.title) + '</h1><p class="lead" style="margin:0">' + esc(c.intro || c.blurb) + '</p>' +
            '<div class="row" style="margin-top:14px"><a class="btn tone" href="#lesson-' + (c.lessons.filter(function (l) { return !AC.done(l.id); })[0] || c.lessons[0]).id + '">' + AC.ico('play', 13) + ' ' + (p.done ? 'Continue' : 'Start the line') + '</a>' +
            (c.scenario ? '<a class="btn ghost" href="#course-' + c.id + '" data-act="scenario" data-id="' + c.id + '">Run the scenario' + (sc != null ? ' · best ' + sc + '%' : '') + '</a>' : '') +
            (AC.inApp ? '<button type="button" class="btn ghost" data-act="printCourse" data-id="' + c.id + '">' + AC.ico('print', 13) + ' Print handout</button>' : '') + '<span class="muted small">' + p.done + ' of ' + p.total + ' done' + (p.quiz != null ? ' · quiz average ' + p.quiz + '%' : '') + '</span></div></div>' +
            '<div class="grid2 sec" style="margin-top:20px"><div class="card"><h3>You will be able to</h3><ul class="ul2">' + (c.outcomes || []).map(function (o) { return '<li>' + E.inline(o) + '</li>'; }).join('') + '</ul></div>' +
            '<div class="card"><h3>Who it is for</h3><ul class="ul2">' + (c.audience || []).map(function (o) { return '<li>' + E.inline(o) + '</li>'; }).join('') + '</ul>' + (c.prereq ? '<h3 style="margin-top:14px">Before you start</h3><p class="muted" style="margin:4px 0 0">' + E.inline(c.prereq) + '</p>' : '') + '</div></div>' +
            '<section class="sec"><div class="sh"><h2>Stations</h2><p>In order — each builds on the one before.</p></div><div class="lessons">' + c.lessons.map(function (l) { return lessonRow(l, c); }).join('') + '</div></section>' +
            '<section class="sec" id="scenario-box"></section></div>';
    };

    // ── lesson ────────────────────────────────────────────────────
    AC.views.lesson = function (id) {
        var f = AC.find(id); if (!f) return '<div class="note bad">No lesson ' + esc(id) + '.</div>' + AC.views.home();
        var c = f.course, l = f.lesson, i = f.index, prev = c.lessons[i - 1], next = c.lessons[i + 1];
        AC.markSeen(id);
        var n = 0, blocks = [];
        function block(id2, title, html) { if (!html) return; n++; blocks.push({ id: id2, title: title }); return '<section class="block" id="' + id2 + '"><h2><span class="n">' + n + '</span>' + esc(title) + '</h2>' + html + '</section>'; }
        var heads = E.headings(l.body);
        var tasks = (l.setup || []).map(function (t) { return '<div class="taskrow"><b>' + esc(t[0]) + '</b><div>' + (t[1] ? '<span class="navp">' + t[1].split(/\s*›\s*/).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('<i>›</i>') + '</span>' : '') + (t[2] ? '<p>' + E.inline(t[2]) + '</p>' : '') + '</div></div>'; }).join('');
        var work = (l.work || []).map(function (t) { return '<div class="taskrow"><b>' + esc(t[0]) + '</b><div>' + (t[1] ? '<span class="navp">' + t[1].split(/\s*›\s*/).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('<i>›</i>') + '</span>' : '') + (t[2] ? '<p>' + E.inline(t[2]) + '</p>' : '') + '</div></div>'; }).join('');
        var inFusion = (tasks ? '<h3 style="margin:0 0 8px">Setup tasks</h3><div class="tasks">' + tasks + '</div>' : '') + (work ? '<h3 style="margin:18px 0 8px">Day-to-day work</h3><div class="tasks">' + work + '</div>' : '') +
            (tasks ? '<p class="small muted" style="margin-top:10px">Search the task name in <b>Setup and Maintenance</b> (Tasks › Search). Offering and functional-area names vary slightly by release.</p>' : '');
        var dm = (l.tables || []).length ? '<div class="dm">' + l.tables.map(function (t) { return '<div class="dmrow"><span><button type="button" class="chip tbl" data-act="describe" data-t="' + esc(t[0]) + '">' + esc(t[0]) + '</button></span><span class="muted">' + E.inline(t[1]) + '</span></div>'; }).join('') + '</div>' : '';
        var jobs = (l.jobs || []).length ? '<h3 style="margin:18px 0 8px">Scheduled processes</h3><div class="dm">' + l.jobs.map(function (t) { return '<div class="dmrow"><span><span class="chip job">' + esc(t[0]) + '</span></span><span class="muted">' + E.inline(t[1]) + '</span></div>'; }).join('') + '</div>' : '';
        var ints = ((l.fbdi || []).length || (l.rest || []).length) ? '<h3 style="margin:18px 0 8px">Load and integrate</h3><div class="chips">' + (l.fbdi || []).map(function (x) { return '<span class="chip fbdi" title="FBDI template — Data Loading › Fusion FBDI Templates">' + esc(x) + '</span>'; }).join('') + (l.rest || []).map(function (x) { return '<span class="chip rest" title="REST resource /fscmRestApi/resources/…/' + esc(x) + '">' + esc(x) + '</span>'; }).join('') + '</div>' +
            (AC.inApp ? '<p class="small muted" style="margin-top:8px">The FBDI templates and REST resources open in <a href="../dataload/index.html">Data Loading</a> (Fusion FBDI Templates · Fusion API).</p>' : '') : '';
        var labs = (l.labs || []).map(function (lab, k) { return labHtml(l, lab, k); }).join('');
        var pits = (l.pitfalls || []).map(function (p, k) { return pitHtml(l, p, k); }).join('');
        var quiz = (l.quiz || []).length ? quizHtml(l) : '';
        var html = '<div class="lesson t-' + c.tone + '"><div>' +
            '<div class="crumbs"><a href="#home">Line map</a> › <a href="#course-' + c.id + '">' + esc(c.title) + '</a> › Station ' + (i + 1) + ' of ' + c.lessons.length + '</div>' +
            '<div class="lhead"><div class="eyebrow">' + esc(c.code) + ' · ' + AC.level(l.level) + '</div><h1>' + esc(l.title) + '</h1><div class="meta"><span>' + (l.mins || 20) + ' min</span><span>' + (l.tables || []).length + ' tables</span><span>' + (l.labs || []).length + ' live labs</span><span>' + (l.pitfalls || []).length + ' exceptions</span><span>' + (l.quiz || []).length + ' questions</span></div></div>' +
            '<div class="goal"><b>After this station</b>' + E.inline(l.goal) + '</div>' +
            (l.story ? '<div class="story"><b class="k">On the floor</b>' + E.inline(l.story) + '</div>' : '') +
            '<article class="art">' + E.md(l.body) + '</article>';
        html += [block('s-in-fusion', 'In Fusion: where you do it', inFusion), block('s-under-the-hood', 'Under the hood', dm + jobs + ints), block('s-live-labs', 'Live labs on your pod', labs ? '<p class="muted" style="margin-top:0">Read-only queries on <b>' + esc(S.pod()) + '</b>. Change the pod in the header. A query that fails is a lesson too: describe the table and fix it.</p>' + labs : ''),
            block('s-when-it-goes-wrong', 'When it goes wrong', pits), block('s-check-yourself', 'Check yourself', quiz)].filter(Boolean).join('');
        html += '<div class="row sec" style="justify-content:space-between">' + (prev ? '<a class="btn ghost" href="#lesson-' + prev.id + '">' + AC.ico('prev', 13) + ' ' + esc(prev.title) + '</a>' : '<a class="btn ghost" href="#course-' + c.id + '">' + AC.ico('prev', 13) + ' ' + esc(c.title) + '</a>') +
            (next ? '<a class="btn tone" href="#lesson-' + next.id + '">' + esc(next.title) + ' ' + AC.ico('next', 13) + '</a>' : '<a class="btn tone" href="#course-' + c.id + '">Back to the line ' + AC.ico('next', 13) + '</a>') + '</div></div>';
        var rel = (l.links || []).map(AC.find).filter(Boolean);
        html += '<aside class="rail">' +
            '<div class="card"><h4>Your station</h4><button type="button" class="btn ' + (AC.done(id) ? 'ghost' : 'tone') + '" data-act="toggleDone" data-id="' + id + '" style="width:100%;justify-content:center">' + (AC.done(id) ? AC.ico('check', 13) + ' Done — undo' : 'Mark as done') + '</button>' +
            '<div class="small muted" style="margin-top:8px">' + (P.lessons[id] && P.lessons[id].quiz != null ? 'Best quiz score ' + P.lessons[id].quiz + '%' : 'Quiz not taken yet') + '</div></div>' +
            '<div class="card toc"><h4>On this page</h4>' + heads.map(function (x) { return '<a href="#lesson-' + id + '" data-act="jump" data-to="' + x.id + '">' + esc(x.text) + '</a>'; }).join('') + blocks.map(function (b) { return '<a href="#lesson-' + id + '" data-act="jump" data-to="' + b.id + '">' + esc(b.title) + '</a>'; }).join('') + '</div>' +
            '<div class="card"><h4>Use it</h4><div class="stack" style="gap:8px"><button type="button" class="btn ghost" data-act="present" data-id="' + id + '">' + AC.ico('present', 13) + ' Present as slides</button>' +
            '<button type="button" class="btn ghost" data-act="askTutor" data-id="' + id + '">' + AC.ico('tutor', 13) + ' Ask the AI tutor</button>' + (AC.inApp ? '<button type="button" class="btn ghost" data-act="printLesson">' + AC.ico('print', 13) + ' Print this station</button>' : '') + '</div></div>' +
            (rel.length ? '<div class="card"><h4>Interchanges</h4>' + rel.map(function (r) { return '<a class="t-' + r.course.tone + '" href="#lesson-' + r.lesson.id + '" style="display:flex;gap:8px;align-items:flex-start;padding:4px 0;text-decoration:none;color:var(--ink)"><span style="width:10px;height:10px;border-radius:50%;background:var(--tone);flex:none;margin-top:7px"></span><span>' + esc(r.lesson.title) + '<br><span class="small muted">' + esc(r.course.title) + '</span></span></a>'; }).join('') + '</div>' : '') +
            '</aside></div>';
        AC.after.push(function () { wireLesson(l); });
        return html;
    };
    AC.ACT.jump = function (el) { var t = document.getElementById(el.getAttribute('data-to')); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    AC.ACT.toggleDone = function (el) {
        var id = el.getAttribute('data-id'), y = window.scrollY; AC.setDone(id, !AC.done(id)); AC.toast(AC.done(id) ? 'Station done' : 'Marked as not done');
        render(); window.scrollTo(0, y);
    };
    AC.ACT.printLesson = function () { window.print(); };

    function labHtml(l, lab, k) {
        var params = (lab.params || []).map(function (p) { return '<label class="f">' + esc(p.l) + '<input type="text" id="lp-' + l.id + '-' + k + '-' + p.n + '" value="' + esc(p.d == null ? '' : p.d) + '" placeholder="' + esc(p.ph || '') + '"></label>'; }).join('');
        return '<div class="lab" data-lab="' + k + '"><div class="lh"><span class="eyebrow">' + (lab.kind === 'discover' ? 'Discovery lab' : 'Lab ' + (k + 1)) + '</span><b>' + esc(lab.title) + '</b>' + (lab.why ? '<p>' + E.inline(lab.why) + '</p>' : '') + '</div>' +
            '<div class="lb">' + (params ? '<div class="params">' + params + '</div>' : '') +
            '<textarea class="code" id="ls-' + l.id + '-' + k + '" spellcheck="false" readonly rows="' + Math.min(14, Math.max(4, lab.sql.split('\n').length + 1)) + '" aria-label="Lab SQL">' + esc(lab.sql) + '</textarea>' +
            '<div class="row"><button type="button" class="btn" data-act="runLab" data-l="' + l.id + '" data-k="' + k + '">' + AC.ico('play', 12) + ' Run on ' + esc(S.pod()) + '</button><button type="button" class="btn ghost" data-act="editLab" data-l="' + l.id + '" data-k="' + k + '">' + AC.ico('edit', 12) + ' Edit</button>' +
            '<button type="button" class="btn ghost" data-act="copyLab" data-l="' + l.id + '" data-k="' + k + '">' + AC.ico('copy', 12) + ' Copy</button>' + (AC.inApp ? '<button type="button" class="btn ghost" data-act="labFsql" data-l="' + l.id + '" data-k="' + k + '">' + AC.ico('ext', 12) + ' Open in Fusion SQL</button>' : '') + '</div>' +
            (lab.read ? '<div class="note"><b>Reading the result.</b> ' + E.inline(lab.read) + '</div>' : '') + '</div><div class="out res" id="lo-' + l.id + '-' + k + '" hidden></div></div>';
    }
    function labSql(lid, k) {
        var f = AC.find(lid), lab = f.lesson.labs[k], vars = {};
        (lab.params || []).forEach(function (p) { var el = $('lp-' + lid + '-' + k + '-' + p.n); vars[p.n] = el ? el.value.trim() : (p.d || ''); });
        var ta = $('ls-' + lid + '-' + k);
        return E.fill(ta ? ta.value : lab.sql, vars);
    }
    AC.ACT.runLab = function (el) {
        var lid = el.getAttribute('data-l'), k = +el.getAttribute('data-k'), f = labSql(lid, k), out = $('lo-' + lid + '-' + k);
        out.hidden = false;
        if (f.missing.length) { out.innerHTML = '<div class="note warn">Fill in ' + f.missing.join(', ') + '.</div>'; return; }
        var lab = AC.find(lid).lesson.labs[k];
        AC.runSql(out, f.sql, { max: lab.max || 500, empty: lab.empty });
    };
    AC.ACT.editLab = function (el) { var ta = $('ls-' + el.getAttribute('data-l') + '-' + el.getAttribute('data-k')); ta.readOnly = !ta.readOnly; if (!ta.readOnly) ta.focus(); el.innerHTML = AC.ico('edit', 12) + (ta.readOnly ? ' Edit' : ' Done editing'); };
    AC.ACT.copyLab = function (el) { AC.copy(labSql(el.getAttribute('data-l'), +el.getAttribute('data-k')).sql, 'SQL copied'); };
    AC.ACT.labFsql = function (el) { AC.toFusionSql(labSql(el.getAttribute('data-l'), +el.getAttribute('data-k')).sql); };
    // ```sql blocks inside the lesson text
    AC.ACT.runblock = function (el) {
        var blk = el.closest('.sqlblk'), sql = blk.querySelector('pre').textContent, out = blk.querySelector('.res');
        if (!out) { out = document.createElement('div'); out.className = 'res'; out.style.padding = '10px 0 0'; blk.appendChild(out); }
        AC.runSql(out, sql);
    };
    AC.ACT.copyblock = function (el) { AC.copy(el.closest('.sqlblk').querySelector('pre').textContent, 'SQL copied'); };

    function pitHtml(l, p, k) {
        return '<div class="pit" id="pit-' + l.id + '-' + k + '"><div class="sym">' + E.inline(p.s) + '</div><dl><dt>Cause</dt><dd>' + E.inline(p.c) + '</dd><dt>Fix</dt><dd>' + E.inline(p.f) + '</dd>' + (p.prevent ? '<dt>Prevent</dt><dd>' + E.inline(p.prevent) + '</dd>' : '') + '</dl>' +
            (p.sql ? '<div class="row"><button type="button" class="btn sm ghost" data-act="runPit" data-l="' + l.id + '" data-k="' + k + '">' + AC.ico('db', 12) + ' Check on ' + esc(S.pod()) + '</button><button type="button" class="btn sm ghost" data-act="copyPit" data-l="' + l.id + '" data-k="' + k + '">' + AC.ico('copy', 12) + ' Copy the check</button></div><div class="res" id="po-' + l.id + '-' + k + '" style="padding:0" hidden></div>' : '') + '</div>';
    }
    AC.pitHtml = pitHtml;
    AC.ACT.runPit = function (el) { var f = AC.find(el.getAttribute('data-l')), p = f.lesson.pitfalls[+el.getAttribute('data-k')], out = $('po-' + f.lesson.id + '-' + el.getAttribute('data-k')); out.hidden = false; AC.runSql(out, p.sql, { empty: 'Nothing found — this cause is not the one on your pod.' }); };
    AC.ACT.copyPit = function (el) { var f = AC.find(el.getAttribute('data-l')); AC.copy(f.lesson.pitfalls[+el.getAttribute('data-k')].sql, 'Check copied'); };

    function quizHtml(l) {
        return '<div class="quiz" id="quiz-' + l.id + '">' + l.quiz.map(function (q, i) {
            return '<div class="q" data-q="' + i + '"><b>' + (i + 1) + '. ' + E.inline(q.q) + '</b>' + q.o.map(function (o, j) { return '<label class="opt"><input type="radio" name="q-' + l.id + '-' + i + '" value="' + j + '"><span>' + E.inline(o) + '</span></label>'; }).join('') + '<div class="why" hidden></div></div>';
        }).join('') + '<div class="row"><button type="button" class="btn tone" data-act="checkQuiz" data-id="' + l.id + '">Check my answers</button><button type="button" class="btn ghost" data-act="resetQuiz" data-id="' + l.id + '">Clear</button><span class="score" id="qs-' + l.id + '"></span></div></div>';
    }
    AC.ACT.checkQuiz = function (el) {
        var id = el.getAttribute('data-id'), f = AC.find(id), qs = f.lesson.quiz, ans = qs.map(function (q, i) { var x = document.querySelector('input[name="q-' + id + '-' + i + '"]:checked'); return x ? +x.value : null; });
        if (ans.some(function (a) { return a == null; })) { AC.toast('Answer every question first'); return; }
        var s = E.score(qs, ans);
        qs.forEach(function (q, i) {
            var box = document.querySelector('#quiz-' + id + ' .q[data-q="' + i + '"]');
            Array.prototype.forEach.call(box.querySelectorAll('.opt'), function (o, j) { o.classList.toggle('right', j === q.a); o.classList.toggle('wrong', j === ans[i] && j !== q.a); });
            var w = box.querySelector('.why'); w.hidden = false; w.innerHTML = (ans[i] === q.a ? '<b style="color:var(--ok)">Right.</b> ' : '<b style="color:var(--bad)">Not quite.</b> ') + E.inline(q.why);
        });
        $('qs-' + id).textContent = s.right + ' / ' + s.total;
        var l = P.lessons[id] = P.lessons[id] || {}; if (l.quiz == null || s.pct > l.quiz) l.quiz = s.pct;
        if (s.pct >= 80 && !l.done) { l.done = Date.now(); AC.toast('Quiz passed — station marked as done'); S.sync('LESSON', id, f.course.id, 'DONE', null, f.lesson.title); }
        S.save(); S.sync('QUIZ', id, f.course.id, s.pct >= 80 ? 'PASS' : 'TRY', l.quiz, f.lesson.title); paintNav();
    };
    AC.ACT.resetQuiz = function (el) { var id = el.getAttribute('data-id'); Array.prototype.forEach.call(document.querySelectorAll('#quiz-' + id + ' input'), function (x) { x.checked = false; }); Array.prototype.forEach.call(document.querySelectorAll('#quiz-' + id + ' .opt'), function (o) { o.classList.remove('right', 'wrong'); }); Array.prototype.forEach.call(document.querySelectorAll('#quiz-' + id + ' .why'), function (w) { w.hidden = true; }); $('qs-' + id).textContent = ''; };

    function wireLesson() { /* chips and buttons work through the delegated handlers */ }

    // ── scenario (one branching story per course) ─────────────────
    AC.ACT.scenario = function (el) {
        var c = AC.course(el.getAttribute('data-id')); if (!c || !c.scenario) return;
        var box = $('scenario-box'), sc = c.scenario, st = { i: 0, marks: [], picked: null };
        function draw() {
            var step = sc.steps[st.i], done = st.i >= sc.steps.length;
            var trail = '<div class="trail">' + sc.steps.map(function (_, i) { return '<i class="' + (st.marks[i] == null ? '' : st.marks[i] ? 'ok' : 'no') + '"></i>'; }).join('') + '</div>';
            if (done) {
                var right = st.marks.filter(Boolean).length, pct = Math.round(right / sc.steps.length * 100);
                if (P.scen[c.id] == null || pct > P.scen[c.id]) { P.scen[c.id] = pct; S.save(); }
                S.sync('SCENARIO', c.id, c.id, pct >= 70 ? 'PASS' : 'TRY', pct, sc.title);
                box.innerHTML = '<div class="scn t-' + c.tone + '"><div class="sc-h"><div class="eyebrow">Scenario · result</div><h3>' + esc(sc.title) + '</h3></div><div class="sc-b">' + trail + '<div class="score">' + right + ' of ' + sc.steps.length + ' first-time right</div><p style="margin:0">' + E.inline(pct >= 70 ? sc.win || 'You handled it the way an experienced consultant would.' : sc.lose || 'Read the feedback again, then run it once more.') + '</p><div class="row"><button type="button" class="btn ghost" data-act="scenario" data-id="' + c.id + '">Run it again</button></div></div></div>';
                return;
            }
            box.innerHTML = '<div class="scn t-' + c.tone + '"><div class="sc-h"><div class="eyebrow">Scenario · step ' + (st.i + 1) + ' of ' + sc.steps.length + '</div><h3>' + esc(sc.title) + '</h3>' + (st.i === 0 && sc.intro ? '<p class="muted" style="margin:6px 0 0">' + E.inline(sc.intro) + '</p>' : '') + '</div><div class="sc-b">' + trail +
                '<p style="margin:0;font-size:16px">' + E.inline(step.text) + '</p>' + (st.picked == null ? step.choices.map(function (ch, j) { return '<button type="button" class="choice" data-j="' + j + '">' + E.inline(ch.t) + '</button>'; }).join('')
                    : '<div class="fb ' + (step.choices[st.picked].ok ? 'ok' : 'no') + '"><b>' + (step.choices[st.picked].ok ? 'Good call.' : 'Not the best move.') + '</b> ' + E.inline(step.choices[st.picked].fb) + '</div>' + (step.choices[st.picked].ok ? '' : '<div class="small muted">Better: ' + E.inline((step.choices.filter(function (x) { return x.ok; })[0] || {}).t || '') + '</div>') + '<div class="row"><button type="button" class="btn tone" data-next="1">' + (st.i + 1 < sc.steps.length ? 'Next step' : 'See the result') + '</button></div>') + '</div></div>';
        }
        box.onclick = function (e) {
            var b = e.target.closest('button'); if (!b || b.hasAttribute('data-act')) return;
            if (b.hasAttribute('data-j')) { st.picked = +b.getAttribute('data-j'); st.marks[st.i] = !!sc.steps[st.i].choices[st.picked].ok; draw(); }
            else if (b.hasAttribute('data-next')) { st.i++; st.picked = null; draw(); }
        };
        draw();
        box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    // ── print a course handout (in the app) ───────────────────────
    AC.ACT.printCourse = function (el) {
        var c = AC.course(el.getAttribute('data-id'));
        var css = Array.prototype.map.call(document.querySelectorAll('link[rel=stylesheet]'), function (l) { return '<link rel="stylesheet" href="' + l.href + '">'; }).join('');
        var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(c.title) + '</title>' + css + '<style>body{background:#fff;color:#111;padding:24px} .sqlbar,.btn{display:none} h1{margin-bottom:8px} .lessonp{page-break-before:always}</style></head><body class="t-' + c.tone + '">' +
            '<h1>' + esc(c.title) + '</h1><p>' + esc(c.intro || c.blurb) + '</p><h3>Outcomes</h3><ul>' + (c.outcomes || []).map(function (o) { return '<li>' + E.inline(o) + '</li>'; }).join('') + '</ul>' +
            c.lessons.map(function (l) { return '<div class="lessonp art"><div class="eyebrow">' + esc(c.code) + ' · ' + AC.level(l.level) + '</div><h1>' + esc(l.title) + '</h1><p><b>Goal:</b> ' + E.inline(l.goal) + '</p>' + E.md(l.body) + ((l.setup || []).length ? '<h2>Setup tasks</h2><ul>' + l.setup.map(function (t) { return '<li><b>' + esc(t[0]) + '</b> — ' + esc(t[1] || '') + (t[2] ? ': ' + E.inline(t[2]) : '') + '</li>'; }).join('') + '</ul>' : '') + ((l.tables || []).length ? '<h2>Tables</h2><ul>' + l.tables.map(function (t) { return '<li><code>' + esc(t[0]) + '</code> — ' + E.inline(t[1]) + '</li>'; }).join('') + '</ul>' : '') + ((l.pitfalls || []).length ? '<h2>When it goes wrong</h2>' + l.pitfalls.map(function (p) { return '<p><b>' + E.inline(p.s) + '</b><br>Cause: ' + E.inline(p.c) + '<br>Fix: ' + E.inline(p.f) + '</p>'; }).join('') : '') + '</div>'; }).join('') + '</body></html>';
        var fr = document.createElement('iframe'); fr.style.position = 'fixed'; fr.style.width = '0'; fr.style.height = '0'; fr.style.border = '0'; document.body.appendChild(fr);
        fr.srcdoc = html; fr.onload = function () { setTimeout(function () { try { fr.contentWindow.print(); } catch (e) { } setTimeout(function () { fr.remove(); }, 2000); }, 600); };
    };

    // ── boot ──────────────────────────────────────────────────────
    AC.boot = function () {
        paintHeader();
        if (!location.hash) history.replaceState(null, '', '#home');
        render();
        S.pull().then(function (changed) { if (changed) render(); });
    };
    // every script (academy-tools.js adds views) is parsed before the first draw
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { AC.boot(); });
    else setTimeout(function () { AC.boot(); }, 0);
})();
