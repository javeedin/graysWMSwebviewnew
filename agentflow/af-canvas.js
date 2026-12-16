// ============================================================================
// Agent Flow — the canvas (window.AFCanvas): nodes, labelled output ports, curved connections, pan / zoom, minimap,
// rubber-band selection, drag-to-connect, drop-to-add, and the live run overlay (status per node, the roads taken).
// Ports: input on the left; outputs on the right — one dot for "next", one labelled row per road for If (Yes / No),
// Switch / AI Router (cases), For each (each / done), Approval (approved / rejected), Check (pass / fail), error.
// ============================================================================
(function () {
    'use strict';
    var C = window.AFC, E = window.AFE, U = window.AFU;
    var NODE_W = 236;
    var TONE_COLOR = { yes: '#16a34a', no: '#dc2626', loop: '#c2410c', err: '#f97316', def: '#9aa3b5', hot: '#7c3aed' };

    function AFCanvas(el, opts) {
        this.el = el; this.opts = opts || {}; this.flow = { nodes: [], edges: [] };
        this.zoom = 1; this.px = 40; this.py = 40; this.sel = []; this.selEdge = null; this.run = null; this.issues = {};
        this.build();
    }
    var P = AFCanvas.prototype;

    P.build = function () {
        var me = this, ro = this.opts.readOnly;
        this.el.innerHTML = '<div class="world"><svg class="edges"><defs>' + Object.keys(TONE_COLOR).map(function (k) { return '<marker id="ah-' + k + '-' + me.uid() + '" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L10,5 L0,10 z" fill="' + TONE_COLOR[k] + '"/></marker>'; }).join('') + '</defs><g class="eg"></g><path class="temp" style="display:none"/></svg><div class="nodes"></div><div class="labels"></div></div>' +
            (ro ? '' : '<div class="cv-tools"><button class="iconbtn" data-z="out" title="Zoom out (Ctrl + wheel)"><i class="fas fa-minus"></i></button><span class="zl">100%</span><button class="iconbtn" data-z="in" title="Zoom in"><i class="fas fa-plus"></i></button><span class="sep"></span><button class="iconbtn" data-z="fit" title="Fit the flow (F)"><i class="fas fa-expand"></i></button><button class="iconbtn" data-z="layout" title="Tidy up (auto-arrange)"><i class="fas fa-wand-magic"></i></button></div><div class="minimap" title="Click to move there"></div>');
        this.world = this.el.querySelector('.world'); this.svg = this.el.querySelector('svg.edges'); this.eg = this.svg.querySelector('.eg'); this.temp = this.svg.querySelector('.temp');
        this.nodesEl = this.el.querySelector('.nodes'); this.labelsEl = this.el.querySelector('.labels'); this.mini = this.el.querySelector('.minimap');
        U.$$('[data-z]', this.el).forEach(function (b) { b.onclick = function () { var z = b.getAttribute('data-z'); if (z === 'fit') me.fit(); else if (z === 'layout') { if (me.opts.onLayout) me.opts.onLayout(); } else me.zoomAt(me.zoom * (z === 'in' ? 1.2 : 1 / 1.2)); }; });
        if (this.mini) this.mini.addEventListener('mousedown', function (e) { me.miniJump(e); });
        this.el.addEventListener('wheel', function (e) {
            e.preventDefault();
            if (e.ctrlKey || e.metaKey) { var r = me.el.getBoundingClientRect(); me.zoomAt(me.zoom * Math.pow(1.0015, -e.deltaY), e.clientX - r.left, e.clientY - r.top); }
            else { me.px -= e.deltaX; me.py -= e.deltaY; me.applyView(); }
        }, { passive: false });
        this.el.addEventListener('mousedown', function (e) { me.onDown(e); });
        this.el.addEventListener('dblclick', function (e) { var n = e.target.closest('.node'); if (n && me.opts.onOpenNode) me.opts.onOpenNode(n.getAttribute('data-id')); });
        if (!ro) {
            this.el.addEventListener('dragover', function (e) { if (Array.prototype.indexOf.call(e.dataTransfer.types, 'text/af-type') >= 0) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
            this.el.addEventListener('drop', function (e) { var t = e.dataTransfer.getData('text/af-type'); if (!t) return; e.preventDefault(); var w = me.toWorld(e.clientX, e.clientY); if (me.opts.onDropType) me.opts.onDropType(t, { x: me.snap(w.x - 20), y: me.snap(w.y - 20) }); });
        }
        window.addEventListener('resize', function () { me.drawMini(); });
    };
    P.uid = function () { if (!this._uid) this._uid = Math.random().toString(36).slice(2, 7); return this._uid; };
    P.snap = function (v) { return Math.round(v / 11) * 11; };
    P.toWorld = function (cx, cy) { var r = this.el.getBoundingClientRect(); return { x: (cx - r.left - this.px) / this.zoom, y: (cy - r.top - this.py) / this.zoom }; };
    P.applyView = function () {
        this.world.style.transform = 'translate(' + this.px + 'px,' + this.py + 'px) scale(' + this.zoom + ')';
        this.el.style.backgroundSize = (22 * this.zoom) + 'px ' + (22 * this.zoom) + 'px';
        this.el.style.backgroundPosition = this.px + 'px ' + this.py + 'px';
        var zl = this.el.querySelector('.zl'); if (zl) zl.textContent = Math.round(this.zoom * 100) + '%';
        this.drawMini();
    };
    P.zoomAt = function (z, cx, cy) {
        z = Math.max(0.25, Math.min(2, z));
        if (cx == null) { cx = this.el.clientWidth / 2; cy = this.el.clientHeight / 2; }
        var wx = (cx - this.px) / this.zoom, wy = (cy - this.py) / this.zoom;
        this.zoom = z; this.px = cx - wx * z; this.py = cy - wy * z; this.applyView();
    };
    P.bbox = function () {
        var ns = this.flow.nodes || []; if (!ns.length) return null;
        var me = this, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        ns.forEach(function (n) { var h = me.nodeH(n.id); x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + NODE_W); y1 = Math.max(y1, n.y + h); });
        return { x0: x0, y0: y0, x1: x1, y1: y1 };
    };
    P.nodeH = function (id) { var el = this.nodeEl(id); return el ? el.offsetHeight : 80; };
    /** Fits the flow; with minZ the nodes never get smaller than that — a wide flow then starts at its left (Start) and pans. */
    P.fit = function (maxZ, minZ) {
        var b = this.bbox(), W = this.el.clientWidth, H = this.el.clientHeight; if (!b || !W) return;
        var pad = 50, z = Math.min(maxZ || 1.1, (W - pad * 2) / Math.max(1, b.x1 - b.x0), (H - pad * 2) / Math.max(1, b.y1 - b.y0));
        this.zoom = Math.max(minZ || 0.25, Math.min(2, z));
        var w = (b.x1 - b.x0) * this.zoom, h = (b.y1 - b.y0) * this.zoom;
        this.px = w <= W - pad ? (W - w) / 2 - b.x0 * this.zoom : pad - b.x0 * this.zoom;
        this.py = h <= H - pad ? (H - h) / 2 - b.y0 * this.zoom : pad - b.y0 * this.zoom;
        this.applyView();
    };
    P.center = function (id) { var n = this.node(id); if (!n) return; this.px = this.el.clientWidth / 2 - (n.x + NODE_W / 2) * this.zoom; this.py = this.el.clientHeight / 2 - (n.y + 40) * this.zoom; this.applyView(); };
    P.viewCenter = function () { return this.toWorld(this.el.getBoundingClientRect().left + this.el.clientWidth / 2, this.el.getBoundingClientRect().top + this.el.clientHeight / 2); };
    P.node = function (id) { return (this.flow.nodes || []).filter(function (n) { return n.id === id; })[0]; };
    P.nodeEl = function (id) { return this.nodesEl.querySelector('.node[data-id="' + id + '"]'); };

    // ── rendering ───────────────────────────────────────────────────────────
    P.setFlow = function (flow) { this.flow = flow; this.sel = []; this.selEdge = null; this.render(); };
    P.render = function () {
        var me = this;
        this.nodesEl.innerHTML = (this.flow.nodes || []).map(function (n) { return me.nodeHtml(n); }).join('');
        this.applyView(); this.drawEdges(); this.paintRun();
    };
    P.nodeHtml = function (n) {
        var t = C.TYPES[n.type] || { label: n.type, icon: 'circle', color: '#94a3b8' }, c = n.config || {}, ro = this.opts.readOnly;
        var sel = this.sel.indexOf(n.id) >= 0, st = n.settings || {}, iss = this.issues[n.id];
        if (n.type === 'note') return '<div class="node note ' + (c.tone || 'yellow') + (sel ? ' sel' : '') + '" data-id="' + n.id + '" style="left:' + n.x + 'px;top:' + n.y + 'px"><div class="nh"><div class="ic">' + U.icon('note-sticky') + '</div><div class="tt"><div class="t1">' + U.esc(n.title || 'Note') + '</div></div></div><div class="nb">' + U.esc(c.text || '') + '</div>' + (ro ? '' : this.toolsHtml(n)) + '</div>';
        var ports = C.ports(n), single = ports.length === 1 && ports[0].id === 'out', linked = {};
        (this.flow.edges || []).forEach(function (e) { if (e.from === n.id) linked[e.branch || 'out'] = true; });
        var summary = ''; try { summary = t.summary ? t.summary(c, E) : ''; } catch (e) { summary = ''; }
        return '<div class="node ' + n.type + (sel ? ' sel' : '') + (st.disabled ? ' disabled' : '') + '" data-id="' + n.id + '" style="left:' + n.x + 'px;top:' + n.y + 'px">' +
            (iss ? '<span class="badge-err" title="' + U.esc(iss.msg) + '" style="' + (iss.level === 'error' ? '' : 'background:#d97706') + '">' + (iss.level === 'error' ? '!' : '?') + '</span>' : '') +
            '<span class="nst"></span>' + (ro ? '' : this.toolsHtml(n)) +
            '<div class="nh">' + (t.noInput ? '' : '<span class="port in" data-in="1"></span>') + '<div class="ic" style="background:' + t.color + '">' + U.icon(t.icon) + '</div><div class="tt"><div class="t1">' + U.esc(n.title || t.label) + '</div><div class="t2">' + U.esc(t.label) + (st.retries ? ' · ↻' + st.retries : '') + (st.timeout ? ' · ⏱' + st.timeout + 's' : '') + '</div></div>' +
            (single ? '<span class="port out' + (linked.out ? ' linked' : '') + '" data-port="out" title="next — drag to connect, click to add the next step"></span>' : '') + '</div>' +
            '<div class="nb">' + U.esc(summary) + '</div>' +
            (!single && ports.length ? '<div class="ports">' + ports.map(function (p) { return '<div class="prow ' + (p.tone || '') + '" data-port="' + U.esc(p.id) + '">' + U.esc(p.label) + '<span class="port out' + (linked[p.id] ? ' linked' : '') + '" data-port="' + U.esc(p.id) + '" title="' + U.esc(p.label) + ' — drag to connect, click to add a step"></span></div>'; }).join('') + '</div>' : '') +
            '</div>';
    };
    P.toolsHtml = function (n) {
        var t = C.TYPES[n.type] || {};
        return '<div class="ntools">' + (t.noRun ? '' : '<button data-act="test" title="Test this node with the last run\'s variables"><i class="fas fa-play"></i></button><button data-act="toggle" title="Skip / use this node"><i class="fas fa-power-off"></i></button>') +
            '<button data-act="dup" title="Duplicate (Ctrl+D)"><i class="fas fa-clone"></i></button><button data-act="del" title="Delete (Del)"><i class="fas fa-trash"></i></button></div>';
    };
    P.renderNode = function (id) {
        var n = this.node(id), el = this.nodeEl(id); if (!n || !el) return this.render();
        var tmp = document.createElement('div'); tmp.innerHTML = this.nodeHtml(n); el.replaceWith(tmp.firstChild);
        this.drawEdges(); this.paintRun();
    };

    // port centres in world coordinates (offsets are layout values, untouched by the zoom transform)
    function offsetIn(el, stop) { var x = 0, y = 0; while (el && el !== stop) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; } return { x: x, y: y }; }
    P.portPos = function (id, port) {
        var n = this.node(id), el = this.nodeEl(id); if (!n || !el) return null;
        var p = el.querySelector('.port.out[data-port="' + (window.CSS && CSS.escape ? CSS.escape(port) : port) + '"]'); if (!p) return null;
        var o = offsetIn(p, el); return { x: n.x + o.x + p.offsetWidth / 2, y: n.y + o.y + p.offsetHeight / 2 };
    };
    P.inPos = function (id) {
        var n = this.node(id), el = this.nodeEl(id); if (!n || !el) return null;
        var p = el.querySelector('.port.in'); if (!p) return { x: n.x, y: n.y + 22 };
        var o = offsetIn(p, el); return { x: n.x + o.x + p.offsetWidth / 2, y: n.y + o.y + p.offsetHeight / 2 };
    };
    function curve(a, b) {
        var dx = Math.max(46, Math.abs(b.x - a.x) * 0.5); if (b.x < a.x + 30) dx = Math.max(110, Math.abs(b.x - a.x) * 0.45 + 60);
        var c1 = { x: a.x + dx, y: a.y }, c2 = { x: b.x - dx, y: b.y };
        var t = 0.5, mt = 1 - t, mid = { x: mt * mt * mt * a.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * b.x, y: mt * mt * mt * a.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * b.y };
        return { d: 'M' + a.x + ' ' + a.y + ' C' + c1.x + ' ' + c1.y + ' ' + c2.x + ' ' + c2.y + ' ' + b.x + ' ' + b.y, mid: mid };
    }
    AFCanvas.curve = curve;
    P.portInfo = function (fromId, port) { var n = this.node(fromId); if (!n) return null; return C.ports(n).filter(function (p) { return p.id === port; })[0] || null; };
    P.drawEdges = function () {
        var me = this, uid = this.uid(), paths = [], labels = [], run = this.run;
        (this.flow.edges || []).forEach(function (e) {
            var a = me.portPos(e.from, e.branch || 'out'), b = me.inPos(e.to); if (!a || !b) return;
            var pi = me.portInfo(e.from, e.branch || 'out'), tone = pi && pi.tone ? pi.tone : 'def', multi = C.ports(me.node(e.from)).length > 1;
            var bb = { x: b.x - 9, y: b.y }, cv = curve(a, bb), sel = me.selEdge === e.id;
            var trav = run && run.hotEdges && run.hotEdges[e.id], hot = trav && run.live && Date.now() - run.hotEdges[e.id] < 1400;
            var cls = 'e ' + (tone === 'def' ? '' : tone) + (sel ? ' sel' : '') + (trav ? ' trav' : '') + (hot ? ' hot' : '');
            var mk = 'ah-' + (hot ? 'hot' : tone) + '-' + uid;
            paths.push('<path class="' + cls + '" d="' + cv.d + '" marker-end="url(#' + mk + ')"/>' + (me.opts.readOnly ? '' : '<path class="hit" data-e="' + e.id + '" d="' + cv.d + '"/>'));
            labels.push('<div class="elab ' + (tone === 'def' ? '' : tone) + (multi ? '' : ' nolabel') + (sel ? ' show' : '') + '" data-e="' + e.id + '" style="left:' + cv.mid.x + 'px;top:' + cv.mid.y + 'px"><span class="lb">' + U.esc(pi ? pi.label : e.branch) + '</span>' +
                (me.opts.readOnly ? '' : '<button class="eb" data-eact="ins" title="Insert a node here"><i class="fas fa-plus"></i></button><button class="eb del" data-eact="del" title="Delete this connection"><i class="fas fa-xmark"></i></button>') + '</div>');
        });
        this.eg.innerHTML = paths.join('');
        this.labelsEl.innerHTML = labels.join('');
        this.world.classList.toggle('runview', !!(run && run.hotEdges && Object.keys(run.hotEdges).length));
        U.$$('path.hit', this.eg).forEach(function (p) {
            var id = p.getAttribute('data-e'), lab = me.labelsEl.querySelector('.elab[data-e="' + id + '"]');
            p.addEventListener('mouseenter', function () { if (lab) lab.classList.add('show'); });
            p.addEventListener('mouseleave', function () { if (lab && me.selEdge !== id) setTimeout(function () { if (!lab.matches(':hover') && me.selEdge !== id) lab.classList.remove('show'); }, 250); });
        });
        U.$$('.elab', this.labelsEl).forEach(function (l) { l.addEventListener('mouseleave', function () { if (me.selEdge !== l.getAttribute('data-e')) l.classList.remove('show'); }); });
        this.drawMini();
    };
    P.drawMini = function () {
        if (!this.mini) return;
        var b = this.bbox(); if (!b) { this.mini.innerHTML = ''; return; }
        var W = this.el.clientWidth, H = this.el.clientHeight, vx = -this.px / this.zoom, vy = -this.py / this.zoom, vw = W / this.zoom, vh = H / this.zoom;
        var x0 = Math.min(b.x0, vx) - 40, y0 = Math.min(b.y0, vy) - 40, x1 = Math.max(b.x1, vx + vw) + 40, y1 = Math.max(b.y1, vy + vh) + 40;
        this.miniBox = { x0: x0, y0: y0, w: x1 - x0, h: y1 - y0 };
        var me = this;
        this.mini.innerHTML = '<svg viewBox="' + [x0, y0, x1 - x0, y1 - y0].join(' ') + '" preserveAspectRatio="xMidYMid meet">' +
            (this.flow.nodes || []).map(function (n) { var t = C.TYPES[n.type] || {}, st = me.run && me.run.nodeState && me.run.nodeState[n.id]; return '<rect x="' + n.x + '" y="' + n.y + '" width="' + NODE_W + '" height="' + me.nodeH(n.id) + '" rx="16" fill="' + (st ? (st.status === 'failed' ? '#fecaca' : st.status === 'ok' ? '#bbf7d0' : '#fde68a') : '#fff') + '" stroke="' + (t.color || '#94a3b8') + '" stroke-width="10"/>'; }).join('') +
            '<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="' + vh + '" fill="rgba(124,58,237,.07)" stroke="#7c3aed" stroke-width="' + (8 / Math.max(0.3, this.zoom)) + '" rx="10"/></svg>';
    };
    P.miniJump = function (e) {
        var r = this.mini.getBoundingClientRect(), mb = this.miniBox; if (!mb) return;
        var s = Math.min(r.width / mb.w, r.height / mb.h), ox = (r.width - mb.w * s) / 2, oy = (r.height - mb.h * s) / 2;
        var wx = mb.x0 + (e.clientX - r.left - ox) / s, wy = mb.y0 + (e.clientY - r.top - oy) / s;
        this.px = this.el.clientWidth / 2 - wx * this.zoom; this.py = this.el.clientHeight / 2 - wy * this.zoom; this.applyView();
    };

    // ── selection ───────────────────────────────────────────────────────────
    P.select = function (ids, edge) {
        this.sel = (ids || []).slice(); this.selEdge = edge || null;
        var me = this;
        U.$$('.node', this.nodesEl).forEach(function (el) { el.classList.toggle('sel', me.sel.indexOf(el.getAttribute('data-id')) >= 0); });
        this.drawEdges();
        if (this.opts.onSelect) this.opts.onSelect(this.sel.slice(), this.selEdge);
    };

    // ── run overlay ─────────────────────────────────────────────────────────
    P.setRun = function (run) { this.run = run; this.paintRun(); this.drawEdges(); };
    P.paintRun = function () {
        var run = this.run, me = this;
        U.$$('.node', this.nodesEl).forEach(function (el) {
            var id = el.getAttribute('data-id'), st = run && run.nodeState ? run.nodeState[id] : null;
            el.classList.remove('st-running', 'st-ok', 'st-failed', 'st-error', 'st-waiting', 'st-skipped');
            var b = el.querySelector('.nst'); if (!b) return;
            if (!st || !st.status) { b.innerHTML = ''; return; }
            el.classList.add('st-' + st.status);
            var ms = st.ms != null ? (st.ms < 1000 ? st.ms + ' ms' : (st.ms / 1000).toFixed(1) + ' s') : '';
            b.innerHTML = { running: '<i class="fas fa-circle-notch fa-spin"></i> running' + (st.loop ? ' ' + st.loop : ''), ok: '<i class="fas fa-check"></i> ' + ms + (st.count > 1 ? ' ×' + st.count : ''), failed: '<i class="fas fa-xmark"></i> failed', error: '<i class="fas fa-triangle-exclamation"></i> error → ' + U.esc(st.branch || ''), waiting: '<i class="fas fa-hand"></i> waiting for a person', skipped: '<i class="fas fa-forward"></i> skipped' }[st.status] || '';
            b.title = st.err || st.out || '';
        });
        void me;
    };
    P.setIssues = function (map) { this.issues = map || {}; };

    // ── mouse ───────────────────────────────────────────────────────────────
    P.onDown = function (e) {
        var me = this, ro = this.opts.readOnly;
        if (e.button === 1 || (e.button === 0 && (e.target === this.el || e.target === this.world || e.target.closest('svg.edges') && !e.target.classList.contains('hit')))) {
            if (e.button === 0 && e.shiftKey && !ro) return this.rubber(e);
            return this.pan(e);
        }
        if (e.button !== 0) return;
        if (e.target.closest('.cv-tools') || e.target.closest('.minimap')) return;
        var eact = e.target.closest('[data-eact]');
        if (eact) {
            e.preventDefault(); e.stopPropagation();
            var eid = eact.closest('.elab').getAttribute('data-e');
            if (eact.getAttribute('data-eact') === 'del') { if (this.opts.onDeleteEdge) this.opts.onDeleteEdge(eid); }
            else if (this.opts.onInsert) this.opts.onInsert(eid, { x: e.clientX, y: e.clientY });
            return;
        }
        var hit = e.target.closest('path.hit') || e.target.closest('.elab');
        if (hit) { e.preventDefault(); this.select([], hit.getAttribute('data-e')); return; }
        var tool = e.target.closest('.ntools button');
        if (tool) { e.preventDefault(); e.stopPropagation(); var nid = tool.closest('.node').getAttribute('data-id'); if (this.opts.onNodeTool) this.opts.onNodeTool(tool.getAttribute('data-act'), nid); return; }
        var port = e.target.closest('.port.out');
        if (port && !ro) { e.preventDefault(); e.stopPropagation(); return this.connect(e, port.closest('.node').getAttribute('data-id'), port.getAttribute('data-port')); }
        var nodeEl = e.target.closest('.node');
        if (nodeEl) {
            var id = nodeEl.getAttribute('data-id');
            if (e.shiftKey || e.ctrlKey || e.metaKey) { var s = this.sel.slice(), i = s.indexOf(id); if (i >= 0) s.splice(i, 1); else s.push(id); this.select(s); return; }
            if (this.sel.indexOf(id) < 0 || this.selEdge) this.select([id]);
            else if (this.opts.onSelect) this.opts.onSelect(this.sel.slice(), null);
            if (!ro) this.drag(e, id);
        }
    };
    P.pan = function (e) {
        var me = this, x0 = e.clientX, y0 = e.clientY, p0 = { x: this.px, y: this.py }, moved = false;
        this.el.classList.add('panning'); e.preventDefault();
        var mv = function (ev) { var dx = ev.clientX - x0, dy = ev.clientY - y0; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; me.px = p0.x + dx; me.py = p0.y + dy; me.applyView(); };
        var up = function () { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); me.el.classList.remove('panning'); if (!moved) me.select([]); };
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    };
    P.rubber = function (e) {
        var me = this, r = this.el.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top, box = document.createElement('div');
        box.className = 'rubber'; this.el.appendChild(box); e.preventDefault();
        var mv = function (ev) { var x = ev.clientX - r.left, y = ev.clientY - r.top; box.style.left = Math.min(x, x0) + 'px'; box.style.top = Math.min(y, y0) + 'px'; box.style.width = Math.abs(x - x0) + 'px'; box.style.height = Math.abs(y - y0) + 'px'; };
        var up = function (ev) {
            document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); box.remove();
            var a = me.toWorld(Math.min(ev.clientX, x0 + r.left), Math.min(ev.clientY, y0 + r.top)), b = me.toWorld(Math.max(ev.clientX, x0 + r.left), Math.max(ev.clientY, y0 + r.top));
            me.select((me.flow.nodes || []).filter(function (n) { return n.x < b.x && n.x + NODE_W > a.x && n.y < b.y && n.y + me.nodeH(n.id) > a.y; }).map(function (n) { return n.id; }));
        };
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    };
    P.drag = function (e, id) {
        var me = this, start = this.toWorld(e.clientX, e.clientY), ids = this.sel.indexOf(id) >= 0 ? this.sel.slice() : [id], moved = false;
        var orig = ids.map(function (i) { var n = me.node(i); return { n: n, x: n.x, y: n.y, el: me.nodeEl(i) }; });
        var mv = function (ev) {
            var w = me.toWorld(ev.clientX, ev.clientY), dx = w.x - start.x, dy = w.y - start.y;
            if (!moved && Math.abs(dx) + Math.abs(dy) < 3 / me.zoom) return;
            if (!moved && me.opts.onBeforeChange) me.opts.onBeforeChange();
            moved = true;
            orig.forEach(function (o) { o.n.x = me.snap(o.x + dx); o.n.y = me.snap(o.y + dy); if (o.el) { o.el.style.left = o.n.x + 'px'; o.el.style.top = o.n.y + 'px'; } });
            me.drawEdges();
        };
        var up = function () { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); if (moved && me.opts.onChange) me.opts.onChange('move'); };
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    };
    P.connect = function (e, from, port) {
        var me = this, a = this.portPos(from, port), moved = false;
        this.el.classList.add('connecting'); this.temp.style.display = '';
        var pi = this.portInfo(from, port); this.temp.style.stroke = TONE_COLOR[pi && pi.tone ? pi.tone : 'hot'];
        var mv = function (ev) { var w = me.toWorld(ev.clientX, ev.clientY); if (Math.abs(w.x - a.x) + Math.abs(w.y - a.y) > 6) moved = true; me.temp.setAttribute('d', curve(a, w).d); };
        var up = function (ev) {
            document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
            me.el.classList.remove('connecting'); me.temp.style.display = 'none';
            var target = document.elementFromPoint(ev.clientX, ev.clientY), nodeEl = target && target.closest ? target.closest('.node') : null;
            var w = me.toWorld(ev.clientX, ev.clientY);
            if (!moved) { var n = me.node(from); if (me.opts.onQuickAdd) me.opts.onQuickAdd({ from: from, port: port }, { x: me.snap(n.x + 300), y: me.snap(a.y - 24) }, { x: ev.clientX + 12, y: ev.clientY - 10 }); return; }
            if (nodeEl && nodeEl.getAttribute('data-id') !== from) { if (me.opts.onConnect) me.opts.onConnect(from, port, nodeEl.getAttribute('data-id')); return; }
            if (!nodeEl && me.el.contains(target) && me.opts.onQuickAdd) me.opts.onQuickAdd({ from: from, port: port }, { x: me.snap(w.x), y: me.snap(w.y - 24) }, { x: ev.clientX, y: ev.clientY });
        };
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    };

    window.AFCanvas = AFCanvas;
})();
