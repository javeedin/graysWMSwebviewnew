// Agent Flow — small UI helpers shared by the views (window.AFU): dialogs, toasts, JSON tree, tables, times
(function () {
    'use strict';
    var U = {};
    U.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    U.$ = function (sel, root) { return (root || document).querySelector(sel); };
    U.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
    U.icon = function (ic) { ic = String(ic || 'circle'); return ic.indexOf('brands ') === 0 ? '<i class="fa-brands ' + ic.slice(7) + '"></i>' : '<i class="fas fa-' + ic + '"></i>'; };

    U.toast = function (msg, kind, ms) {
        var box = document.getElementById('toasts'); if (!box) return;
        while (box.children.length >= 4) box.removeChild(box.firstChild);
        var t = document.createElement('div'); t.className = 'toast ' + (kind || '');
        t.innerHTML = '<i class="fas fa-' + ({ ok: 'circle-check', err: 'circle-exclamation', warn: 'triangle-exclamation' }[kind] || 'circle-info') + '" style="margin-top:2px"></i><div>' + U.esc(msg) + '</div>';
        box.appendChild(t); setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(function () { t.remove(); }, 320); }, ms || (kind === 'err' ? 7000 : 3600));
    };

    /** opts: { title, icon, body (html), cls ('wide' | 'mid'), buttons: [{ label, cls, act(close, el) → false keeps it open }], onClose, onOpen(el) } */
    U.modal = function (opts) {
        var bg = document.createElement('div'); bg.className = 'modal-bg';
        bg.innerHTML = '<div class="modal ' + (opts.cls || '') + '"><div class="modal-h"><h2>' + (opts.icon ? U.icon(opts.icon) : '') + U.esc(opts.title || '') + '</h2><button class="iconbtn" data-x title="Close (Esc)"><i class="fas fa-xmark"></i></button></div>' +
            '<div class="modal-b">' + (opts.body || '') + '</div>' + (opts.buttons && opts.buttons.length ? '<div class="modal-f">' + (opts.foot || '') + '<span class="sp"></span>' + opts.buttons.map(function (b, i) { return '<button class="btn ' + (b.cls || '') + '" data-b="' + i + '">' + (b.icon ? U.icon(b.icon) + ' ' : '') + U.esc(b.label) + '</button>'; }).join('') + '</div>' : '') + '</div>';
        var closed = false;
        var close = function (v) { if (closed) return; closed = true; bg.remove(); document.removeEventListener('keydown', onKey, true); if (opts.onClose) opts.onClose(v); };
        var onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        document.addEventListener('keydown', onKey, true);
        bg.addEventListener('mousedown', function (e) { if (e.target === bg && opts.backdrop !== false) close(); });
        bg.querySelector('[data-x]').onclick = function () { close(); };
        U.$$('[data-b]', bg).forEach(function (b) { b.onclick = function () { var bd = opts.buttons[+b.getAttribute('data-b')]; var r = bd.act ? bd.act(close, bg) : undefined; if (r !== false && !(r && r.then)) close(bd.value); if (r && r.then) r.then(function (x) { if (x !== false) close(bd.value); }); }; });
        document.body.appendChild(bg);
        if (opts.onOpen) opts.onOpen(bg);
        var f = bg.querySelector('input:not([type=checkbox]),textarea'); if (f && opts.focus !== false) setTimeout(function () { f.focus(); }, 30);
        return { el: bg, close: close };
    };
    U.confirm = function (msg, okLabel, cls) {
        return new Promise(function (res) {
            U.modal({ title: 'Please confirm', icon: 'circle-question', body: '<div style="white-space:pre-wrap;line-height:1.55">' + U.esc(msg) + '</div>', onClose: function (v) { res(v === true); },
                buttons: [{ label: 'Cancel', value: false }, { label: okLabel || 'OK', cls: cls || 'pri', value: true }] });
        });
    };
    U.ask = function (title, label, value, ph) {
        return new Promise(function (res) {
            var m = U.modal({ title: title, icon: 'pen', body: '<div class="fld"><label>' + U.esc(label) + '</label><input class="inp" id="u-ask" value="' + U.esc(value || '') + '" placeholder="' + U.esc(ph || '') + '"></div>', onClose: function (v) { res(v); },
                buttons: [{ label: 'Cancel', value: null }, { label: 'OK', cls: 'pri', act: function (close, el) { close(el.querySelector('#u-ask').value); return false; } }] });
            m.el.querySelector('#u-ask').addEventListener('keydown', function (e) { if (e.key === 'Enter') m.close(e.target.value); });
        });
    };

    /** A small popup menu next to an element: items = [{ label, icon, act, danger, sep }] */
    U.menu = function (anchor, items) {
        U.$$('.af-menu').forEach(function (m) { m.remove(); });
        var r = anchor.getBoundingClientRect(), m = document.createElement('div');
        m.className = 'qadd af-menu'; m.style.width = '230px'; m.style.left = Math.min(r.left, innerWidth - 240) + 'px'; m.style.top = (r.bottom + 4) + 'px';
        m.innerHTML = '<div class="ql" style="padding:6px">' + items.map(function (it, i) { return it.sep ? '<div style="height:1px;background:#eef0f6;margin:4px 2px"></div>' : '<div class="qi" data-i="' + i + '" style="' + (it.danger ? 'color:#b91c1c' : '') + '">' + (it.icon ? '<span style="width:18px;text-align:center">' + U.icon(it.icon) + '</span>' : '') + U.esc(it.label) + '</div>'; }).join('') + '</div>';
        document.body.appendChild(m);
        var off = function (e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
        setTimeout(function () { document.addEventListener('mousedown', off, true); }, 0);
        U.$$('[data-i]', m).forEach(function (el) { el.onclick = function () { m.remove(); document.removeEventListener('mousedown', off, true); var it = items[+el.getAttribute('data-i')]; if (it.act) it.act(); }; });
        return m;
    };

    U.json = function (v, depth) {
        depth = depth || 0;
        if (v === null || v === undefined) return '<span class="z">' + (v === null ? 'null' : 'undefined') + '</span>';
        if (typeof v === 'string') return '<span class="s">"' + U.esc(v.length > 2000 ? v.slice(0, 2000) + '…' : v) + '"</span>';
        if (typeof v === 'number') return '<span class="n">' + v + '</span>';
        if (typeof v === 'boolean') return '<span class="b">' + v + '</span>';
        var arr = Array.isArray(v), keys = arr ? v.map(function (_, i) { return i; }) : Object.keys(v);
        if (!keys.length) return arr ? '[]' : '{}';
        var head = arr ? 'Array(' + v.length + ')' : '{' + keys.slice(0, 4).join(', ') + (keys.length > 4 ? ', …' : '') + '}';
        var lim = keys.slice(0, 200);
        return '<details' + (depth < 1 ? ' open' : '') + '><summary class="z">' + U.esc(head) + '</summary>' + lim.map(function (k) { return '<div><span class="k">' + U.esc(k) + '</span>: ' + U.json(v[k], depth + 1) + '</div>'; }).join('') + (keys.length > lim.length ? '<div class="z">… ' + (keys.length - lim.length) + ' more</div>' : '') + '</details>';
    };
    /** rows (array of objects) → a compact table */
    U.table = function (rows, max) {
        rows = Array.isArray(rows) ? rows : [];
        if (!rows.length) return '<div class="muted" style="padding:8px">No rows.</div>';
        if (typeof rows[0] !== 'object' || rows[0] === null) return '<ul style="margin:6px 0;padding-left:18px">' + rows.slice(0, max || 100).map(function (x) { return '<li>' + U.esc(typeof x === 'object' ? JSON.stringify(x) : x) + '</li>'; }).join('') + '</ul>';
        var cols = []; rows.slice(0, 30).forEach(function (r) { Object.keys(r).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); }); });
        return '<table class="tbl"><thead><tr>' + cols.map(function (c) { return '<th>' + U.esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            rows.slice(0, max || 100).map(function (r) { return '<tr>' + cols.map(function (c) { var v = r[c]; return '<td>' + U.esc(v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' +
            (rows.length > (max || 100) ? '<div class="muted" style="padding:6px 10px;font-size:11px">… ' + (rows.length - (max || 100)) + ' more row(s)</div>' : '');
    };
    U.ago = function (stamp) {
        var d = stamp instanceof Date ? stamp : stamp ? new Date(String(stamp).replace(' ', 'T')) : null; if (!d || isNaN(d)) return '';
        var s = Math.round((Date.now() - d.getTime()) / 1000), fut = s < 0; s = Math.abs(s);
        var t = s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' d';
        return fut ? 'in ' + t : t + ' ago';
    };
    U.when = function (stamp) { if (!stamp) return ''; var s = String(stamp); var today = window.AFE.ymd(new Date()); return s.slice(0, 10) === today ? s.slice(11, 16) : s.slice(5, 16).replace('-', '/'); };
    U.statusPill = function (st) {
        var m = { OK: ['ok', 'circle-check', 'Succeeded'], FAILED: ['err', 'circle-xmark', 'Failed'], RUNNING: ['run', 'circle-notch fa-spin', 'Running'], WAITING: ['warn', 'hand', 'Waiting for a person'], CANCELLED: ['gray', 'ban', 'Stopped'], INTERRUPTED: ['warn', 'plug-circle-xmark', 'Interrupted'], SKIPPED: ['gray', 'forward', 'Skipped'] }[st] || ['gray', 'circle', st || '—'];
        return '<span class="pill ' + m[0] + '"><i class="fas fa-' + m[1] + '"></i> ' + m[2] + '</span>';
    };
    U.md = function (text) { return window.AFE.md2html(text); };
    U.debounce = function (fn, ms) { var t; return function () { var a = arguments, me = this; clearTimeout(t); t = setTimeout(function () { fn.apply(me, a); }, ms); }; };
    U.download = function (name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
    /** A small SVG drawing of a flow (template cards, flow previews). */
    U.miniFlow = function (def, w, h) {
        var A = window.AFE, C = window.AFC, f = A.normalize(JSON.parse(JSON.stringify(def)));
        if (!f.nodes.length) return '';
        if (f.nodes.some(function (n) { return !isFinite(n.x); })) A.layout(f);
        var xs = f.nodes.map(function (n) { return n.x; }), ys = f.nodes.map(function (n) { return n.y; });
        var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys), x1 = Math.max.apply(null, xs) + 236, y1 = Math.max.apply(null, ys) + 90;
        var pad = 30, vb = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad].join(' '), N = {};
        f.nodes.forEach(function (n) { N[n.id] = n; });
        var tone = function (e) { var p = (C.ports(N[e.from]) || []).filter(function (x) { return x.id === e.branch; })[0]; return p && p.tone === 'yes' ? '#16a34a' : p && p.tone === 'no' ? '#dc2626' : p && p.tone === 'err' ? '#f97316' : p && p.tone === 'loop' ? '#c2410c' : '#a3abbd'; };
        var edges = f.edges.map(function (e) { var a = N[e.from], b = N[e.to]; if (!a || !b) return ''; var ax = a.x + 236, ay = a.y + 24, bx = b.x, by = b.y + 24, dx = Math.max(50, Math.abs(bx - ax) / 2); return '<path d="M' + ax + ' ' + ay + ' C' + (ax + dx) + ' ' + ay + ' ' + (bx - dx) + ' ' + by + ' ' + bx + ' ' + by + '" fill="none" stroke="' + tone(e) + '" stroke-width="5"/>'; }).join('');
        var nodes = f.nodes.map(function (n) { var t = C.TYPES[n.type] || {}; return '<rect x="' + n.x + '" y="' + n.y + '" width="236" height="56" rx="14" fill="#fff" stroke="#e1e4ee" stroke-width="3"/><rect x="' + (n.x + 12) + '" y="' + (n.y + 12) + '" width="32" height="32" rx="9" fill="' + (t.color || '#94a3b8') + '"/><rect x="' + (n.x + 56) + '" y="' + (n.y + 18) + '" width="' + Math.min(160, 30 + (n.title || '').length * 7) + '" height="9" rx="4" fill="#cbd2e0"/><rect x="' + (n.x + 56) + '" y="' + (n.y + 33) + '" width="90" height="7" rx="3.5" fill="#e6e9f1"/>'; }).join('');
        return '<svg viewBox="' + vb + '" preserveAspectRatio="xMidYMid meet" width="' + (w || '100%') + '" height="' + (h || '100%') + '">' + edges + nodes + '</svg>';
    };
    window.AFU = U;
})();
