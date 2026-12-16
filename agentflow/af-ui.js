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
    U.md = function (text) { return U.clean(window.AFE.md2html(text)); };
    U.debounce = function (fn, ms) { var t; return function () { var a = arguments, me = this; clearTimeout(t); t = setTimeout(function () { fn.apply(me, a); }, ms); }; };
    /** Saves a text file: inside the app through the host's Save dialog (saveFileAs — a blob download would open as a bare tab), else the browser's download. */
    U.download = function (name, text, type) {
        var blobDl = function () { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
        if (!(window.chrome && window.chrome.webview && window.AFH)) { blobDl(); return Promise.resolve({ ok: true }); }
        var bytes = new TextEncoder().encode(String(text == null ? '' : text)), bin = '';
        for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return window.AFH.host('saveFileAs', { fileName: name, base64: btoa(bin), title: 'Save ' + name }, 600000).then(function (r) {
            if (r && r.ok) U.toast('Saved · ' + String(r.path || name).split(/[\\/]/).pop(), 'ok', 2500);
            else if (r && r.error) U.toast(r.error, 'err');
            return r || {};
        }).catch(function (e) { U.toast(e.message, 'err'); return { ok: false, error: e.message }; });
    };

    // ── safe HTML + formatted values (run output) ───────────────────────────
    var KEEP_TAGS = 'p br b strong i em u s del code pre h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tfoot tr th td caption blockquote hr a span div img small sup sub details summary mark'.split(' ');
    var DROP_TAGS = { script: 1, style: 1, iframe: 1, object: 1, embed: 1, form: 1, input: 1, button: 1, textarea: 1, select: 1, link: 1, meta: 1, base: 1, svg: 1, math: 1, template: 1, frame: 1, frameset: 1, audio: 1, video: 1 };
    var KEEP_ATTR = { href: 1, src: 1, alt: 1, title: 1, colspan: 1, rowspan: 1, style: 1, align: 1, open: 1, width: 1, height: 1 };
    /** Allow-list sanitizer: no scripts, event handlers, frames or forms; links open the browser, never this page. */
    U.clean = function (html) {
        var doc; try { doc = new DOMParser().parseFromString('<div>' + String(html == null ? '' : html) + '</div>', 'text/html'); } catch (e) { return U.esc(html); }
        var walk = function (node) {
            Array.prototype.slice.call(node.childNodes).forEach(function (n) {
                if (n.nodeType === 3) return;
                if (n.nodeType !== 1) { n.remove(); return; }
                var tag = n.tagName.toLowerCase();
                if (DROP_TAGS[tag]) { n.remove(); return; }
                walk(n);
                if (KEEP_TAGS.indexOf(tag) < 0) { while (n.firstChild) n.parentNode.insertBefore(n.firstChild, n); n.remove(); return; }
                Array.prototype.slice.call(n.attributes).forEach(function (a) {
                    var an = a.name.toLowerCase(), v = a.value;
                    if (!KEEP_ATTR[an]) n.removeAttribute(a.name);
                    else if (an === 'style' && /url\s*\(|expression|javascript:|@import|position\s*:\s*fixed/i.test(v)) n.removeAttribute(a.name);
                });
                if (tag === 'a') { var h = n.getAttribute('href') || ''; if (/^(https?:|mailto:)/i.test(h)) { n.setAttribute('data-href', h); n.setAttribute('href', '#'); n.setAttribute('title', n.getAttribute('title') || 'Opens in your browser: ' + h); } else n.removeAttribute('href'); }
                if (tag === 'img') { var s = n.getAttribute('src') || ''; if (/^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)/i.test(s)) { n.setAttribute('referrerpolicy', 'no-referrer'); n.style.maxWidth = '100%'; } else n.remove(); }
            });
        };
        var root = doc.body.firstChild; walk(root);
        return root.innerHTML;
    };
    /** Links made by U.clean open in the user's browser (host openExternalUrl), never inside this page. */
    U.wireLinks = function (el) {
        if (!el || el._afLinks) return; el._afLinks = true;
        el.addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('a[data-href]'); if (!a) return;
            e.preventDefault(); var url = a.getAttribute('data-href');
            if (window.chrome && window.chrome.webview) window.chrome.webview.postMessage({ action: 'openExternalUrl', url: url }); else window.open(url, '_blank', 'noopener');
        });
    };
    function isRowList(v) { if (!Array.isArray(v) || !v.length) return false; var f = v.filter(function (x) { return x != null && !(x && x.__cut); })[0]; return f != null && typeof f === 'object' && !Array.isArray(f); }
    function isPyResult(v) { return v && typeof v === 'object' && !Array.isArray(v) && 'stdout' in v && ('result' in v || 'rows' in v || 'image' in v); }
    function looksHtml(s) { return /^\s*<(!doctype|html|body|div|table|p|h[1-6]|ul|ol|section|article)[\s>]/i.test(s) && /<\/\w+>\s*$/.test(s); }
    function numFmt(n) { return Math.abs(n) >= 1000 && Math.round(n) !== n ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : Math.abs(n) >= 10000 ? n.toLocaleString() : String(n); }
    /** A list of row objects → a readable table (numbers right-aligned, the cut rows of a saved run counted). */
    U.rowsTable = function (rows, max) {
        max = max || 200;
        var cut = 0, data = rows.filter(function (r) { if (r && r.__cut) { cut += typeof r.__cut === 'number' ? r.__cut : 0; return false; } return true; });
        var cols = []; data.slice(0, 50).forEach(function (r) { if (r && typeof r === 'object') Object.keys(r).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); }); });
        var num = {}; cols.forEach(function (c) { var vals = data.slice(0, 50).map(function (r) { return r && r[c]; }).filter(function (x) { return x !== null && x !== undefined && x !== ''; }); num[c] = vals.length > 0 && vals.every(function (x) { return typeof x === 'number' || (/^-?\d+(\.\d+)?$/.test(String(x)) && String(x).length < 16); }); });
        var cell = function (v, c) { if (v === null || v === undefined) return '<td></td>'; if (typeof v === 'object') return '<td class="fv-obj">' + U.esc(JSON.stringify(v)) + '</td>'; return '<td' + (num[c] ? ' class="num"' : '') + '>' + U.esc(num[c] && typeof v === 'number' ? numFmt(v) : v) + '</td>'; };
        return '<div class="fv-tbl"><table><thead><tr>' + cols.map(function (c) { return '<th' + (num[c] ? ' class="num"' : '') + '>' + U.esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            data.slice(0, max).map(function (r) { return '<tr>' + cols.map(function (c) { return cell(r ? r[c] : null, c); }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' +
            (data.length > max || cut ? '<div class="fv-more">… ' + ((data.length > max ? data.length - max : 0) + cut) + ' more row(s) not shown</div>' : '');
    };
    /** Any value (text with Markdown, HTML, JSON text, a list of rows, the Python node's result, an object) → safe, readable HTML. */
    U.fmtValue = function (v, depth) {
        depth = depth || 0;
        if (v === undefined || v === null || v === '') return '<div class="fv-empty">(empty)</div>';
        if (typeof v === 'boolean') return '<div class="fv-scalar">' + (v ? '✔ Yes' : '✘ No') + '</div>';
        if (typeof v === 'number') return '<div class="fv-scalar">' + U.esc(numFmt(v)) + '</div>';
        if (typeof v === 'string') {
            var s = v.trim();
            if (/^[[{]/.test(s)) { try { return U.fmtValue(JSON.parse(s), depth); } catch (e) { } }
            if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(s)) return '<img class="fv-img" src="' + U.esc(s) + '">';
            return '<div class="fv-md">' + (looksHtml(s) ? U.clean(s) : U.md(s)) + '</div>';
        }
        if (Array.isArray(v)) {
            if (!v.length) return '<div class="fv-empty">(empty list)</div>';
            if (isRowList(v)) return '<div class="fv-count">' + v.filter(function (r) { return !(r && r.__cut); }).length + ' row(s)</div>' + U.rowsTable(v);
            if (v.every(function (x) { return x === null || typeof x !== 'object'; })) return '<ul class="fv-list">' + v.slice(0, 300).map(function (x) { return '<li>' + U.esc(x) + '</li>'; }).join('') + '</ul>' + (v.length > 300 ? '<div class="fv-more">… ' + (v.length - 300) + ' more</div>' : '');
            if (depth > 2) return '<div class="json fv-json">' + U.json(v) + '</div>';
            return v.slice(0, 50).map(function (x, i) { return '<div class="fv-sec"><div class="fv-k">#' + (i + 1) + '</div>' + U.fmtValue(x, depth + 1) + '</div>'; }).join('');
        }
        if (typeof v === 'object') {
            if (v.__cut) return '<div class="fv-empty">' + U.esc(typeof v.__cut === 'string' ? v.__cut : 'not kept') + '</div>';
            if (isPyResult(v)) {
                return (v.image ? '<div class="fv-sec"><div class="fv-k"><i class="fas fa-chart-column"></i> Chart</div><img class="fv-img" src="' + U.esc(String(v.image)) + '"></div>' : '') +
                    (v.result !== null && v.result !== undefined ? '<div class="fv-sec"><div class="fv-k"><i class="fas fa-flag-checkered"></i> Result</div>' + U.fmtValue(v.result, depth + 1) + '</div>' : '') +
                    (Array.isArray(v.rows) && v.rows.length ? '<div class="fv-sec"><div class="fv-k"><i class="fas fa-table"></i> Table (output.csv) · ' + v.rows.length + ' row(s)</div>' + U.rowsTable(v.rows) + '</div>' : '') +
                    (v.stdout ? '<div class="fv-sec"><div class="fv-k"><i class="fas fa-terminal"></i> Printed output</div><pre class="fv-pre">' + U.esc(v.stdout) + '</pre></div>' : '') +
                    (v.stderr ? '<details class="fv-sec"><summary class="fv-k">Messages from Python (stderr)</summary><pre class="fv-pre">' + U.esc(v.stderr) + '</pre></details>' : '');
            }
            var keys = Object.keys(v);
            if (!keys.length) return '<div class="fv-empty">(empty)</div>';
            // short plain values together in one key / value table, longer text and nested values as their own sections
            var plain = keys.filter(function (k) { var x = v[k]; return (x === null || typeof x !== 'object') && String(x == null ? '' : x).length < 160; });
            var kv = plain.length ? '<table class="fv-kv">' + plain.map(function (k) { var x = v[k]; return '<tr><th>' + U.esc(k) + '</th><td' + (typeof x === 'number' ? ' class="num"' : '') + '>' + U.esc(x === null || x === undefined ? '' : typeof x === 'number' ? numFmt(x) : typeof x === 'boolean' ? (x ? 'Yes' : 'No') : x) + '</td></tr>'; }).join('') + '</table>' : '';
            var rest = keys.filter(function (k) { return plain.indexOf(k) < 0; });
            if (!rest.length) return kv;
            if (depth > 2) return '<div class="json fv-json">' + U.json(v) + '</div>';
            return (kv ? '<div class="fv-sec">' + kv + '</div>' : '') + rest.slice(0, 60).map(function (k) { return '<div class="fv-sec"><div class="fv-k">' + U.esc(k) + '</div>' + U.fmtValue(v[k], depth + 1) + '</div>'; }).join('');
        }
        return '<div class="fv-scalar">' + U.esc(String(v)) + '</div>';
    };
    /** Plain text of a value — what Copy text / .md give. */
    U.textValue = function (v) { return v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2); };
    var DOC_CSS = 'body{font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;margin:24px;line-height:1.5}h1.doc{font-size:19px;margin:0 0 4px}.sub{color:#64748b;font-size:12px;margin-bottom:16px}' +
        'table{border-collapse:collapse;font-size:12.5px;margin:6px 0}th,td{border:1px solid #e2e8f0;padding:4px 8px;text-align:left;vertical-align:top}th{background:#f1f5f9}td.num,th.num{text-align:right}' +
        '.fv-k{font-weight:700;color:#4c1d95;margin:14px 0 4px;font-size:13px}.fv-pre,pre{background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:8px;white-space:pre-wrap;font-family:Consolas,monospace;font-size:12px}.fv-img{max-width:100%}.fv-more,.fv-count,.fv-empty{color:#64748b;font-size:12px}.fv-scalar{font-size:22px;font-weight:700}';
    /** A self-contained HTML document of formatted output (Download .html, Print). */
    U.outputDoc = function (title, sub, html) {
        return '<!doctype html><html><head><meta charset="utf-8"><title>' + U.esc(title) + '</title><style>' + DOC_CSS + '</style></head><body><h1 class="doc">' + U.esc(title) + '</h1>' + (sub ? '<div class="sub">' + U.esc(sub) + '</div>' : '') + html + '</body></html>';
    };
    U.printHtml = function (doc) {
        var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
        f.setAttribute('sandbox', 'allow-modals allow-same-origin'); document.body.appendChild(f);
        f.srcdoc = doc;
        f.onload = function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { U.toast('Printing is not available here: ' + e.message, 'err'); } setTimeout(function () { f.remove(); }, 60000); };
    };
    /** Copies formatted HTML (pastes as a table / headings into Outlook, Teams, Word) with the plain text beside it. */
    U.copyRich = function (html, text) {
        try {
            if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) return navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]).then(function () { U.toast('Copied with its formatting', 'ok', 1500); });
        } catch (e) { }
        if (navigator.clipboard) return navigator.clipboard.writeText(text).then(function () { U.toast('Copied as text', 'ok', 1500); });
        return Promise.resolve();
    };
    /** opts: { title, sub, value (the final output), steps: [{ title, icon, color, name, value }] } — a large reader with Formatted / Raw, copy, download, print. */
    U.outputViewer = function (opts) {
        var mode = 'fmt', pick = 'out', steps = (opts.steps || []).map(function (s, i) { return Object.assign({ id: 's' + i }, s); });
        var items = (opts.value === undefined && steps.length ? [] : [{ id: 'out', title: opts.valueTitle || 'Final output', icon: opts.valueIcon || 'flag-checkered', color: opts.valueColor || '#7c3aed', name: opts.valueName || '', value: opts.value }]).concat(steps);
        if (!items.some(function (x) { return x.id === 'out'; })) pick = items[items.length - 1].id;
        var cur = function () { return items.filter(function (x) { return x.id === pick; })[0] || items[0]; };
        var m = U.modal({ title: opts.title || 'Output', icon: 'file-lines', cls: 'wide out-modal', focus: false,
            body: '<div class="ov' + (items.length === 1 ? ' one' : '') + '"><div class="ov-side">' + items.map(function (x) { return '<button class="ov-it" data-it="' + x.id + '"><span class="ic" style="background:' + (x.color || '#64748b') + '">' + U.icon(x.icon || 'cube') + '</span><span class="tx"><b>' + U.esc(x.title) + '</b>' + (x.name ? '<small>{' + U.esc(x.name) + '}</small>' : '') + '</span></button>'; }).join('') + '</div>' +
                '<div class="ov-main"><div class="ov-bar"><div class="seg"><button data-m="fmt">Formatted</button><button data-m="raw">Raw</button></div><span class="sp"></span>' +
                '<button class="btn sm" data-a="rich" title="Copy with formatting — pastes as tables and headings in Outlook, Teams or Word"><i class="fas fa-copy"></i> Copy</button><button class="btn sm" data-a="text" title="Copy the raw text / JSON"><i class="fas fa-align-left"></i> Copy text</button>' +
                '<button class="btn sm" data-a="html"><i class="fas fa-file-code"></i> .html</button><button class="btn sm" data-a="md" title="The raw text (Markdown) or JSON"><i class="fas fa-file-lines"></i> .md / .json</button><button class="btn sm" data-a="print"><i class="fas fa-print"></i> Print</button></div>' +
                '<div class="ov-doc" id="ov-doc"></div></div></div>' });
        var el = m.el, doc = el.querySelector('#ov-doc'); U.wireLinks(doc);
        var draw = function () {
            var it = cur();
            U.$$('.ov-it', el).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-it') === pick); });
            U.$$('[data-m]', el).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-m') === mode); });
            doc.innerHTML = it.value === undefined ? '<div class="fv-empty">This step has no output.</div>' : mode === 'fmt' ? U.fmtValue(it.value) : '<pre class="fv-pre raw">' + U.esc(U.textValue(it.value)) + '</pre>';
        };
        var fname = function (ext) { return String((opts.title || 'output') + (pick === 'out' ? '' : ' - ' + cur().title)).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + '.' + ext; };
        U.$$('.ov-it', el).forEach(function (b) { b.onclick = function () { pick = b.getAttribute('data-it'); draw(); }; });
        U.$$('[data-m]', el).forEach(function (b) { b.onclick = function () { mode = b.getAttribute('data-m'); draw(); }; });
        U.$$('[data-a]', el).forEach(function (b) {
            b.onclick = function () {
                var it = cur(), html = U.fmtValue(it.value), text = U.textValue(it.value), a = b.getAttribute('data-a');
                if (a === 'rich') U.copyRich(html, text);
                else if (a === 'text') { if (navigator.clipboard) navigator.clipboard.writeText(text); U.toast('Copied', 'ok', 1200); }
                else if (a === 'html') U.download(fname('html'), U.outputDoc(opts.title + (pick === 'out' ? '' : ' — ' + it.title), opts.sub, html), 'text/html');
                else if (a === 'md') U.download(fname(typeof it.value === 'string' ? 'md' : 'json'), text, typeof it.value === 'string' ? 'text/markdown' : 'application/json');
                else if (a === 'print') U.printHtml(U.outputDoc(opts.title + (pick === 'out' ? '' : ' — ' + it.title), opts.sub, html));
            };
        });
        draw();
        return m;
    };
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
