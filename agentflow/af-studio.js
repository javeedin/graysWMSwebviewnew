// ============================================================================
// Agent Flow — the studio (window.AF): flows list, palette, canvas, inspector, run console, undo / redo, copy / paste,
// validation, run / test / run-from-here, drafts kept on this PC until saved.
// ============================================================================
(function () {
    'use strict';
    var C = window.AFC, E = window.AFE, H = window.AFH, S = window.AFS, R = window.AFR, U = window.AFU, esc = U.esc;
    var AF = window.AF = { flow: null, flows: [], dirty: false, undo: [], redo: [], tab: 'settings', con: 'log', watch: null, lastCtx: null, issues: [] };
    var cv;

    // ── boot ────────────────────────────────────────────────────────────────
    AF.init = function () {
        cv = AF.canvas = new window.AFCanvas(U.$('#cv'), {
            onSelect: function () { AF.renderInspector(); },
            onChange: function () { AF.changed(); },
            onBeforeChange: function () { AF.snap(); },
            onConnect: function (from, port, to) { AF.connect(from, port, to); },
            onQuickAdd: function (src, world, client) { AF.quickAdd(client, function (type) { AF.addNode(type, world, src); }); },
            onDropType: function (type, world) { AF.addNode(type, world); },
            onDeleteEdge: function (id) { AF.deleteEdge(id); },
            onInsert: function (id, client) { AF.quickAdd(client, function (type) { AF.insertOnEdge(id, type); }); },
            onNodeTool: function (act, id) { AF.nodeTool(act, id); },
            onOpenNode: function () { var t = U.$('#ins input.title'); if (t) { t.focus(); t.select(); } },
            onLayout: function () { AF.tidy(); }
        });
        AF.palette(); AF.console();
        try { if (localStorage.getItem('af.compact') === '1' || (localStorage.getItem('af.compact') == null && innerWidth < 1400)) document.body.classList.add('compact'); } catch (e) { }
        U.$('#f-new').onclick = function () { AF.newMenu(U.$('#f-new')); };
        U.$('#f-ai').onclick = function () { window.AFAI.build(); };
        U.$('#f-q').oninput = function () { AF.renderList(); };
        U.$$('#tabs button').forEach(function (b) { b.onclick = function () { AF.view(b.getAttribute('data-view')); }; });
        document.addEventListener('keydown', AF.keys);
        window.addEventListener('beforeunload', function (e) { if (AF.dirty) { e.preventDefault(); e.returnValue = ''; } });
        R.on(AF.onRun);
        AF.blank();
        AF.loadList().then(function () {
            var last = null; try { last = localStorage.getItem('af.last'); } catch (e) { }
            var hash = decodeURIComponent((location.hash || '').replace(/^#/, ''));
            var want = hash.indexOf('flow=') === 0 ? hash.slice(5) : last;
            if (want && AF.flows.some(function (f) { return f.key === want; })) AF.open(want);
        });
        AF.chips(); setInterval(AF.chips, 60000);
        if (H.hasHost()) { R.sched.start(); setTimeout(R.sweep, 4000); }
        var hv = /view=(\w+)/.exec(location.hash || ''); if (hv) AF.view(hv[1]);
    };
    AF.view = function (v) {
        U.$$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-view') === v); });
        U.$$('.view').forEach(function (s) { s.classList.toggle('hidden', s.id !== 'v-' + v); });
        AF.current = v;
        if (v === 'studio') { setTimeout(function () { cv.applyView(); cv.drawEdges(); }, 0); }
        else if (window.AFM) window.AFM.show(v);
    };
    AF.chips = function () {
        var ai = U.$('#c-ai'), sc = U.$('#c-sched');
        if (!H.hasHost()) { ai.innerHTML = '<span class="dot warn"></span> Outside the app'; ai.title = 'Open Agent Flow inside the Gray\'s WMS app to run flows.'; sc.innerHTML = '<span class="dot"></span> Scheduler off'; return; }
        H.aiStatus().then(function (s) {
            var ok = s && s.ok !== false && s.hasKey && s.enabled;
            ai.innerHTML = '<span class="dot ' + (ok ? 'ok' : 'err') + '"></span> AI ' + (ok ? 'ready' : !s || s.ok === false ? 'unknown' : !s.hasKey ? 'no key' : 'paused');
            ai.title = ok ? 'Claude key saved · model ' + s.model : !s || s.ok === false ? (s && s.error) || '' : !s.hasKey ? 'Save the Claude key in Fusion SQL › Ask AI › gear' : 'The AI is paused (AI Digital Employee › Control)';
        });
        AF.schedChip();
    };
    AF.schedChip = function () {
        var sc = U.$('#c-sched'), st = R.sched.state; if (!sc) return;
        var on = R.sched.enabled();
        sc.innerHTML = '<span class="dot ' + (!on ? '' : st.leader ? 'ok' : st.lease && st.lease.live ? 'warn' : '') + '"></span> ' + (!on ? 'Scheduler off on this PC' : st.leader ? 'Scheduler: this PC' : st.lease && st.lease.live ? 'Scheduler: ' + String(st.lease.holder).split(' ')[0] : 'Scheduler starting');
        sc.title = (st.leader ? 'This PC runs the schedules' : st.lease && st.lease.live ? 'Schedules run on ' + st.lease.holder : 'Schedules run on the PC that holds the lease') + (st.last ? ' · last check ' + st.last.slice(11) : '') + (st.error ? '\n' + st.error : '');
        sc.style.cursor = 'pointer'; sc.onclick = function () { AF.view('sched'); };
    };

    // ── flows list ──────────────────────────────────────────────────────────
    AF.loadList = function () {
        var box = U.$('#f-list');
        if (!H.hasHost()) { box.innerHTML = '<div class="note-err"><b>Outside the app.</b> You can design flows and try the Templates here, but saving and running need the Gray\'s WMS app.</div>'; AF.flows = []; return Promise.resolve(); }
        return S.ensure().then(function (r) {
            if (r.created.length && !AF.toldTables) { AF.toldTables = true; U.toast('Agent Flow tables created in APEX: ' + r.created.join(', '), 'ok'); }
            return S.flows.list();
        }).then(function (list) { AF.flows = list; AF.renderList(); }).catch(function (e) {
            box.innerHTML = '<div class="note-err"><b>Could not read the flows.</b><br>' + esc(e.message) + '<br><br>The page creates its tables by itself; if that is not allowed, run <code>apex_sql/104_agent_flow.sql</code> once.<br><button class="btn sm" style="margin-top:8px" onclick="AF.loadList()"><i class="fas fa-rotate"></i> Try again</button></div>';
        });
    };
    AF.renderList = function () {
        var q = (U.$('#f-q').value || '').toLowerCase(), box = U.$('#f-list');
        var list = AF.flows.filter(function (f) { return !q || (f.name + ' ' + f.key + ' ' + f.description + ' ' + f.tags).toLowerCase().indexOf(q) >= 0; });
        if (!AF.flows.length) { box.innerHTML = '<div class="empty"><i class="fas fa-diagram-project big"></i>No flows yet.<br>Start blank, from a <a href="#" onclick="AF.view(\'tpl\');return false">template</a>, or let Claude build one.</div>'; return; }
        box.innerHTML = list.map(function (f) {
            var on = AF.flow && AF.flow.key === f.key;
            return '<div class="flow-item' + (on ? ' on' : '') + '" data-k="' + esc(f.key) + '"><span class="st ' + esc(f.lastStatus) + '" title="Last run: ' + esc(f.lastStatus || 'never') + (f.lastRun ? ' · ' + esc(f.lastRun) : '') + '"></span><div style="min-width:0;flex:1"><div class="nm">' + esc(f.name) + '</div>' +
                '<div class="meta">' + (f.schedOn ? '<span title="' + esc(E.sched.describe(f.sched)) + '" style="color:#7c3aed"><i class="fas fa-clock"></i> ' + esc(U.when(f.nextRun) || 'on') + '</span>' : '') + '<span>' + f.nodes + ' nodes</span><span>v' + f.version + '</span><span title="' + esc(f.changedOn) + '">' + esc(U.ago(f.changedOn)) + '</span></div></div>' +
                '<div class="acts"><button class="iconbtn" data-a="dup" title="Duplicate"><i class="fas fa-clone"></i></button><button class="iconbtn" data-a="del" title="Delete"><i class="fas fa-trash"></i></button></div></div>';
        }).join('') || '<div class="empty">No flow matches.</div>';
        U.$$('.flow-item', box).forEach(function (el) {
            el.onclick = function (e) {
                var k = el.getAttribute('data-k'), a = e.target.closest('[data-a]');
                if (a) { e.stopPropagation(); if (a.getAttribute('data-a') === 'del') AF.del(k); else AF.dupFlow(k); return; }
                AF.open(k);
            };
        });
    };
    AF.newMenu = function (btn) {
        U.menu(btn, [
            { label: 'Blank flow', icon: 'file', act: function () { AF.guard().then(function (ok) { if (ok) AF.newFlow(); }); } },
            { label: 'Build with AI…', icon: 'wand-magic-sparkles', act: function () { window.AFAI.build(); } },
            { label: 'From a template…', icon: 'shapes', act: function () { AF.view('tpl'); } },
            { sep: true },
            { label: 'Import a flow (.json)…', icon: 'file-import', act: AF.importJson }
        ]);
    };
    AF.guard = function () { return AF.dirty ? U.confirm('The flow "' + AF.flow.name + '" has changes that are not saved. Leave it anyway? (A copy is kept on this PC.)', 'Leave', 'stop') : Promise.resolve(true); };

    // ── open / new / save ───────────────────────────────────────────────────
    AF.blank = function () { AF.setFlow(null); };
    AF.newFlow = function (def, meta) {
        def = def ? E.normalize(def) : { nodes: [C.newNode('start', 80, 120)], edges: [] };
        if (def.nodes.length && def.nodes.every(function (n) { return n.x === def.nodes[0].x && n.y === def.nodes[0].y; })) E.layout(def);
        meta = meta || {};
        AF.setFlow({ key: '', name: meta.name || 'New flow', description: meta.description || '', folder: '', tags: meta.tags || '', version: 0, isNew: true, nodes: def.nodes, edges: def.edges, settings: {}, pendingSched: meta.sched || null });
        AF.markDirty(true);
        setTimeout(function () { cv.fit(1, 0.62); }, 30);
    };
    AF.open = function (key) {
        return AF.guard().then(function (ok) {
            if (!ok) return;
            U.$('#tb').innerHTML = '<span class="muted"><i class="fas fa-circle-notch fa-spin"></i> Opening…</span>';
            return R.loadFlow(key).then(function (f) {
                return S.flows.meta(key).then(function (m) {
                    AF.setFlow({ key: f.key, name: f.name, description: f.description != null && f.description !== '' ? f.description : m.description, folder: m.folder, tags: m.tags, version: f.version, isNew: false, nodes: f.nodes, edges: f.edges, settings: f.settings || {}, sched: m.sched, schedOn: m.schedOn, nextRun: m.nextRun });
                    try { localStorage.setItem('af.last', key); } catch (e) { }
                    setTimeout(function () { cv.fit(1, 0.62); }, 30);
                    var d = AF.draftGet(key);
                    if (d && d.version === f.version && JSON.stringify({ n: d.flow.nodes, e: d.flow.edges }) !== JSON.stringify({ n: f.nodes, e: f.edges })) {
                        U.confirm('You have changes to this flow from ' + U.ago(d.at) + ' that were never saved (kept on this PC). Bring them back?', 'Restore').then(function (y) { if (y) { AF.snap(); AF.flow.nodes = d.flow.nodes; AF.flow.edges = d.flow.edges; AF.flow.name = d.flow.name || AF.flow.name; cv.setFlow(AF.flow); AF.markDirty(true); AF.renderAll(); } else AF.draftDrop(key); });
                    }
                    var live = Object.keys(R.live).map(function (k) { return R.live[k]; }).filter(function (r) { return r.flowKey === key; })[0];
                    if (live) AF.watchRun(live);
                });
            });
        }).catch(function (e) { U.toast('Could not open the flow: ' + e.message, 'err'); AF.renderAll(); });
    };
    AF.setFlow = function (f) {
        AF.flow = f; AF.undo = []; AF.redo = []; AF.dirty = false; AF.watch = null; AF.lastCtx = null;
        cv.setRun(null);
        cv.setFlow(f || { nodes: [], edges: [] });
        AF.renderAll();
    };
    AF.renderAll = function () { AF.toolbar(); AF.validate(); AF.renderInspector(); AF.renderList(); AF.emptyState(); AF.renderConsole(); };
    AF.flowObj = function () { var f = AF.flow; return { key: f.key || '', name: f.name, version: f.version, nodes: f.nodes, edges: f.edges, settings: f.settings }; };
    AF.save = function (force) {
        var f = AF.flow; if (!f) return Promise.resolve();
        if (!H.hasHost()) { U.toast('Saving needs the Gray\'s WMS app. Use ⋯ › Export to keep a copy.', 'warn'); return Promise.resolve(); }
        if (f.isNew) {
            var keyIn = U.$('#tb-key'), key = (keyIn ? keyIn.value : f.key || '').trim();
            if (!key) key = f.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 60) || 'flow';
            if (!/^[A-Za-z0-9._-]{2,100}$/.test(key)) { U.toast('The key may hold letters, digits, dot, dash and underscore (2–100).', 'err'); return Promise.resolve(); }
            f.key = key;
        }
        var bad = E.validate(f, { flowKey: f.key }).filter(function (i) { return i.level === 'error'; });
        AF.setSaving('<i class="fas fa-circle-notch fa-spin"></i> Saving…');
        return S.flows.save({ key: f.key, name: f.name, description: f.description, folder: f.folder, tags: f.tags, nodes: f.nodes, edges: f.edges, settings: f.settings, version: f.version, isNew: f.isNew }, { force: force }).then(function (ver) {
            var wasNew = f.isNew; f.version = ver; f.isNew = false; AF.markDirty(false); AF.draftDrop(f.key); AF.draftDrop('');
            try { localStorage.setItem('af.last', f.key); } catch (e) { }
            H.audit('flow_save', f.key + ' v' + ver + ' · ' + f.nodes.length + ' nodes', { refId: f.key });
            U.toast('Saved “' + f.name + '” (version ' + ver + ')' + (bad.length ? ' — ' + bad.length + ' problem(s) to fix before it runs well' : ''), bad.length ? 'warn' : 'ok');
            var p = AF.loadList();
            if (wasNew && f.pendingSched) { var sc = f.pendingSched; f.pendingSched = null; p = p.then(function () { return window.AFM.schedDialog(f.key, sc); }); }
            AF.toolbar(); AF.renderInspector();
            return p;
        }).catch(function (e) {
            AF.setSaving('');
            if (e.conflict) { U.confirm(e.message + '\n\nSave yours over it anyway? (Their changes are lost — or cancel, export yours, and open the flow again.)', 'Overwrite', 'stop').then(function (y) { if (y) AF.save(true); }); return; }
            if (e.exists) { f.key = ''; U.toast(e.message + ' Pick another key.', 'err'); AF.toolbar(); return; }
            U.toast('Not saved: ' + e.message, 'err');
        });
    };
    AF.setSaving = function (h) { var el = U.$('#tb-state'); if (el) el.innerHTML = h; };
    AF.del = function (key) {
        var f = AF.flows.filter(function (x) { return x.key === key; })[0];
        U.confirm('Delete the flow "' + (f ? f.name : key) + '"? Its run history stays in the monitor.', 'Delete', 'stop').then(function (y) {
            if (!y) return;
            S.flows.del(key).then(function () { H.audit('flow_delete', key, { refId: key }); U.toast('Deleted.', 'ok'); if (AF.flow && AF.flow.key === key) AF.setFlow(null); AF.loadList(); }).catch(function (e) { U.toast(e.message, 'err'); });
        });
    };
    AF.dupFlow = function (key) {
        R.loadFlow(key).then(function (f) { AF.guard().then(function (ok) { if (!ok) return; AF.newFlow({ nodes: f.nodes, edges: f.edges }, { name: f.name + ' (copy)' }); }); }).catch(function (e) { U.toast(e.message, 'err'); });
    };
    AF.exportJson = function () {
        var f = AF.flow; if (!f) return;
        U.download((f.key || 'flow') + '.flow.json', JSON.stringify({ agentflow: 1, key: f.key, name: f.name, description: f.description, nodes: f.nodes, edges: f.edges, settings: f.settings, sched: f.sched || null }, null, 2));
    };
    AF.importJson = function () {
        var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = function () {
            var file = inp.files[0]; if (!file) return;
            file.text().then(function (t) { var j = JSON.parse(t); AF.guard().then(function (ok) { if (ok) AF.newFlow({ nodes: j.nodes, edges: j.edges }, { name: j.name || file.name.replace(/\.json$/i, ''), description: j.description, sched: j.sched }); }); }).catch(function (e) { U.toast('Not a flow file: ' + e.message, 'err'); });
        };
        inp.click();
    };

    // ── drafts on this PC ───────────────────────────────────────────────────
    AF.draftGet = function (key) { try { return JSON.parse(localStorage.getItem('af.draft.' + (key || '')) || 'null'); } catch (e) { return null; } };
    AF.draftDrop = function (key) { try { localStorage.removeItem('af.draft.' + (key || '')); } catch (e) { } };
    var saveDraft = U.debounce(function () { var f = AF.flow; if (!f || !AF.dirty) return; try { localStorage.setItem('af.draft.' + (f.isNew ? '' : f.key), JSON.stringify({ at: E.stamp(new Date()), version: f.version, flow: { name: f.name, nodes: f.nodes, edges: f.edges } })); } catch (e) { } }, 1200);

    // ── editing ─────────────────────────────────────────────────────────────
    AF.snap = function () { if (!AF.flow) return; AF.undo.push(JSON.stringify({ nodes: AF.flow.nodes, edges: AF.flow.edges })); if (AF.undo.length > 80) AF.undo.shift(); AF.redo = []; };
    AF.restore = function (from, to) {
        if (!AF.flow || !from.length) return;
        to.push(JSON.stringify({ nodes: AF.flow.nodes, edges: AF.flow.edges }));
        var s = JSON.parse(from.pop()); AF.flow.nodes = s.nodes; AF.flow.edges = s.edges;
        var keep = cv.sel.filter(function (id) { return s.nodes.some(function (n) { return n.id === id; }); });
        cv.flow = AF.flow; cv.sel = keep; cv.render(); AF.changed(true);
    };
    AF.changed = function (noSnap) { void noSnap; AF.markDirty(true); AF.validate(); AF.renderInspector(true); saveDraft(); };
    AF.markDirty = function (d) { AF.dirty = d; var el = U.$('#tb-state'); if (el) el.innerHTML = d ? '<span class="dirty"><i class="fas fa-circle" style="font-size:7px"></i> Not saved</span>' : '<span class="saved"><i class="fas fa-check"></i> Saved</span>'; };
    AF.node = function (id) { return AF.flow && AF.flow.nodes.filter(function (n) { return n.id === id; })[0]; };
    function freePort(n) {
        var ports = C.ports(n).filter(function (p) { return p.id !== 'error'; }), used = AF.flow.edges.filter(function (e) { return e.from === n.id; }).map(function (e) { return e.branch; });
        return ports.filter(function (p) { return used.indexOf(p.id) < 0; })[0] || null;
    }
    /** Adds a node; src = { from, port } connects it; without a position it goes after the selected node or in the middle. */
    AF.addNode = function (type, pos, src) {
        if (!AF.flow) AF.newFlow();
        var t = C.TYPES[type]; if (!t) return;
        if (type === 'start' && AF.flow.nodes.some(function (n) { return n.type === 'start'; })) { U.toast('The flow already has a Start node.', 'warn'); return; }
        AF.snap();
        if (!pos) {
            var sel = cv.sel.length === 1 ? AF.node(cv.sel[0]) : null, fp = sel && !C.TYPES[sel.type].noRun ? freePort(sel) : null;
            if (sel && fp && !t.noInput) { src = { from: sel.id, port: fp.id }; var pp = cv.portPos(sel.id, fp.id) || { y: sel.y + 24 }; pos = { x: cv.snap(sel.x + 300), y: cv.snap(pp.y - 24) }; }
            else { var c = cv.viewCenter(); pos = { x: cv.snap(c.x - 118), y: cv.snap(c.y - 40) }; }
        }
        // do not drop it exactly on another node
        var guard = 0; while (guard++ < 20 && AF.flow.nodes.some(function (n) { return Math.abs(n.x - pos.x) < 60 && Math.abs(n.y - pos.y) < 50; })) pos.y += 110;
        var n = C.newNode(type, pos.x, pos.y);
        if (type === 'agent' && AF.flow.nodes.some(function (x) { return x.config && x.config.outputVar === 'reply'; })) n.config.outputVar = 'reply' + (AF.flow.nodes.length + 1);
        AF.flow.nodes.push(n);
        if (src && !t.noInput) AF.flow.edges.push({ id: C.uid('e'), from: src.from, to: n.id, branch: src.port || 'out' });
        cv.flow = AF.flow; cv.sel = [n.id]; cv.render(); AF.changed(); AF.renderInspector();
        return n;
    };
    AF.connect = function (from, port, to) {
        var tn = AF.node(to), fn = AF.node(from); if (!tn || !fn) return;
        if (C.TYPES[tn.type].noInput) { U.toast('“' + tn.title + '” has no input — it starts a flow.', 'warn'); return; }
        if (AF.flow.edges.some(function (e) { return e.from === from && e.to === to && e.branch === port; })) return;
        AF.snap();
        AF.flow.edges.push({ id: C.uid('e'), from: from, to: to, branch: port });
        cv.render(); AF.changed();
    };
    AF.deleteEdge = function (id) { AF.snap(); AF.flow.edges = AF.flow.edges.filter(function (e) { return e.id !== id; }); cv.flow = AF.flow; cv.selEdge = null; cv.render(); AF.changed(); AF.renderInspector(); };
    AF.insertOnEdge = function (id, type) {
        var e = AF.flow.edges.filter(function (x) { return x.id === id; })[0]; if (!e) return;
        var a = AF.node(e.from), b = AF.node(e.to), t = C.TYPES[type]; if (!a || !b || t.noInput) return;
        AF.snap();
        var n = C.newNode(type, cv.snap((a.x + b.x) / 2), cv.snap((a.y + b.y) / 2 + 40));
        if (Math.abs(b.x - a.x) < 520) { var shift = 300; AF.flow.nodes.forEach(function (x) { if (x.x >= b.x && x.id !== n.id) x.x += shift; }); n.x = cv.snap(a.x + 300); n.y = cv.snap(b.y); }
        AF.flow.nodes.push(n);
        AF.flow.edges = AF.flow.edges.filter(function (x) { return x.id !== id; });
        AF.flow.edges.push({ id: C.uid('e'), from: e.from, to: n.id, branch: e.branch }, { id: C.uid('e'), from: n.id, to: e.to, branch: (C.ports(n)[0] || { id: 'out' }).id });
        cv.flow = AF.flow; cv.sel = [n.id]; cv.render(); AF.changed(); AF.renderInspector();
    };
    AF.deleteNodes = function (ids) {
        if (!ids.length) return;
        AF.snap();
        AF.flow.nodes = AF.flow.nodes.filter(function (n) { return ids.indexOf(n.id) < 0; });
        AF.flow.edges = AF.flow.edges.filter(function (e) { return ids.indexOf(e.from) < 0 && ids.indexOf(e.to) < 0; });
        cv.flow = AF.flow; cv.sel = []; cv.render(); AF.changed(); AF.renderInspector();
    };
    AF.copy = function (ids) {
        var nodes = AF.flow.nodes.filter(function (n) { return ids.indexOf(n.id) >= 0 && n.type !== 'start'; });
        var edges = AF.flow.edges.filter(function (e) { return ids.indexOf(e.from) >= 0 && ids.indexOf(e.to) >= 0; });
        var clip = JSON.stringify({ nodes: nodes, edges: edges });
        try { localStorage.setItem('af.clip', clip); } catch (e) { }
        return clip;
    };
    AF.paste = function (clip, dx) {
        var j; try { j = JSON.parse(clip || localStorage.getItem('af.clip') || 'null'); } catch (e) { j = null; }
        if (!j || !j.nodes || !j.nodes.length || !AF.flow) return;
        AF.snap();
        var map = {}, off = dx == null ? 44 : dx;
        j.nodes.forEach(function (n) { var c = E.clone(n); c.id = C.uid('n'); c.x += off; c.y += off; map[n.id] = c.id; AF.flow.nodes.push(c); });
        j.edges.forEach(function (e) { AF.flow.edges.push({ id: C.uid('e'), from: map[e.from], to: map[e.to], branch: e.branch }); });
        cv.flow = AF.flow; cv.sel = j.nodes.map(function (n) { return map[n.id]; }); cv.render(); AF.changed(); AF.renderInspector();
    };
    AF.nodeTool = function (act, id) {
        var n = AF.node(id); if (!n) return;
        if (act === 'del') AF.deleteNodes(cv.sel.indexOf(id) >= 0 ? cv.sel.slice() : [id]);
        else if (act === 'dup') AF.paste(AF.copy(cv.sel.indexOf(id) >= 0 ? cv.sel : [id]));
        else if (act === 'toggle') { AF.snap(); n.settings = n.settings || {}; n.settings.disabled = !n.settings.disabled; cv.renderNode(id); AF.changed(); }
        else if (act === 'test') AF.testNode(id);
    };
    /** Compact studio: hides the flows list and turns the palette into an icon rail (remembered on this PC). */
    AF.togglePanels = function (force) {
        var on = typeof force === 'boolean' ? force : !document.body.classList.contains('compact');
        document.body.classList.toggle('compact', on);
        try { localStorage.setItem('af.compact', on ? '1' : '0'); } catch (e) { }
        setTimeout(function () { cv.applyView(); cv.drawEdges(); }, 30);
    };
    AF.tidy = function () { if (!AF.flow) return; AF.snap(); E.layout(AF.flow); cv.render(); AF.changed(); setTimeout(function () { cv.fit(1, 0.62); }, 20); };

    // ── keyboard ────────────────────────────────────────────────────────────
    AF.keys = function (e) {
        if (AF.current !== 'studio' || document.querySelector('.modal-bg')) return;
        var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
        if (mod && k === 's') { e.preventDefault(); AF.save(); return; }
        if (mod && k === 'enter') { e.preventDefault(); AF.run(); return; }
        if (mod && (e.code === 'Backquote' || k === '`')) { e.preventDefault(); AF.setConsoleMin(!AF.conMin()); return; }
        if (mod && e.shiftKey && k === 'o') { e.preventDefault(); AF.openOutput(); return; }
        if (typing || !AF.flow) return;
        if (k === 'delete' || k === 'backspace') { e.preventDefault(); if (cv.selEdge) AF.deleteEdge(cv.selEdge); else AF.deleteNodes(cv.sel.slice()); }
        else if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); AF.restore(AF.undo, AF.redo); }
        else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); AF.restore(AF.redo, AF.undo); }
        else if (mod && k === 'c') { if (cv.sel.length) { AF.copy(cv.sel); U.toast(cv.sel.length + ' node(s) copied', 'ok', 1500); } }
        else if (mod && k === 'v') { e.preventDefault(); AF.paste(); }
        else if (mod && k === 'd') { e.preventDefault(); if (cv.sel.length) AF.paste(AF.copy(cv.sel)); }
        else if (mod && k === 'a') { e.preventDefault(); cv.select(AF.flow.nodes.map(function (n) { return n.id; })); }
        else if (k === 'f' && !mod) cv.fit(1);
        else if (k === 'escape') cv.select([]);
    };

    // ── palette & quick add ─────────────────────────────────────────────────
    AF.palette = function () {
        var box = U.$('#p-list'), closed = {}; try { closed = JSON.parse(localStorage.getItem('af.pal.closed') || '{}'); } catch (e) { }
        var draw = function () {
            var q = (U.$('#p-q').value || '').toLowerCase();
            box.innerHTML = C.GROUPS.map(function (g) {
                var items = Object.keys(C.TYPES).filter(function (k) { var t = C.TYPES[k]; return t.group === g.id && (!q || (t.label + ' ' + t.desc + ' ' + k).toLowerCase().indexOf(q) >= 0); });
                if (!items.length) return '';
                return '<div class="pal-group' + (closed[g.id] && !q ? ' closed' : '') + '" data-g="' + g.id + '"><div class="gh" title="' + esc(g.label) + '">' + U.icon(g.icon) + ' <span class="gl">' + esc(g.label) + '</span><i class="fas fa-chevron-down chev"></i></div>' +
                    items.map(function (k) { var t = C.TYPES[k]; return '<div class="pal-item" draggable="true" data-t="' + k + '" title="' + esc(t.desc) + '"><span class="ic" style="background:' + t.color + '">' + U.icon(t.icon) + '</span><div class="tx"><div class="t1">' + esc(t.label) + '</div><div class="t2">' + esc(t.desc) + '</div></div></div>'; }).join('') + '</div>';
            }).join('');
            U.$$('.pal-group .gh', box).forEach(function (h) { h.onclick = function () { var g = h.parentNode.getAttribute('data-g'); closed[g] = !closed[g]; try { localStorage.setItem('af.pal.closed', JSON.stringify(closed)); } catch (e) { } h.parentNode.classList.toggle('closed'); }; });
            U.$$('.pal-item', box).forEach(function (it) {
                it.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/af-type', it.getAttribute('data-t')); e.dataTransfer.effectAllowed = 'copy'; });
                it.onclick = function () { AF.addNode(it.getAttribute('data-t')); };
            });
        };
        U.$('#p-q').oninput = draw; draw();
    };
    AF.quickAdd = function (client, pick) {
        U.$$('.qadd').forEach(function (m) { m.remove(); });
        var m = document.createElement('div'); m.className = 'qadd';
        m.style.left = Math.min(client.x, innerWidth - 285) + 'px'; m.style.top = Math.min(client.y, innerHeight - 400) + 'px';
        m.innerHTML = '<div class="search"><i class="fas fa-magnifying-glass"></i><input placeholder="Add a step…"></div><div class="ql"></div>';
        document.body.appendChild(m);
        var inp = m.querySelector('input'), ql = m.querySelector('.ql'), act = 0, flat = [];
        var draw = function () {
            var q = inp.value.toLowerCase(); flat = [];
            ql.innerHTML = C.GROUPS.filter(function (g) { return g.id !== 'trigger'; }).map(function (g) {
                var items = Object.keys(C.TYPES).filter(function (k) { var t = C.TYPES[k]; return t.group === g.id && !t.noInput && (!q || (t.label + ' ' + t.desc).toLowerCase().indexOf(q) >= 0); });
                if (!items.length) return '';
                return '<div class="qg">' + esc(g.label) + '</div>' + items.map(function (k) { flat.push(k); var t = C.TYPES[k]; return '<div class="qi" data-t="' + k + '"><span class="ic" style="background:' + t.color + '">' + U.icon(t.icon) + '</span>' + esc(t.label) + '</div>'; }).join('');
            }).join('') || '<div class="muted" style="padding:10px">Nothing matches.</div>';
            act = Math.min(act, flat.length - 1);
            U.$$('.qi', ql).forEach(function (el, i) { el.classList.toggle('act', i === act); el.onclick = function () { done(el.getAttribute('data-t')); }; });
        };
        var close = function () { m.remove(); document.removeEventListener('mousedown', off, true); };
        var done = function (t) { close(); pick(t); };
        var off = function (e) { if (!m.contains(e.target)) close(); };
        inp.oninput = function () { act = 0; draw(); };
        inp.onkeydown = function (e) { if (e.key === 'ArrowDown') { act = Math.min(flat.length - 1, act + 1); draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { act = Math.max(0, act - 1); draw(); e.preventDefault(); } else if (e.key === 'Enter' && flat[act]) done(flat[act]); else if (e.key === 'Escape') close(); };
        setTimeout(function () { document.addEventListener('mousedown', off, true); }, 0);
        draw(); inp.focus();
    };

    // ── toolbar ─────────────────────────────────────────────────────────────
    AF.toolbar = function () {
        var tb = U.$('#tb'), f = AF.flow;
        if (!f) { tb.innerHTML = '<span class="muted" style="font-weight:600">Pick a flow on the left, start a blank one, or let Claude build it.</span>'; return; }
        var running = AF.watch && !AF.watch.done;
        tb.innerHTML = '<button class="iconbtn" id="tb-panels" title="Show / hide the flows list and the node palette"><i class="fas fa-table-columns"></i></button>' +
            '<input class="name" id="tb-name" value="' + esc(f.name) + '" title="Flow name" size="' + Math.max(10, Math.min(34, f.name.length + 2)) + '">' +
            (f.isNew ? '<input class="key" id="tb-key" placeholder="key (e.g. mra.watch)" value="' + esc(f.key) + '" title="A short unique key — used by schedules and Run workflow">' : '<input class="key" readonly value="' + esc(f.key) + '" title="Key">') +
            '<span id="tb-state" style="margin-left:4px"></span><span class="sep"></span>' +
            '<button class="iconbtn" id="tb-undo" title="Undo (Ctrl+Z)"><i class="fas fa-rotate-left"></i></button><button class="iconbtn" id="tb-redo" title="Redo (Ctrl+Y)"><i class="fas fa-rotate-right"></i></button>' +
            '<button class="iconbtn" id="tb-tidy" title="Tidy up — arrange left to right"><i class="fas fa-wand-magic"></i></button><button class="iconbtn" id="tb-fit" title="Fit (F)"><i class="fas fa-expand"></i></button><span class="sep"></span>' +
            '<button class="btn ghost issues-btn" id="tb-issues" title="Problems"></button>' +
            '<button class="btn ghost" id="tb-sched" title="' + esc(f.schedOn ? E.sched.describe(f.sched) + ' · next ' + (f.nextRun || '') : 'Schedule this flow') + '"><i class="fas fa-clock" style="color:' + (f.schedOn ? '#7c3aed' : '#94a3b8') + '"></i> <span class="clip">' + esc(f.schedOn ? E.sched.describe(f.sched) : f.pendingSched ? 'Schedule after save' : 'Schedule') + '</span></button>' +
            '<span class="sep"></span><button class="btn ghost tb-tog' + (AF.conMin() ? '' : ' on') + '" id="tb-log" title="Show / hide the run log (Ctrl+`)"><i class="fas fa-list"></i> Run log <i class="fas fa-chevron-' + (AF.conMin() ? 'up' : 'down') + ' chev"></i></button>' +
            '<button class="btn ghost" id="tb-out" title="See the output of the last run, formatted (Ctrl+Shift+O)"></button>' +
            '<span style="flex:1"></span>' +
            '<button class="btn ai" id="tb-ai" title="Ask Claude to change or extend this flow"><i class="fas fa-wand-magic-sparkles"></i> Change with AI</button>' +
            '<button class="iconbtn" id="tb-more" title="More"><i class="fas fa-ellipsis"></i></button>' +
            (running ? '<button class="btn stop" id="tb-stop"><i class="fas fa-stop"></i> Stop</button>' : '<button class="btn go" id="tb-run" title="Run (Ctrl+Enter)"><i class="fas fa-play"></i> Run</button><button class="btn go" id="tb-runm" style="padding:6px 7px;margin-left:-5px;border-left:1px solid rgba(255,255,255,.35)" title="Run options"><i class="fas fa-caret-down"></i></button>') +
            '<button class="btn pri" id="tb-save" title="Save (Ctrl+S)"><i class="fas fa-floppy-disk"></i> Save</button>';
        AF.markDirty(AF.dirty);
        U.$('#tb-name').oninput = function (e) { f.name = e.target.value; e.target.size = Math.max(10, Math.min(34, f.name.length + 2)); AF.markDirty(true); saveDraft(); };
        U.$('#tb-panels').onclick = AF.togglePanels;
        U.$('#tb-undo').onclick = function () { AF.restore(AF.undo, AF.redo); };
        U.$('#tb-redo').onclick = function () { AF.restore(AF.redo, AF.undo); };
        U.$('#tb-tidy').onclick = AF.tidy;
        U.$('#tb-fit').onclick = function () { cv.fit(1); };
        U.$('#tb-issues').onclick = function () { AF.showConsole('issues', true); };
        U.$('#tb-log').onclick = function () { AF.setConsoleMin(!AF.conMin()); };
        U.$('#tb-out').onclick = function () { AF.openOutput(); };
        AF.paintOutFlags();
        U.$('#tb-sched').onclick = function () { if (f.isNew) { U.toast('Save the flow first, then schedule it.', 'warn'); return; } window.AFM.schedDialog(f.key); };
        U.$('#tb-ai').onclick = function () { window.AFAI.build(true); };
        U.$('#tb-more').onclick = function (e) {
            U.menu(e.currentTarget, [
                { label: 'Explain this flow (AI)', icon: 'comment-dots', act: function () { window.AFAI.explain(); } },
                { label: 'Run history of this flow', icon: 'chart-line', act: function () { AF.view('monitor'); window.AFM.filterFlow(f.key); } },
                { label: 'Memory of this flow', icon: 'brain', act: AF.memoryDialog },
                { sep: true },
                { label: 'Export (.json)', icon: 'file-export', act: AF.exportJson },
                { label: 'Import into a new flow…', icon: 'file-import', act: AF.importJson },
                { label: 'Duplicate as a new flow', icon: 'clone', act: function () { AF.guard().then(function (ok) { if (ok) AF.newFlow({ nodes: f.nodes, edges: f.edges }, { name: f.name + ' (copy)' }); }); } },
                { sep: true },
                { label: 'Delete this flow', icon: 'trash', danger: true, act: function () { if (f.isNew) AF.setFlow(null); else AF.del(f.key); } }
            ]);
        };
        if (running) U.$('#tb-stop').onclick = function () { R.cancel(AF.watch.key); };
        else {
            U.$('#tb-run').onclick = function () { AF.run(); };
            U.$('#tb-runm').onclick = function (e) {
                var sel = cv.sel.length === 1 ? AF.node(cv.sel[0]) : null;
                U.menu(e.currentTarget, [
                    { label: 'Run', icon: 'play', act: function () { AF.run(); } },
                    { label: 'Run without recording (try-out)', icon: 'flask', act: function () { AF.run({ record: false }); } },
                    { label: sel ? 'Run from “' + sel.title + '”' : 'Run from the selected node', icon: 'forward-step', act: function () { if (!sel) U.toast('Select a node first.', 'warn'); else AF.runFrom(sel.id); } },
                    { label: sel ? 'Test only “' + sel.title + '”' : 'Test the selected node', icon: 'vial', act: function () { if (!sel) U.toast('Select a node first.', 'warn'); else AF.testNode(sel.id); } }
                ]);
            };
        }
        U.$('#tb-save').onclick = function () { AF.save(); };
        AF.paintIssues();
    };
    AF.emptyState = function () {
        var cvEl = U.$('#cv'), old = cvEl.querySelector('.cv-empty'); if (old) old.remove();
        if (AF.flow) return;
        var d = document.createElement('div'); d.className = 'cv-empty';
        d.innerHTML = '<div class="box"><i class="fas fa-diagram-project" style="font-size:30px;color:#a78bfa"></i><h2>Build an agent</h2><div>Connect steps on the canvas — AI, data, Python, decisions, people — then run it, schedule it and watch it in the monitor.</div>' +
            '<div class="acts"><button class="btn ai" id="e-ai"><i class="fas fa-wand-magic-sparkles"></i> Describe it — Claude builds it</button><button class="btn" id="e-tpl"><i class="fas fa-shapes"></i> Templates</button><button class="btn pri" id="e-new"><i class="fas fa-plus"></i> Blank flow</button></div></div>';
        cvEl.appendChild(d);
        d.querySelector('#e-ai').onclick = function () { window.AFAI.build(); };
        d.querySelector('#e-tpl').onclick = function () { AF.view('tpl'); };
        d.querySelector('#e-new').onclick = function () { AF.newFlow(); };
    };

    // ── validation ──────────────────────────────────────────────────────────
    AF.validate = U.debounce(function () {
        if (!AF.flow) { AF.issues = []; return; }
        AF.issues = E.validate(AF.flow, { flowKey: AF.flow.key });
        var map = {}; AF.issues.forEach(function (i) { if (i.node && i.level !== 'info' && (!map[i.node] || i.level === 'error')) map[i.node] = i; });
        var changed = JSON.stringify(Object.keys(map).map(function (k) { return k + map[k].level; })) !== JSON.stringify(Object.keys(cv.issues).map(function (k) { return k + cv.issues[k].level; }));
        cv.setIssues(map); if (changed) cv.render();
        AF.paintIssues(); if (AF.con === 'issues') AF.renderConsole();
    }, 250);
    AF.paintIssues = function () {
        var b = U.$('#tb-issues'); if (!b) return;
        var e = AF.issues.filter(function (i) { return i.level === 'error'; }).length, w = AF.issues.filter(function (i) { return i.level === 'warn'; }).length;
        b.innerHTML = e ? '<i class="fas fa-circle-exclamation" style="color:#dc2626"></i> <span class="n">' + e + '</span>' : w ? '<i class="fas fa-triangle-exclamation" style="color:#d97706"></i> <span class="n w">' + w + '</span>' : '<i class="fas fa-circle-check" style="color:#16a34a"></i> <span class="n ok">OK</span>';
        b.title = e + ' error(s), ' + w + ' warning(s)';
    };

    // ── inspector ───────────────────────────────────────────────────────────
    var lastFocus = null;
    AF.renderInspector = function (soft) {
        var box = U.$('#ins'), f = AF.flow;
        if (soft && box.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
        if (!f) { box.innerHTML = '<div class="ins-body"><div class="empty"><i class="fas fa-sliders big"></i>Settings of the selected node show here.</div></div>'; return; }
        if (cv.selEdge) return AF.edgeInspector(box);
        if (cv.sel.length > 1) {
            box.innerHTML = '<div class="ins-head"><div class="ic" style="background:#475569"><i class="fas fa-object-group"></i></div><div><b>' + cv.sel.length + ' nodes selected</b></div></div><div class="ins-body"><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn" id="m-dup"><i class="fas fa-clone"></i> Duplicate</button><button class="btn" id="m-copy"><i class="fas fa-copy"></i> Copy</button><button class="btn stop" id="m-del"><i class="fas fa-trash"></i> Delete</button></div><p class="muted" style="font-size:12px">Drag any of them to move them together. Shift + drag on the canvas selects with a box.</p></div>';
            U.$('#m-dup').onclick = function () { AF.paste(AF.copy(cv.sel)); }; U.$('#m-copy').onclick = function () { AF.copy(cv.sel); U.toast('Copied', 'ok', 1500); }; U.$('#m-del').onclick = function () { AF.deleteNodes(cv.sel.slice()); };
            return;
        }
        var n = cv.sel.length === 1 ? AF.node(cv.sel[0]) : null;
        if (!n) return AF.flowInspector(box);
        var t = C.TYPES[n.type];
        var tabs = [['settings', 'Settings', 'sliders']].concat(t.noRun ? [] : [['run', 'Run settings', 'gear'], ['output', 'Output', 'terminal']]);
        if (!tabs.some(function (x) { return x[0] === AF.tab; })) AF.tab = 'settings';
        box.innerHTML = '<div class="ins-head"><div class="ic" style="background:' + t.color + '">' + U.icon(t.icon) + '</div><div style="flex:1;min-width:0"><input class="title" value="' + esc(n.title) + '"><div class="ty">' + esc(t.label) + ' · <span class="faint">' + esc(n.id) + '</span></div></div></div>' +
            '<div class="ins-tabs">' + tabs.map(function (x) { return '<button data-tab="' + x[0] + '" class="' + (AF.tab === x[0] ? 'on' : '') + '">' + U.icon(x[2]) + ' ' + x[1] + '</button>'; }).join('') + '</div><div class="ins-body" id="ins-body"></div>';
        U.$$('.ins-tabs button', box).forEach(function (b) { b.onclick = function () { AF.tab = b.getAttribute('data-tab'); AF.renderInspector(); }; });
        box.querySelector('input.title').oninput = function (e) { n.title = e.target.value; var el = cv.nodeEl(n.id); if (el) { var t1 = el.querySelector('.t1'); if (t1) t1.textContent = n.title; } AF.markDirty(true); saveDraft(); };
        var body = U.$('#ins-body');
        if (AF.tab === 'settings') { body.innerHTML = '<div class="ins-desc">' + esc(t.desc) + '</div>' + AF.fields(t.fields || [], n.config || (n.config = {}), 'config', n); AF.wireFields(body, n, 'config', t.fields || []); }
        else if (AF.tab === 'run') { body.innerHTML = AF.fields(C.RUN_FIELDS, n.settings || (n.settings = {}), 'settings', n); AF.wireFields(body, n, 'settings', C.RUN_FIELDS); }
        else AF.outputTab(body, n);
    };
    AF.fields = function (fields, obj, scope, n) {
        return fields.map(function (f, i) {
            if (f.show && !f.show(obj)) return '';
            if (f.t === 'info') return '<div class="info">' + esc(f.text).replace(/\{([^}]+)\}/g, '<code>{$1}</code>') + '</div>';
            var v = obj[f.k], id = 'fld-' + scope + '-' + f.k, lab = '<label for="' + id + '">' + esc(f.label) + (f.req ? ' <span class="req">*</span>' : '') +
                '<span class="fx">' + (f.tpl || f.t === 'code' || f.t === 'textarea' ? '<button data-vars="' + f.k + '" title="Insert a variable">{ }</button>' : '') + (f.ai ? '<button class="ai" data-aiw="' + f.k + '" title="Let Claude write it"><i class="fas fa-wand-magic-sparkles"></i> Write</button>' : '') + '</span></label>';
            var input = '';
            switch (f.t) {
                case 'textarea': input = '<textarea class="inp" id="' + id + '" data-k="' + f.k + '" rows="' + (f.rows || 3) + '" placeholder="' + esc(f.ph || '') + '">' + esc(v) + '</textarea>'; break;
                case 'code': input = '<textarea class="inp code" id="' + id + '" data-k="' + f.k + '" rows="' + (f.rows || 6) + '" spellcheck="false" placeholder="' + esc(f.ph || '') + '">' + esc(v) + '</textarea>'; break;
                case 'number': input = '<input class="inp" type="number" id="' + id + '" data-k="' + f.k + '" value="' + esc(v == null ? '' : v) + '"' + (f.min != null ? ' min="' + f.min + '"' : '') + (f.max != null ? ' max="' + f.max + '"' : '') + '>'; break;
                case 'select': input = '<select class="inp" id="' + id + '" data-k="' + f.k + '">' + f.opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; break;
                case 'bool': return '<div class="fld"><label class="toggle"><input type="checkbox" data-k="' + f.k + '"' + (v ? ' checked' : '') + '><span class="sw"></span>' + esc(f.label) + '</label></div>';
                case 'checks': input = '<div class="checks">' + f.opts.map(function (o) { var on = (v || []).indexOf(o[0]) >= 0; return '<label class="' + (on ? 'on' : '') + '"><input type="checkbox" data-ck="' + f.k + '" value="' + esc(o[0]) + '"' + (on ? ' checked' : '') + '>' + esc(o[1]) + '</label>'; }).join('') + '</div>'; break;
                case 'list': input = AF.listHtml(f, v || []); break;
                case 'rules': input = AF.rulesHtml(f, v || { combine: 'and', rules: [] }); break;
                case 'flowpick': input = '<select class="inp" id="' + id + '" data-k="' + f.k + '"><option value="">— pick a flow —</option>' + AF.flows.filter(function (x) { return !AF.flow || x.key !== AF.flow.key; }).map(function (x) { return '<option value="' + esc(x.key) + '"' + (x.key === v ? ' selected' : '') + '>' + esc(x.name) + ' (' + esc(x.key) + ')</option>'; }).join('') + (v && !AF.flows.some(function (x) { return x.key === v; }) ? '<option selected value="' + esc(v) + '">' + esc(v) + ' (not found)</option>' : '') + '</select>' + (v ? '<div style="margin-top:5px"><a href="#" data-openflow="' + esc(v) + '" style="font-size:11.5px;color:#7c3aed">Open that flow →</a></div>' : ''); break;
                case 'var': input = '<input class="inp" id="' + id + '" data-k="' + f.k + '" value="' + esc(v) + '" placeholder="variableName" spellcheck="false" style="font-family:Consolas,monospace">'; break;
                default: input = '<input class="inp" id="' + id + '" data-k="' + f.k + '" value="' + esc(v) + '" placeholder="' + esc(f.ph || '') + '"' + (f.tpl ? ' spellcheck="false"' : '') + '>';
            }
            void i; return '<div class="fld">' + lab + input + '</div>';
        }).join('');
    };
    AF.listHtml = function (f, arr) {
        return '<div class="lst" data-list="' + f.k + '">' + arr.map(function (row, i) {
            return '<div class="lr" data-i="' + i + '"><span class="grip" title="Move up"><i class="fas fa-grip-vertical" data-up="' + i + '"></i></span>' + f.cols.map(function (c) {
                var st = c.w ? 'width:' + c.w + 'px;flex:none' : 'flex:1';
                if (c.t === 'select') return '<select data-c="' + c.k + '" style="' + st + '">' + c.opts.map(function (o) { return '<option value="' + o[0] + '"' + (row[c.k] === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
                return '<input data-c="' + c.k + '" value="' + esc(row[c.k] == null ? '' : row[c.k]) + '" placeholder="' + esc(c.ph || '') + '" style="' + st + '"' + (c.tpl ? ' spellcheck="false"' : '') + '>';
            }).join('') + '<button class="x" data-rm="' + i + '" title="Remove"><i class="fas fa-xmark"></i></button></div>';
        }).join('') + '</div><button class="add-row" data-add="' + f.k + '"><i class="fas fa-plus"></i> Add</button>';
    };
    AF.rulesHtml = function (f, g) {
        return '<div class="rules" data-rules="' + f.k + '"><div class="comb">When <span class="seg"><button data-comb="and" class="' + (g.combine !== 'or' ? 'on' : '') + '">all</button><button data-comb="or" class="' + (g.combine === 'or' ? 'on' : '') + '">any</button></span> of these hold:</div>' +
            (g.rules || []).map(function (r, i) {
                var noR = /^(empty|notempty|true|false)$/.test(r.op);
                return '<div class="rule" data-ri="' + i + '"><input data-rc="left" value="' + esc(r.left) + '" placeholder="{variable}" spellcheck="false"><select data-rc="op">' + C.OPS.map(function (o) { return '<option value="' + o[0] + '"' + (r.op === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select><input data-rc="right" value="' + esc(r.right) + '" placeholder="value"' + (noR ? ' disabled style="opacity:.4"' : '') + '><button class="x" data-rrm="' + i + '" style="border:0;background:none;color:#cbd5e1;cursor:pointer"><i class="fas fa-xmark"></i></button></div>';
            }).join('') + '<button class="add-row" data-radd="1"><i class="fas fa-plus"></i> Add a rule</button><div class="info" style="margin-top:8px">Text comparisons ignore upper / lower case; numbers compare as numbers. Use <code>{rows.length}</code> for a count.</div></div>';
    };
    AF.wireFields = function (body, n, scope, fields) {
        var obj = n[scope] = n[scope] || {};
        var structural = function (k) { var f = fields.filter(function (x) { return x.k === k; })[0]; return (f && f.ports) || k === 'onError' || k === 'tools' || k === 'format' || k === 'op' || k === 'mode' || k === 'method' || k === 'checks'; };
        var redrawNode = U.debounce(function () { cv.renderNode(n.id); }, 160);
        var commit = function (k, reflow) {
            AF.markDirty(true); saveDraft();
            if (reflow) { var ports = C.ports(n).map(function (p) { return p.id; }); var before = AF.flow.edges.length; AF.flow.edges = AF.flow.edges.filter(function (e) { return e.from !== n.id || ports.indexOf(e.branch) >= 0; }); if (AF.flow.edges.length !== before) U.toast('Connections from removed outputs were taken away.', 'warn'); cv.flow = AF.flow; cv.render(); AF.renderInspector(); }
            else redrawNode();
            AF.validate();
            void k;
        };
        var snapOnce = U.debounce(function () { }, 800), snapped = false;
        var before = function () { if (!snapped) { AF.snap(); snapped = true; setTimeout(function () { snapped = false; }, 1500); } snapOnce(); };
        body.addEventListener('focusin', function (e) { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) lastFocus = e.target; });
        U.$$('[data-k]', body).forEach(function (el) {
            var k = el.getAttribute('data-k');
            var on = function () {
                before();
                var v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value;
                if (scope === 'config' && fields.filter(function (x) { return x.k === k; })[0] && fields.filter(function (x) { return x.k === k; })[0].t === 'var') v = String(v).replace(/[^A-Za-z0-9_$]/g, '');
                obj[k] = v; commit(k, false);
                if (structural(k) || fields.some(function (x) { return x.show; })) { if (el.tagName === 'SELECT' || el.type === 'checkbox') { if (structural(k)) commit(k, true); else AF.renderInspector(); } }
            };
            el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', on);
            if (el.classList.contains('code')) el.addEventListener('keydown', function (e) { if (e.key === 'Tab') { e.preventDefault(); var s = el.selectionStart; el.value = el.value.slice(0, s) + '    ' + el.value.slice(el.selectionEnd); el.selectionStart = el.selectionEnd = s + 4; on(); } });
        });
        U.$$('[data-ck]', body).forEach(function (el) {
            el.addEventListener('change', function () { before(); var k = el.getAttribute('data-ck'); var cur = (obj[k] || []).slice(), i = cur.indexOf(el.value); if (el.checked && i < 0) cur.push(el.value); if (!el.checked && i >= 0) cur.splice(i, 1); obj[k] = cur; el.parentNode.classList.toggle('on', el.checked); commit(k, false); AF.renderInspector(); });
        });
        U.$$('[data-list]', body).forEach(function (L) {
            var k = L.getAttribute('data-list'), fdef = fields.filter(function (x) { return x.k === k; })[0];
            L.addEventListener('input', function (e) { var r = e.target.closest('[data-i]'), c = e.target.getAttribute('data-c'); if (!r || !c) return; before(); obj[k][+r.getAttribute('data-i')][c] = e.target.value; commit(k, fdef.ports && c === 'name' ? false : false); if (fdef.ports) redrawNode(); });
            L.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT') { var r = e.target.closest('[data-i]'); before(); obj[k][+r.getAttribute('data-i')][e.target.getAttribute('data-c')] = e.target.value; commit(k, false); } });
            L.addEventListener('click', function (e) {
                var rm = e.target.closest('[data-rm]'), up = e.target.closest('[data-up]');
                if (rm) { before(); obj[k].splice(+rm.getAttribute('data-rm'), 1); commit(k, !!fdef.ports); AF.renderInspector(); }
                if (up) { var i = +up.getAttribute('data-up'); if (i > 0) { before(); var a = obj[k]; var tmp = a[i - 1]; a[i - 1] = a[i]; a[i] = tmp; commit(k, !!fdef.ports); AF.renderInspector(); } }
            });
        });
        U.$$('[data-add]', body).forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-add'), fdef = fields.filter(function (x) { return x.k === k; })[0]; before(); (obj[k] = obj[k] || []).push(typeof fdef.add === 'function' ? fdef.add() : E.clone(fdef.add)); commit(k, !!fdef.ports); AF.renderInspector(); }; });
        U.$$('[data-rules]', body).forEach(function (R0) {
            var k = R0.getAttribute('data-rules'), g = obj[k] = obj[k] || { combine: 'and', rules: [] };
            R0.addEventListener('input', function (e) { var r = e.target.closest('[data-ri]'); if (!r) return; before(); g.rules[+r.getAttribute('data-ri')][e.target.getAttribute('data-rc')] = e.target.value; commit(k, false); });
            R0.addEventListener('change', function (e) { if (e.target.tagName !== 'SELECT') return; var r = e.target.closest('[data-ri]'); before(); g.rules[+r.getAttribute('data-ri')].op = e.target.value; commit(k, false); AF.renderInspector(); });
            R0.addEventListener('click', function (e) {
                var c = e.target.closest('[data-comb]'), rm = e.target.closest('[data-rrm]'), add = e.target.closest('[data-radd]');
                if (c) { before(); g.combine = c.getAttribute('data-comb'); commit(k, false); AF.renderInspector(); }
                if (rm) { before(); g.rules.splice(+rm.getAttribute('data-rrm'), 1); commit(k, false); AF.renderInspector(); }
                if (add) { before(); g.rules.push({ left: '', op: 'eq', right: '' }); commit(k, false); AF.renderInspector(); }
            });
        });
        U.$$('[data-vars]', body).forEach(function (b) { b.onclick = function (e) { e.preventDefault(); var inp = body.querySelector('[data-k="' + b.getAttribute('data-vars') + '"]'); AF.varMenu(b, inp, n); }; });
        U.$$('[data-aiw]', body).forEach(function (b) { b.onclick = function (e) { e.preventDefault(); var k = b.getAttribute('data-aiw'); window.AFAI.writeField(n, fields.filter(function (x) { return x.k === k; })[0], function (text) { before(); obj[k] = text; commit(k, false); AF.renderInspector(); }); }; });
        U.$$('[data-openflow]', body).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); AF.open(a.getAttribute('data-openflow')); }; });
    };
    AF.varMenu = function (btn, inp, n) {
        U.$$('.varmenu').forEach(function (m) { m.remove(); });
        var vars = E.upstreamVars(AF.flow, n.id, AF.lastCtx), r = btn.getBoundingClientRect(), m = document.createElement('div');
        m.className = 'varmenu'; m.style.left = Math.max(8, Math.min(r.right - 300, innerWidth - 310)) + 'px'; m.style.top = (r.bottom + 4) + 'px';
        var groups = [['var', 'From earlier steps'], ['run', 'Seen in the last run'], ['col', 'Columns / fields (last run)'], ['builtin', 'Built in']];
        m.innerHTML = groups.map(function (g) {
            var list = vars.filter(function (v) { return g[0] === 'var' ? ['run', 'col', 'builtin'].indexOf(v.kind) < 0 : v.kind === g[0]; });
            return list.length ? '<div class="vh">' + g[1] + '</div>' + list.map(function (v) { return '<div class="vi" data-v="' + esc(v.v) + '"><code>{' + esc(v.v) + '}</code><span>' + esc(v.from) + '</span></div>'; }).join('') : '';
        }).join('') + '<div class="vh">Filters</div><div class="vi" style="cursor:default;display:block;font-size:11px;color:#64748b;line-height:1.6">{x|sql} quoted for SQL · {list|csv} for IN (…) · {rows|table} Markdown table · {rows|htmltable} · {v|default:none} · {x|upper} · {rows|sum:AMOUNT} · {rows|pluck:NAME} · {x|json}</div>';
        document.body.appendChild(m);
        var off = function (e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
        setTimeout(function () { document.addEventListener('mousedown', off, true); }, 0);
        U.$$('[data-v]', m).forEach(function (el) {
            el.onclick = function () {
                var target = inp || lastFocus; if (!target) return;
                var t = '{' + el.getAttribute('data-v') + '}', s = target.selectionStart != null ? target.selectionStart : target.value.length;
                target.value = target.value.slice(0, s) + t + target.value.slice(target.selectionEnd != null ? target.selectionEnd : s);
                target.focus(); target.selectionStart = target.selectionEnd = s + t.length;
                target.dispatchEvent(new Event('input', { bubbles: true }));
                m.remove(); document.removeEventListener('mousedown', off, true);
            };
        });
    };
    AF.outputTab = function (body, n) {
        var run = AF.watch, st = run && run.nodeState ? run.nodeState[n.id] : null, c = n.config || {};
        if (!st) { body.innerHTML = '<div class="empty"><i class="fas fa-terminal big"></i>No run output for this node yet.<br>Run the flow, or test this node alone with the last run\'s variables.<br><br><button class="btn" id="o-test"><i class="fas fa-vial"></i> Test this node</button></div>'; U.$('#o-test').onclick = function () { AF.testNode(n.id); }; return; }
        var val = c.outputVar && run.ctx ? run.ctx[c.outputVar] : undefined;
        body.innerHTML = '<div class="kv" style="margin-bottom:10px"><span class="k">Status</span><span>' + U.statusPill(st.status === 'ok' ? 'OK' : st.status === 'failed' ? 'FAILED' : st.status === 'waiting' ? 'WAITING' : st.status === 'running' ? 'RUNNING' : st.status.toUpperCase()) + '</span>' +
            (st.ms != null ? '<span class="k">Time</span><span>' + R.fmtMs(st.ms) + (st.count > 1 ? ' · ran ' + st.count + '×' : '') + '</span>' : '') + (st.branch && st.branch !== 'out' ? '<span class="k">Road taken</span><span><b>' + esc(st.branch) + '</b></span>' : '') + '</div>' +
            (st.err ? '<div class="note-err" style="margin:0 0 10px">' + esc(st.err) + '</div>' : '') +
            (st.sub && st.sub.length ? '<div class="fld"><label>Agent steps</label><div class="out-box" style="max-height:200px">' + st.sub.map(function (s) { return (s.ok ? '✓ ' : '✗ ') + s.tool + ': ' + esc(s.input) + '\n   ↳ ' + esc(s.out); }).join('\n') + '</div></div>' : '') +
            (val !== undefined ? '<div class="fld"><label>{' + esc(c.outputVar) + '}' + (Array.isArray(val) ? ' — ' + val.length + ' item(s)' : '') + '<span class="fx"><button id="o-big" title="Open it large — copy, download, print"><i class="fas fa-up-right-and-down-left-from-center"></i> Open</button></span></label>' +
                '<div class="out-fmt" id="o-fmt">' + U.fmtValue(val) + '</div><details class="raw-d"><summary>Raw value</summary><div class="out-box json">' + U.json(val) + '</div></details></div>'
                : st.out ? '<div class="fld"><label>Output</label><div class="out-box">' + esc(st.out) + '</div></div>' : '');
        U.wireLinks(U.$('#o-fmt'));
        var big = U.$('#o-big'); if (big) big.onclick = function () { var t = C.TYPES[n.type] || {}; U.outputViewer({ title: n.title, sub: (AF.flow && AF.flow.name || '') + ' · {' + c.outputVar + '}', value: val, valueTitle: n.title, valueIcon: t.icon, valueColor: t.color, valueName: c.outputVar }); };
    };
    AF.edgeInspector = function (box) {
        var e = AF.flow.edges.filter(function (x) { return x.id === cv.selEdge; })[0]; if (!e) { cv.selEdge = null; return AF.renderInspector(); }
        var a = AF.node(e.from), b = AF.node(e.to), p = cv.portInfo(e.from, e.branch) || { label: e.branch };
        box.innerHTML = '<div class="ins-head"><div class="ic" style="background:#64748b"><i class="fas fa-arrow-right-long"></i></div><div><b>Connection</b><div class="ty">' + esc(p.label) + '</div></div></div><div class="ins-body">' +
            '<div class="kv"><span class="k">From</span><span>' + esc(a ? a.title : '?') + '</span><span class="k">Road</span><span><b>' + esc(p.label) + '</b></span><span class="k">To</span><span>' + esc(b ? b.title : '?') + '</span></div>' +
            '<div style="display:flex;gap:6px;margin-top:14px"><button class="btn" id="ed-ins"><i class="fas fa-plus"></i> Insert a step</button><button class="btn stop" id="ed-del"><i class="fas fa-trash"></i> Delete</button></div></div>';
        U.$('#ed-del').onclick = function () { AF.deleteEdge(e.id); };
        U.$('#ed-ins').onclick = function (ev) { AF.quickAdd({ x: ev.clientX, y: ev.clientY }, function (type) { AF.insertOnEdge(e.id, type); }); };
    };
    AF.flowInspector = function (box) {
        var f = AF.flow, start = f.nodes.filter(function (n) { return n.type === 'start'; })[0];
        box.innerHTML = '<div class="ins-head"><div class="ic" style="background:linear-gradient(135deg,#8b5cf6,#4f46e5)"><i class="fas fa-diagram-project"></i></div><div style="flex:1"><b>Flow settings</b><div class="ty">' + f.nodes.length + ' nodes · ' + f.edges.length + ' connections' + (f.version ? ' · v' + f.version : ' · not saved yet') + '</div></div></div><div class="ins-body">' +
            '<div class="fld"><label>Description</label><textarea class="inp" id="fl-desc" rows="3" placeholder="What does this flow do, for whom?">' + esc(f.description) + '</textarea></div>' +
            '<div class="fld"><label>Folder</label><input class="inp" id="fl-folder" value="' + esc(f.folder) + '" placeholder="e.g. MRA, Finance"></div>' +
            '<div class="fld"><label>Tags</label><input class="inp" id="fl-tags" value="' + esc(f.tags) + '" placeholder="comma separated"></div>' +
            '<div class="card" style="margin:14px 0 10px"><div class="card-h"><i class="fas fa-clock" style="color:#7c3aed"></i> Schedule<span class="sp"></span><button class="btn sm" id="fl-sched">' + (f.isNew ? 'Save first' : 'Edit') + '</button></div><div class="card-b" style="font-size:12px">' + (f.schedOn ? '<b>' + esc(E.sched.describe(f.sched)) + '</b><br><span class="muted">Next run ' + esc(f.nextRun || '—') + '</span>' : '<span class="muted">' + (f.pendingSched ? 'The template\'s schedule is offered after the first save: ' + esc(E.sched.describe(f.pendingSched)) : 'Runs only when you press Run (or another flow calls it).') + '</span>') + '</div></div>' +
            '<div class="card" style="margin-bottom:10px"><div class="card-h"><i class="fas fa-play" style="color:#0f766e"></i> Inputs</div><div class="card-b" style="font-size:12px">' + (start && (start.config.inputs || []).length ? (start.config.inputs || []).map(function (i) { return '<code style="background:#f5f3ff;color:#5b21b6;padding:1px 5px;border-radius:4px">{' + esc(i.key) + '}</code> ' + esc(i.label || ''); }).join('<br>') : '<span class="muted">No inputs — edit the Start node to add some.</span>') + '</div></div>' +
            '<div class="card"><div class="card-h"><i class="fas fa-chart-line" style="color:#2563eb"></i> Recent runs<span class="sp"></span>' + (f.isNew ? '' : '<button class="btn sm" id="fl-mon">Monitor</button>') + '</div><div class="card-b" id="fl-runs" style="font-size:12px"><span class="muted">' + (f.isNew ? 'Not saved yet.' : '<i class="fas fa-circle-notch fa-spin"></i>') + '</span></div></div>' +
            '<div class="info" style="margin-top:12px">Tips: drag from a node\'s dot to connect · click a dot to add the next step · drop a connection on empty space to pick a node · Shift + drag to select several · Ctrl+Z undo · Ctrl+C / V copy · Del delete.</div></div>';
        var bind = function (id, k) { U.$(id).oninput = function (e) { f[k] = e.target.value; AF.markDirty(true); saveDraft(); }; };
        bind('#fl-desc', 'description'); bind('#fl-folder', 'folder'); bind('#fl-tags', 'tags');
        U.$('#fl-sched').onclick = function () { if (f.isNew) AF.save(); else window.AFM.schedDialog(f.key); };
        if (!f.isNew) {
            U.$('#fl-mon').onclick = function () { AF.view('monitor'); window.AFM.filterFlow(f.key); };
            if (H.hasHost()) S.runs.list({ flow: f.key, days: 30, max: 8 }).then(function (rs) {
                var el = U.$('#fl-runs'); if (!el) return;
                el.innerHTML = rs.length ? rs.map(function (r) { return '<div style="display:flex;gap:8px;align-items:center;padding:4px 0;cursor:pointer" data-run="' + esc(r.key) + '">' + U.statusPill(r.status) + '<span class="muted">' + esc(U.when(r.started)) + '</span><span class="faint" style="margin-left:auto">' + (r.ms != null ? R.fmtMs(r.ms) : '') + '</span></div>'; }).join('') : '<span class="muted">Never ran.</span>';
                U.$$('[data-run]', el).forEach(function (d) { d.onclick = function () { window.AFM.runDrawer(d.getAttribute('data-run')); }; });
            }).catch(function () { var el = U.$('#fl-runs'); if (el) el.innerHTML = '<span class="muted">—</span>'; });
        }
    };
    AF.memoryDialog = function () {
        var f = AF.flow; if (!f || f.isNew) { U.toast('Save the flow first.', 'warn'); return; }
        var mem = S.memory(f.key);
        mem.all().then(function (rows) {
            U.modal({ title: 'Memory of “' + f.name + '”', icon: 'brain', cls: 'mid', body: rows.length ? '<table class="tbl"><thead><tr><th>Key</th><th>Value</th><th>Saved</th><th></th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td><code>' + esc(r.MEM_KEY) + '</code></td><td style="max-width:360px;word-break:break-word">' + esc(String(r.MEM_VALUE || '').slice(0, 400)) + '</td><td class="muted">' + esc(r.CHANGED_ON || '') + ' ' + esc(r.CHANGED_BY || '') + '</td><td><button class="btn sm" data-forget="' + esc(r.MEM_KEY) + '">Forget</button></td></tr>'; }).join('') + '</tbody></table>' : '<div class="empty">Nothing remembered yet. Memory nodes and agents with the memory tool save values here between runs.</div>',
                buttons: [{ label: 'Close' }], onOpen: function (el) { U.$$('[data-forget]', el).forEach(function (b) { b.onclick = function () { mem.del(b.getAttribute('data-forget')).then(function () { b.closest('tr').remove(); }); }; }); } });
        }).catch(function (e) { U.toast(e.message, 'err'); });
    };

    // ── running ─────────────────────────────────────────────────────────────
    AF.inputsFor = function (f) {
        var start = f.nodes.filter(function (n) { return n.type === 'start'; })[0], inputs = (start && start.config.inputs) || [];
        if (!inputs.length) return Promise.resolve({});
        var saved = {}; try { saved = JSON.parse(localStorage.getItem('af.inputs.' + (f.key || 'new')) || '{}'); } catch (e) { }
        return new Promise(function (res) {
            U.modal({ title: 'Run “' + f.name + '”', icon: 'play', body: inputs.map(function (i, k) {
                var v = saved[i.key] != null ? saved[i.key] : i.default != null ? i.default : '', id = 'ri-' + k;
                var inp = i.type === 'textarea' ? '<textarea class="inp" id="' + id + '" rows="4">' + esc(v) + '</textarea>' : i.type === 'bool' ? '<select class="inp" id="' + id + '"><option value="true"' + (String(v) === 'true' ? ' selected' : '') + '>Yes</option><option value="false"' + (String(v) !== 'true' ? ' selected' : '') + '>No</option></select>' : '<input class="inp" id="' + id + '" type="' + (i.type === 'number' ? 'number' : i.type === 'date' ? 'date' : 'text') + '" value="' + esc(v) + '">';
                return '<div class="fld"><label for="' + id + '">' + esc(i.label || i.key) + ' <span class="faint" style="font-weight:600">{' + esc(i.key) + '}</span></label>' + inp + '</div>';
            }).join(''), onClose: function (v) { res(v || null); },
            buttons: [{ label: 'Cancel', value: null }, { label: 'Run', cls: 'go', icon: 'play', act: function (close, el) {
                var out = {}; inputs.forEach(function (i, k) { var v = el.querySelector('#ri-' + k).value; out[i.key] = i.type === 'number' ? (v === '' ? '' : +v) : i.type === 'bool' ? v === 'true' : v; });
                try { localStorage.setItem('af.inputs.' + (f.key || 'new'), JSON.stringify(out)); } catch (e) { }
                close(out); return false;
            } }] });
        });
    };
    AF.run = function (opts) {
        opts = opts || {};
        var f = AF.flow; if (!f) return;
        if (AF.watch && !AF.watch.done) { U.toast('This flow is already running — Stop it first, or open the monitor.', 'warn'); return; }
        var errs = E.validate(f, { flowKey: f.key }).filter(function (i) { return i.level === 'error'; });
        var go = errs.length ? U.confirm('The flow has ' + errs.length + ' problem(s):\n• ' + errs.slice(0, 5).map(function (i) { return i.msg; }).join('\n• ') + '\n\nRun it anyway?', 'Run anyway') : Promise.resolve(true);
        go.then(function (ok) {
            if (!ok) return;
            return AF.inputsFor(f).then(function (inputs) {
                if (!inputs) return;
                var run = R.start(AF.flowObj(), { inputs: inputs, trigger: 'MANUAL', interactive: true, record: opts.record !== false && !f.isNew });
                if (f.isNew && opts.record !== false) U.toast('Unsaved flow: this run is not recorded in the monitor. Save to keep its history.', 'warn');
                AF.watchRun(run);
            });
        });
    };
    AF.runFrom = function (id) {
        var f = AF.flow; if (!AF.lastCtx) { U.toast('Run the flow once first — "Run from here" reuses that run\'s variables.', 'warn'); return; }
        AF.watchRun(R.start(AF.flowObj(), { trigger: 'MANUAL', interactive: true, record: !f.isNew, from: { node: id, ctx: E.clone(AF.lastCtx), frames: [] } }));
    };
    AF.testNode = function (id) {
        var n = AF.node(id); if (!n) return;
        var tmp = { key: AF.flow.key || '(test)', name: (AF.flow.name || 'Flow') + ' · test ' + n.title, version: AF.flow.version, nodes: [E.clone(n)], edges: [] };
        var run = R.start(tmp, { trigger: 'TEST', interactive: true, record: false, from: { node: id, ctx: E.clone(AF.lastCtx || {}), frames: [] } });
        AF.watchRun(run, true);
        AF.tab = 'output';
    };
    AF.watchRun = function (run, keepOthers) {
        AF.watch = run; AF.watchKeep = !!keepOthers; AF.outNew = false;
        AF.showConsole(run.done && AF.hasOutput(run) ? 'output' : 'log');
        AF.paintRun(); AF.toolbar();
    };
    var raf = 0;
    AF.onRun = function (run, ev) {
        if (ev && ev.type === 'task' && run && run.interactive && window.AFM) window.AFM.taskDialog(ev.task, run);
        if (ev && ev.type === 'task-done' && window.AFM) window.AFM.taskDone(ev.task.key);
        if (ev && (ev.type === 'run-start' || ev.type === 'run-end' || ev.type === 'task' || ev.type === 'task-done' || ev.type === 'gone' || ev.type === 'sched')) { if (window.AFM) window.AFM.badges(); }
        if (ev && ev.type === 'sched') { AF.schedChip(); return; }
        if (!run || run !== AF.watch) return;
        if (!raf) raf = requestAnimationFrame(function () { raf = 0; AF.paintRun(); if (AF.con === 'log' || AF.con === 'vars') AF.renderConsole(); });
        if (ev && ev.type === 'run-end') {
            AF.lastCtx = run.ctx || AF.lastCtx;
            if (run.status === 'OK' && AF.hasOutput(run)) { AF.outNew = AF.conMin() || AF.con !== 'output'; AF.con = 'output'; }
            AF.toolbar(); AF.renderInspector(true); AF.renderConsole();
            var r = run.result || {};
            if (run.status === 'OK') U.toast('“' + run.flowName + '” finished in ' + R.fmtMs(run.ms || 0) + (run.cost ? ' · AI $' + run.cost.toFixed(4) : ''), 'ok');
            else if (run.status === 'FAILED') U.toast('“' + run.flowName + '” failed: ' + (r.error || ''), 'err');
            if (run.status !== 'WAITING') setTimeout(function () { if (AF.watch === run) { run.live = false; AF.paintRun(); } }, 1500);
            if (AF.flow && !AF.flow.isNew && run.recorded) setTimeout(AF.loadList, 1500);
        }
    };
    AF.paintRun = function () {
        var run = AF.watch, cvEl = U.$('#cv'), bar = cvEl.querySelector('.runbar');
        if (!run || (AF.flow && run.flowKey !== (AF.flow.key || '(unsaved)') && !AF.watchKeep && run.trigger !== 'TEST')) { cv.setRun(null); if (bar) bar.remove(); AF.paintConSum(); return; }
        run.live = !run.done;
        cv.setRun(run);
        if (!bar) { bar = document.createElement('div'); bar.className = 'runbar'; cvEl.appendChild(bar); }
        var cur = run.node ? (AF.node(run.node) || {}).title : '', secs = Math.round((Date.now() - run.startedAt.getTime()) / 1000);
        bar.innerHTML = run.done
            ? U.statusPill(run.status) + '<span>' + R.fmtMs(run.ms || 0) + ' · ' + run.steps + ' steps' + (run.cost ? ' · AI $' + run.cost.toFixed(4) : '') + '</span>' + (AF.hasOutput(run) ? '<button class="btn sm pri" id="rb-out" title="The output of this run, formatted"><i class="fas fa-file-lines"></i> Output</button>' : '') + '<button class="btn sm" id="rb-clear">Clear</button>' + (run.recorded ? '<button class="btn sm" id="rb-mon">Details</button>' : '')
            : (run.status === 'WAITING' ? '<i class="fas fa-hand" style="color:#d97706"></i> Waiting for a person' + (run.waiting ? ': ' + esc(run.waiting.task.title) : '') + '<button class="btn sm pri" id="rb-ans">Answer</button>' : '<i class="fas fa-circle-notch fa-spin spin"></i> Running · step ' + run.steps + (cur ? ' · ' + esc(cur) : '') + ' · ' + secs + ' s') + '<button class="btn sm stop" id="rb-stop"><i class="fas fa-stop"></i> Stop</button>';
        var b;
        if ((b = bar.querySelector('#rb-clear'))) b.onclick = function () { AF.watch = null; AF.outNew = false; cv.setRun(null); bar.remove(); AF.toolbar(); AF.renderConsole(); };
        if ((b = bar.querySelector('#rb-mon'))) b.onclick = function () { window.AFM.runDrawer(run.key); };
        if ((b = bar.querySelector('#rb-out'))) b.onclick = function () { AF.openOutput(); };
        if ((b = bar.querySelector('#rb-stop'))) b.onclick = function () { R.cancel(run.key); };
        if ((b = bar.querySelector('#rb-ans'))) b.onclick = function () { if (run.waiting) window.AFM.taskDialog(run.waiting.task, run); };
        AF.paintConSum();
        if (!run.done && !AF.tick) AF.tick = setInterval(function () { if (!AF.watch || AF.watch.done) { clearInterval(AF.tick); AF.tick = null; return; } AF.paintRun(); }, 1000);
    };
    /** Shows a stored run on the canvas (from the monitor). */
    AF.showStoredRun = function (meta) {
        var go = !AF.flow || AF.flow.key !== meta.flowKey ? AF.open(meta.flowKey) : Promise.resolve();
        return Promise.resolve(go).then(function () {
            if (!AF.flow || AF.flow.key !== meta.flowKey) return;
            var run = { key: meta.key, flowKey: meta.flowKey, flowName: meta.flowName, status: meta.status, done: true, steps: meta.steps, ms: meta.ms, cost: meta.cost, nodeState: {}, hotEdges: {}, logs: [], startedAt: new Date(String(meta.started).replace(' ', 'T')), recorded: true, ctx: meta.state && meta.state.ctx, storedOutput: meta.state && meta.state.output !== undefined ? meta.state.output : (meta.output || undefined) };
            var seen = {}; (meta.trace || []).forEach(function (s) { var ns = run.nodeState[s.node] = run.nodeState[s.node] || {}; ns.status = s.status; ns.ms = s.ms; ns.branch = s.branch; ns.out = s.out; ns.err = s.err; ns.count = (ns.count || 0) + 1; ns.sub = s.sub; seen[s.node] = true; run.logs.push({ t: (s.at || '').slice(11), kind: s.status === 'ok' ? 'ok' : s.status === 'skipped' ? 'skip' : 'err', text: (s.title || s.node) + (s.status === 'ok' ? ' ✓' + (s.branch && s.branch !== 'out' ? ' → ' + s.branch : '') : ' ' + s.status + (s.err ? ': ' + s.err : '')) + (s.ms != null ? ' (' + s.ms + ' ms)' : ''), node: s.node }); });
            (meta.trace || []).forEach(function (s) { if (!s.branch) return; AF.flow.edges.forEach(function (e) { if (e.from === s.node && e.branch === s.branch && seen[e.to]) run.hotEdges[e.id] = 1; }); });
            if (meta.state && meta.state.ctx) AF.lastCtx = meta.state.ctx;
            AF.view('studio'); AF.watchRun(run);
        });
    };

    // ── console ─────────────────────────────────────────────────────────────
    // Run log / Output / Variables / Problems. Hide / Show is remembered on this PC (af.con.min); a run never opens a log the
    // person hid — the canvas shows the progress and the Output button the result.
    AF.conMin = function () { try { return localStorage.getItem('af.con.min') === '1'; } catch (e) { return false; } };
    AF.setConsoleMin = function (min) {
        try { localStorage.setItem('af.con.min', min ? '1' : '0'); } catch (e) { }
        var con = U.$('#con'); if (!con) return;
        con.classList.toggle('min', !!min);
        var b = U.$('#con-min'); if (b) b.innerHTML = min ? '<i class="fas fa-chevron-up"></i> Show' : '<i class="fas fa-chevron-down"></i> Hide';
        if (b) b.title = (min ? 'Show' : 'Hide') + ' the run log (Ctrl+`)';
        var t = U.$('#tb-log'); if (t) { t.classList.toggle('on', !min); var ch = t.querySelector('.chev'); if (ch) ch.className = 'fas fa-chevron-' + (min ? 'up' : 'down') + ' chev'; }
        if (!min) { if (AF.con === 'output') AF.outNew = false; AF.renderConsole(); AF.paintOutFlags(); }
        AF.paintConSum();
        setTimeout(function () { cv.drawMini(); }, 0);
    };
    AF.console = function () {
        var con = U.$('#con'), h = 210; try { h = +localStorage.getItem('af.con.h') || 210; } catch (e) { }
        con.style.height = h + 'px';
        con.innerHTML = '<div class="resize"></div><div class="con-head" title="">' + [['log', 'Run log', 'list'], ['output', 'Output', 'file-lines'], ['vars', 'Variables', 'cube'], ['issues', 'Problems', 'circle-exclamation']].map(function (t) { return '<button class="t" data-c="' + t[0] + '">' + U.icon(t[2]) + ' ' + t[1] + (t[0] === 'output' ? '<span class="newdot"></span>' : '') + '</button>'; }).join('') +
            '<span class="sp" id="con-sum"></span><button class="iconbtn" id="con-pop" title="Open the output in a large reader (Ctrl+Shift+O)"><i class="fas fa-up-right-and-down-left-from-center"></i></button><button class="iconbtn" id="con-copy" title="Copy"><i class="fas fa-copy"></i></button><button class="con-tog" id="con-min"></button></div><div class="con-body" id="con-body"></div>';
        U.$$('.con-head .t', con).forEach(function (b) { b.onclick = function () { AF.showConsole(b.getAttribute('data-c'), true); }; });
        U.$('#con-min').onclick = function (e) { e.stopPropagation(); AF.setConsoleMin(!con.classList.contains('min')); };
        // a click on the empty part of the bar (or the run summary) hides / shows it too
        con.querySelector('.con-head').addEventListener('click', function (e) { if (e.target === e.currentTarget || e.target.id === 'con-sum' || e.target.closest('#con-sum')) AF.setConsoleMin(!con.classList.contains('min')); });
        U.$('#con-pop').onclick = function () { AF.openOutput(); };
        U.$('#con-copy').onclick = function () {
            if (AF.con === 'output') { var d = AF.outData(); if (d) { U.copyRich(U.fmtValue(d.value), U.textValue(d.value)); return; } }
            var t = U.$('#con-body').innerText; if (navigator.clipboard) navigator.clipboard.writeText(t); U.toast('Copied', 'ok', 1200);
        };
        con.querySelector('.resize').addEventListener('mousedown', function (e) {
            var y0 = e.clientY, h0 = con.classList.contains('min') ? 34 : con.offsetHeight; e.preventDefault();
            var mv = function (ev) { var nh = Math.max(80, Math.min(innerHeight - 260, h0 - (ev.clientY - y0))); con.style.height = nh + 'px'; if (con.classList.contains('min')) AF.setConsoleMin(false); };
            var up = function () { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); try { localStorage.setItem('af.con.h', con.offsetHeight); } catch (er) { } cv.drawMini(); };
            document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
        });
        var body = U.$('#con-body'); U.wireLinks(body);
        body.addEventListener('click', function (e) {
            var ob = e.target.closest('[data-out]'); if (ob) { var a = ob.getAttribute('data-out'); if (a === 'fmt' || a === 'raw') { AF.outMode = a; AF.renderConsole(); } else if (a === 'open') AF.openOutput(); else if (a === 'tab') { e.preventDefault(); AF.showConsole('output', true); } else if (a === 'copy') { var d = AF.outData(); if (d) U.copyRich(U.fmtValue(d.value), U.textValue(d.value)); } return; }
            var fx = e.target.closest('[data-fix]'); if (fx) { e.stopPropagation(); if (fx.getAttribute('data-fix') === 'mra') AF.fixToMra(fx.getAttribute('data-fnode')); return; }
            if (e.target.closest('.out-step')) return;
            var ln = e.target.closest('[data-node]'); if (ln && AF.node(ln.getAttribute('data-node'))) { cv.select([ln.getAttribute('data-node')]); cv.center(ln.getAttribute('data-node')); }
        });
        con.classList.toggle('min', AF.conMin());
        AF.setConsoleMin(AF.conMin());
        AF.renderConsole();
    };
    /** tab: log | output | vars | issues. force = the person asked for it (opens a hidden log). */
    AF.showConsole = function (tab, force) {
        AF.con = tab;
        if (force && AF.conMin()) { AF.setConsoleMin(false); return; }
        if (tab === 'output' && !AF.conMin()) AF.outNew = false;
        AF.renderConsole(); AF.paintOutFlags();
    };
    /** One line on the console bar: how the last run went (shown most clearly while the log is hidden). */
    /** Problems › "Replace with the MRA interface node": an HTTP node with a made-up MRA address becomes the real MRA node, in place
     *  (same position, title and roads; the order number is taken from the body, e.g. {ord.ORDER_NUMBER}). Undo brings it back. */
    AF.fixToMra = function (id) {
        var n = AF.node(id); if (!n) return;
        AF.snap();
        var c = n.config || {}, src = String(c.body || '') + ' ' + String(c.url || ''), m = /\{\s*([A-Za-z_$][\w$]*)\.(ORDER_NUMBER|ORDERNUMBER|ORDER_NO|ORDER)\b[^}]*\}/i.exec(src);
        var cfg = C.TYPES.mra.def();
        cfg.orders = m ? '{' + m[1] + '.' + m[2] + '}' : '{orders}';
        var inLoop = AF.flow.edges.some(function (e) { return e.to === n.id && e.branch === 'each'; });
        // a person approving upstream (e.g. an Approval before the For each) already checked the list: no second approval per order
        var seen = {}, todo = [n.id], approvedBefore = false;
        while (todo.length) { var cur = todo.pop(); AF.flow.edges.forEach(function (e) { if (e.to === cur && !seen[e.from]) { seen[e.from] = 1; var a = AF.node(e.from); if (a && (a.type === 'approve' || a.type === 'review') && e.branch === 'approved') approvedBefore = true; todo.push(e.from); } }); }
        if (inLoop && approvedBefore) cfg.approve = false;
        n.type = 'mra'; n.config = cfg; if (!n.title || /^http/i.test(n.title)) n.title = 'MRA interface';
        cv.flow = AF.flow; cv.render(); cv.select([n.id]); AF.changed(); AF.tab = 'settings'; AF.renderInspector();
        U.toast('“' + n.title + '” is now the MRA interface node (orders: ' + cfg.orders + ')' + (inLoop && approvedBefore ? ' — it runs once per order; the Approval before the loop covers the list' : inLoop ? ' — it runs once per order and asks a person each time; an Approval before the loop could check the whole list once instead' : '') + '. Steps that wrote your own MRA log row can go: the app logs every try in WMS_MRA_INTERFACE_STATUS.', 'ok', 9000);
    };
    AF.paintConSum = function () {
        var el = U.$('#con-sum'); if (!el) return;
        var run = AF.watch;
        if (!run) { el.innerHTML = AF.conMin() ? '<span class="cs-hint">Run log hidden — click to show</span>' : ''; return; }
        var secs = run.done ? R.fmtMs(run.ms || 0) : Math.round((Date.now() - run.startedAt.getTime()) / 1000) + ' s', cur = run.node ? (AF.node(run.node) || {}).title : '';
        var ic = run.done ? ({ OK: '<i class="fas fa-circle-check" style="color:#4ade80"></i>', FAILED: '<i class="fas fa-circle-xmark" style="color:#f87171"></i>', WAITING: '<i class="fas fa-hand" style="color:#fbbf24"></i>', CANCELLED: '<i class="fas fa-ban" style="color:#94a3b8"></i>' }[run.status] || '<i class="fas fa-circle" style="color:#94a3b8"></i>') : run.status === 'WAITING' ? '<i class="fas fa-hand" style="color:#fbbf24"></i>' : '<i class="fas fa-circle-notch fa-spin" style="color:#a78bfa"></i>';
        var word = run.done ? ({ OK: 'Succeeded', FAILED: 'Failed', WAITING: 'Waiting for a person', CANCELLED: 'Stopped' }[run.status] || run.status) : run.status === 'WAITING' ? 'Waiting for a person' : 'Running' + (cur ? ' · ' + cur : '');
        var last = run.logs && run.logs.length ? run.logs[run.logs.length - 1].text : '';
        el.innerHTML = '<span class="cs">' + ic + ' <b>' + esc(word) + '</b> · ' + esc(secs) + ' · ' + (run.steps || 0) + ' steps' + (AF.conMin() && last ? '<span class="cs-last"> — ' + esc(last) + '</span>' : '') + '</span>';
    };
    AF.paintOutFlags = function () {
        var on = !!AF.outNew;
        U.$$('.con-head .t[data-c="output"]').forEach(function (b) { b.classList.toggle('fresh', on); });
        var t = U.$('#tb-out');
        if (t) { var has = AF.hasOutput(); t.disabled = !has; t.innerHTML = '<i class="fas fa-file-lines" style="color:' + (has ? '#7c3aed' : '#94a3b8') + '"></i> Output' + (on ? '<span class="newdot"></span>' : ''); }
        var pop = U.$('#con-pop'); if (pop) pop.style.display = AF.con === 'output' && AF.hasOutput() ? '' : 'none';
    };

    // ── output (formatted) ─────────────────────────────────────────────────
    /** The final output of the run on screen (End node / the stored run) and every step's saved variable, in the order they ran. */
    AF.outData = function (run) {
        run = run || AF.watch; if (!run) return null;
        var value = run.result ? run.result.output : run.storedOutput, ctx = run.ctx || (run.done ? AF.lastCtx : null) || {}, steps = [], seen = {};
        Object.keys(run.nodeState || {}).forEach(function (id) {
            var n = AF.node(id), c = n && n.config, ns = run.nodeState[id];
            if (!n || !c || !c.outputVar || seen[c.outputVar] || !ns || ns.status === 'skipped') return;
            var v = ctx[c.outputVar]; if (v === undefined) return;
            seen[c.outputVar] = 1; var t = C.TYPES[n.type] || {};
            steps.push({ node: id, title: n.title, icon: t.icon, color: t.color, name: c.outputVar, value: v });
        });
        if (value === undefined && !steps.length) return null;
        return { value: value, steps: steps, title: (AF.flow && AF.flow.name) || run.flowName || 'Output', sub: (run.flowName || '') + ' · ' + R.fmtMs(run.ms || 0) + ' · ' + (run.steps || 0) + ' steps · ' + U.when(AF.stamp(run.startedAt)) };
    };
    AF.stamp = function (d) { try { return E.ymd(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); } catch (e) { return ''; } };
    AF.hasOutput = function (run) { run = run || AF.watch; return !!(run && run.done && AF.outData(run)); };
    AF.openOutput = function () {
        var d = AF.outData();
        if (!d || !AF.watch || !AF.watch.done) { U.toast(AF.watch && !AF.watch.done ? 'The run is still going — the output shows when it ends.' : 'Run the flow first — its output shows here, formatted.', 'warn'); return; }
        AF.outNew = false; AF.paintOutFlags();
        U.outputViewer({ title: d.title, sub: d.sub, value: d.value, steps: d.steps });
    };
    AF.renderOutput = function (body) {
        var run = AF.watch;
        if (!run) { body.innerHTML = '<div class="out-empty">Press <b>Run</b> — the result of the flow shows here, formatted: text and Markdown as a document, lists of rows as tables, the Python chart as a picture.</div>'; return; }
        if (!run.done) { body.innerHTML = '<div class="out-empty"><i class="fas fa-circle-notch fa-spin"></i> The run is still going — its output shows here when it ends.</div>'; return; }
        var d = AF.outData(run);
        if (!d) { body.innerHTML = '<div class="out-empty">This run has no output. Give the <b>End</b> node an output (e.g. <code>{reply}</code>), or let steps save their result in a variable.</div>'; return; }
        var mode = AF.outMode || 'fmt';
        body.innerHTML = '<div class="out-top"><b><i class="fas fa-flag-checkered"></i> Final output</b>' + (d.value === undefined ? '<span class="faint">— not set (no End output)</span>' : '') +
            '<span class="sp"></span><div class="seg sm"><button data-out="fmt" class="' + (mode === 'fmt' ? 'on' : '') + '">Formatted</button><button data-out="raw" class="' + (mode === 'raw' ? 'on' : '') + '">Raw</button></div>' +
            '<button class="btn sm" data-out="copy" title="Copy with formatting"><i class="fas fa-copy"></i> Copy</button><button class="btn sm pri" data-out="open"><i class="fas fa-up-right-and-down-left-from-center"></i> Open</button></div>' +
            (d.value === undefined ? '' : '<div class="out-doc">' + (mode === 'fmt' ? U.fmtValue(d.value) : '<pre class="fv-pre raw">' + esc(U.textValue(d.value)) + '</pre>') + '</div>') +
            (d.steps.length ? '<div class="out-steps-h">Each step\'s result <span class="faint">(' + d.steps.length + ')</span></div>' + d.steps.map(function (s, i) {
                return '<details class="out-step" data-i="' + i + '"' + (d.value === undefined && i === d.steps.length - 1 ? ' open' : '') + '><summary><span class="ic" style="background:' + (s.color || '#64748b') + '">' + U.icon(s.icon || 'cube') + '</span><b>' + esc(s.title) + '</b> <code>{' + esc(s.name) + '}</code><span class="pv">' + esc(E.preview(s.value, 120)) + '</span><a href="#" class="go" data-node="' + esc(s.node) + '" title="Show this node">node →</a></summary><div class="out-step-b"></div></details>';
            }).join('') : '');
        var fill = function (det) { var b = det.querySelector('.out-step-b'); if (b && !b.innerHTML) { var s = d.steps[+det.getAttribute('data-i')]; b.innerHTML = mode === 'fmt' ? U.fmtValue(s.value) : '<pre class="fv-pre raw">' + esc(U.textValue(s.value)) + '</pre>'; } };
        U.$$('.out-step', body).forEach(function (det) {
            if (det.open) fill(det);
            det.addEventListener('toggle', function () { if (det.open) fill(det); });
            var go = det.querySelector('.go'); go.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var id = go.getAttribute('data-node'); if (AF.node(id)) { cv.select([id]); cv.center(id); AF.tab = 'output'; AF.renderInspector(); } };
        });
    };
    AF.renderConsole = function () {
        U.$$('.con-head .t').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-c') === AF.con); });
        var body = U.$('#con-body'); if (!body) return;
        body.classList.toggle('paper', AF.con === 'output');
        AF.paintOutFlags(); AF.paintConSum();
        var run = AF.watch;
        if (AF.con === 'output') { AF.renderOutput(body); return; }
        if (AF.con === 'issues') {
            body.innerHTML = AF.issues.length ? AF.issues.map(function (i) { return '<div class="issue" data-node="' + esc(i.node || '') + '"><i class="fas fa-' + (i.level === 'error' ? 'circle-exclamation error' : i.level === 'warn' ? 'triangle-exclamation warn' : 'circle-info info') + '"></i><span>' + esc(i.msg) + '</span>' + (i.fix === 'mra' ? '<button class="fixbtn" data-fix="mra" data-fnode="' + esc(i.node) + '"><i class="fas fa-file-invoice"></i> Replace with the MRA interface node</button>' : '') + '</div>'; }).join('') : '<div class="issue"><i class="fas fa-circle-check" style="color:#4ade80"></i><span>No problems found.</span></div>';
            return;
        }
        if (AF.con === 'vars') {
            var ctx = run && run.ctx ? run.ctx : AF.lastCtx;
            body.innerHTML = ctx ? '<div class="json">' + U.json(Object.keys(ctx).filter(function (k) { return k !== '$input'; }).reduce(function (o, k) { o[k] = ctx[k]; return o; }, {})) + '</div>' : '<span style="color:#64748b">The variables of the last run show here once a run has finished.</span>';
            return;
        }
        if (!run) { body.innerHTML = '<span style="color:#64748b">Press Run — every step, tool call and decision shows here live.</span>'; return; }
        var atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 30;
        body.innerHTML = run.logs.map(function (l) { return '<div class="ln ' + l.kind + '"' + (l.node ? ' data-node="' + esc(l.node) + '"' : '') + '><span class="tm">' + esc(l.t) + '</span>' + esc(l.text) + '</div>'; }).join('') +
            (run.done && AF.hasOutput(run) ? '<div class="ln done" style="margin-top:4px"><a href="#" data-out="tab" class="out-link"><i class="fas fa-file-lines"></i> See the output formatted</a></div>' : '');
        if (atBottom) body.scrollTop = body.scrollHeight;
    };

    document.addEventListener('DOMContentLoaded', function () { AF.init(); });
})();
