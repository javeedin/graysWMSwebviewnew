/*
 * Internet Search — knowledge bases (window.ISK): collections of pages, AI answers, pasted notes and files. Each page
 * is read (ISC.readUrl → readable text), cut into passages (ISE.chunk) and kept on this PC — the WMS 2.0 DuckDB file
 * (w2_kb_bases / w2_kb_docs / w2_kb_chunks), else this page's storage. Search inside a knowledge base is BM25 over its
 * passages; "Ask" sends the best passages to Claude (webAsk, no web) and the answer cites them as [S1] …
 */
var ISK = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC, DB = C.DB, esc = E.esc;
    var LAST_KEY = 'is.kb.last';
    var DOC_COLS = ['kb_id', 'doc_id', 'url', 'norm', 'title', 'site', 'kind', 'source', 'query', 'published', 'added_at', 'by_user', 'words', 'chunks_n', 'excerpt'];
    var COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#c2410c', '#be123c', '#0e7490', '#4d7c0f', '#a16207'];
    var ICONS = ['fa-book', 'fa-chart-line', 'fa-building', 'fa-truck', 'fa-boxes-stacked', 'fa-scale-balanced', 'fa-microchip', 'fa-newspaper', 'fa-graduation-cap', 'fa-globe'];
    var KIND = { web: 'fa-globe', news: 'fa-newspaper', wiki: 'fa-book-open', code: 'fa-code', qa: 'fa-comments', paper: 'fa-graduation-cap', discussion: 'fa-fire', answer: 'fa-wand-magic-sparkles', note: 'fa-note-sticky', file: 'fa-file-lines' };

    var state = { bases: [], docs: [], loaded: false, cur: null, cache: {}, el: null, busy: 0 };
    function nowIso() { return new Date().toISOString(); }
    function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }

    // ─────────────── data ───────────────
    function load(force) {
        if (state.loaded && !force) return Promise.resolve(state);
        return Promise.all([DB.select('w2_kb_bases', {}, null, { col: 'updated_at', desc: true }), DB.select('w2_kb_docs', {}, DOC_COLS, { col: 'added_at', desc: true })]).then(function (r) {
            state.bases = r[0]; state.docs = r[1]; state.loaded = true; return state;
        });
    }
    function base(id) { for (var i = 0; i < state.bases.length; i++) if (state.bases[i].kb_id === id) return state.bases[i]; return null; }
    function docsOf(id) { return state.docs.filter(function (d) { return d.kb_id === id; }); }
    function stats(id) { var d = docsOf(id); return { docs: d.length, words: d.reduce(function (s, x) { return s + (Number(x.words) || 0); }, 0) }; }
    function saveBase(b) {
        b.updated_at = nowIso(); if (!b.created_at) b.created_at = b.updated_at; b.by_user = b.by_user || C.user();
        return DB.put('w2_kb_bases', { kb_id: b.kb_id }, [b]).then(function () {
            var i = state.bases.findIndex(function (x) { return x.kb_id === b.kb_id; });
            if (i >= 0) state.bases[i] = b; else state.bases.unshift(b);
            return b;
        });
    }
    function newBase(name, descr) {
        var n = state.bases.length;
        return saveBase({ kb_id: E.uid('kb'), name: String(name || 'Knowledge base').slice(0, 120), descr: String(descr || '').slice(0, 1000), icon: ICONS[n % ICONS.length], color: COLORS[n % COLORS.length] });
    }
    function removeBase(id) {
        return DB.put('w2_kb_chunks', { kb_id: id }, []).then(function () { return DB.put('w2_kb_docs', { kb_id: id }, []); }).then(function () { return DB.put('w2_kb_bases', { kb_id: id }, []); }).then(function () {
            state.bases = state.bases.filter(function (b) { return b.kb_id !== id; });
            state.docs = state.docs.filter(function (d) { return d.kb_id !== id; });
            delete state.cache[id];
        });
    }
    function removeDoc(kbId, docId) {
        return DB.put('w2_kb_chunks', { kb_id: kbId, doc_id: docId }, []).then(function () { return DB.put('w2_kb_docs', { kb_id: kbId, doc_id: docId }, []); }).then(function () {
            state.docs = state.docs.filter(function (d) { return !(d.kb_id === kbId && d.doc_id === docId); });
            delete state.cache[kbId];
            var b = base(kbId); if (b) return saveBase(b);
        });
    }
    function docBody(kbId, docId) {
        return DB.select('w2_kb_docs', { kb_id: kbId, doc_id: docId }, ['body', 'title', 'url', 'site', 'kind', 'published', 'added_at', 'words', 'query', 'source']).then(function (r) { return r[0] || null; });
    }

    /** One item ({url | text | page, title, kind …}) read, cut into passages and kept; → the doc row. */
    function addOne(kbId, it) {
        var p;
        if (it.text) p = Promise.resolve({ title: it.title || 'Note', text: it.text, url: it.url || '', site: it.site || (it.url ? E.domainOf(it.url) : ''), published: it.published || '' });
        else if (it.page) p = Promise.resolve(it.page);
        else if (it.url) p = C.readUrl(it.url).catch(function (e) {
            if (!it.snippet) throw e;
            return { title: it.title, text: it.snippet, url: it.url, site: it.site || E.domainOf(it.url), published: it.published, partial: e.message };
        });
        else return Promise.reject(new Error('Nothing to add.'));
        return p.then(function (page) {
            var text = String(page.text || '').trim();
            if (E.wordCount(text) < 8 && it.snippet) { text = it.snippet; page.partial = page.partial || 'little readable text on the page'; }
            if (!text) throw new Error('No readable text.');
            if (text.length > 400000) text = text.slice(0, 400000);
            var url = page.url || it.url || '', norm = url ? E.normUrl(url) : '';
            var doc = {
                kb_id: kbId, doc_id: url ? 'd' + fnv(kbId + '|' + norm) : E.uid('d'), url: url, norm: norm, title: String(page.title || it.title || url || 'Untitled').slice(0, 400),
                site: page.site || it.site || E.domainOf(url), kind: it.kind || (url ? 'web' : 'note'), source: it.source || '', query: it.query || '', published: page.published || it.published || '',
                added_at: nowIso(), by_user: C.user(), excerpt: String(page.excerpt || E.bestWindow(text.replace(/^#.*$/gm, ''), [], 300)).slice(0, 600), body: text
            };
            var chunks = E.chunk((doc.title ? '# ' + doc.title + '\n\n' : '') + text, { size: 220, overlap: 40 });
            doc.words = E.wordCount(text); doc.chunks_n = chunks.length;
            return DB.put('w2_kb_chunks', { kb_id: kbId, doc_id: doc.doc_id }, chunks.map(function (c) { return { kb_id: kbId, doc_id: doc.doc_id, seq: c.seq, heading: c.heading, text: c.text, words: c.words }; }))
                .then(function () { return DB.put('w2_kb_docs', { kb_id: kbId, doc_id: doc.doc_id }, [doc]); })
                .then(function () {
                    var row = {}; DOC_COLS.forEach(function (c) { row[c] = doc[c]; });
                    state.docs = state.docs.filter(function (d) { return !(d.kb_id === kbId && d.doc_id === doc.doc_id); });
                    state.docs.unshift(row);
                    delete state.cache[kbId];
                    row.partial = page.partial;
                    return row;
                });
        });
    }
    /** Items added 3 at a time; onStep(i, item, row | null, error) → {ok, failed, rows}. */
    function addItems(kbId, items, onStep) {
        var q = items.slice(), done = 0, ok = 0, failed = [], rows = [];
        state.busy++;
        function next() {
            var it = q.shift(); if (!it) return Promise.resolve();
            return addOne(kbId, it).then(function (row) { ok++; rows.push(row); if (onStep) onStep(++done, it, row, null); }, function (e) { failed.push({ item: it, error: e.message }); if (onStep) onStep(++done, it, null, e.message); }).then(next);
        }
        return load().then(function () { return Promise.all([next(), next(), next()]); }).then(function () {
            var b = base(kbId); return b ? saveBase(b) : null;
        }).then(function () { state.busy--; if (state.el && !state.el.hidden) paint(); return { ok: ok, failed: failed, rows: rows }; }, function (e) { state.busy--; throw e; });
    }

    /** Passages of the knowledge bases (cached until the base changes) with a BM25 index. */
    function passages(kbIds) {
        return load().then(function () {
            var need = kbIds.filter(function (id) { var b = base(id), c = state.cache[id]; return b && (!c || c.at !== b.updated_at); });
            return Promise.all(need.map(function (id) {
                return DB.select('w2_kb_chunks', { kb_id: id }, ['kb_id', 'doc_id', 'seq', 'heading', 'text']).then(function (rows) {
                    var titles = {}; docsOf(id).forEach(function (d) { titles[d.doc_id] = d; });
                    var list = rows.map(function (r) { var d = titles[r.doc_id] || {}; return { id: r.kb_id + '|' + r.doc_id + '|' + r.seq, kb_id: r.kb_id, doc_id: r.doc_id, seq: Number(r.seq) || 0, heading: r.heading || '', text: r.text || '', title: d.title || '', url: d.url || '', site: d.site || '' }; });
                    state.cache[id] = { at: base(id).updated_at, list: list, index: E.bm25Index(list) };
                });
            }));
        }).then(function () {
            var all = [];
            kbIds.forEach(function (id) { if (state.cache[id]) all = all.concat(state.cache[id].list); });
            return all;
        });
    }
    /** When nothing matches (e.g. "summarise what we know"): the opening passages of the newest documents. */
    function overview(kbIds, k) {
        return passages(kbIds).then(function (all) {
            var newest = state.docs.filter(function (d) { return kbIds.indexOf(d.kb_id) >= 0; }).slice(0, k || 6), out = [];
            newest.forEach(function (d) {
                var first = all.filter(function (p) { return p.kb_id === d.kb_id && p.doc_id === d.doc_id; }).sort(function (a, b) { return a.seq - b.seq; })[0];
                if (first) out.push(Object.assign({ score: 0 }, first));
            });
            return out;
        });
    }
    /** The best k passages for a question across the given knowledge bases (one passage per doc first). */
    function search(kbIds, query, k) {
        return passages(kbIds).then(function (all) {
            var byId = {}; all.forEach(function (p) { byId[p.id] = p; });
            var hits = [];
            kbIds.forEach(function (id) { var c = state.cache[id]; if (c) hits = hits.concat(E.bm25Search(c.index, query, 30)); });
            hits.sort(function (a, b) { return b.score - a.score; });
            var out = [], perDoc = {};
            hits.forEach(function (h) {
                var p = byId[h.id]; if (!p) return;
                var dk = p.kb_id + '|' + p.doc_id; perDoc[dk] = (perDoc[dk] || 0) + 1;
                if (perDoc[dk] <= 3) out.push(Object.assign({ score: h.score }, p));
            });
            return out.slice(0, k || 8);
        });
    }

    // ─────────────── picker + progress ───────────────
    /** Asks which knowledge base (or a new one), then adds the items with a progress panel; → true when added. */
    function pickAndAdd(items) {
        return load().then(function () {
            return new Promise(function (resolve) {
                var last = localStorage.getItem(LAST_KEY) || (state.bases[0] && state.bases[0].kb_id) || '';
                var rows = state.bases.map(function (b) {
                    var s = stats(b.kb_id);
                    return '<label class="pk"><input type="radio" name="pk" value="' + esc(b.kb_id) + '"' + (b.kb_id === last ? ' checked' : '') + '><span class="pk-i" style="background:' + esc(b.color || '#0f766e') + '"><i class="fas ' + esc(b.icon || 'fa-book') + '"></i></span><span class="pk-t"><b>' + esc(b.name) + '</b><small>' + s.docs + ' items · ' + s.words.toLocaleString() + ' words</small></span></label>';
                }).join('');
                var what = items.length === 1 ? '<b>' + esc(items[0].title || items[0].url || 'This item') + '</b>' : '<b>' + items.length + ' items</b>';
                C.modal({
                    title: 'Add to a knowledge base',
                    html: '<div class="pk-what">' + what + (items.some(function (i) { return i.url && !i.text && !i.page; }) ? ' — each page is read and kept as clean text, so it can be searched and used by agents even if the site changes.' : '') + '</div>' +
                        '<div class="pk-list">' + rows + '<label class="pk new"><input type="radio" name="pk" value="__new"' + (!state.bases.length ? ' checked' : '') + '><span class="pk-i" style="background:#64748b"><i class="fas fa-plus"></i></span><span class="pk-t"><b>New knowledge base</b><input type="text" class="pk-name" placeholder="Name, e.g. BSE market news"></span></label></div>' +
                        '<div class="store-note"><i class="fas fa-database"></i> ' + esc(DB.note || '') + '</div>',
                    buttons: [{ label: 'Cancel', click: function () { resolve(false); } }, {
                        label: '<i class="fas fa-book-bookmark"></i> Add', kind: 'primary', click: function (close, el) {
                            var v = (el.querySelector('input[name=pk]:checked') || {}).value, name = el.querySelector('.pk-name').value.trim();
                            if (!v) { C.toast('Choose a knowledge base', 'err'); return false; }
                            if (v === '__new' && !name) { name = items.length === 1 ? (items[0].query || items[0].title || 'Knowledge base') : (items[0].query || 'Knowledge base'); }
                            var p = v === '__new' ? newBase(name) : Promise.resolve(base(v));
                            p.then(function (b) { localStorage.setItem(LAST_KEY, b.kb_id); return runAdd(b, items); }).then(function () { resolve(true); }, function (e) { C.toast(e.message, 'err'); resolve(false); });
                        }
                    }],
                    onOpen: function (el) {
                        var nm = el.querySelector('.pk-name');
                        nm.addEventListener('focus', function () { el.querySelector('input[value=__new]').checked = true; });
                        nm.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.querySelector('.btn-primary').click(); });
                    }
                });
            });
        });
    }
    function runAdd(b, items) {
        var box = document.getElementById('is-progress');
        if (!box) { box = document.createElement('div'); box.id = 'is-progress'; document.body.appendChild(box); }
        var id = E.uid('p'), el = document.createElement('div'); el.className = 'prog'; el.id = id; box.appendChild(el);
        function paintP(done, notes) {
            el.innerHTML = '<div class="prog-h"><i class="fas ' + (done < items.length ? 'fa-circle-notch fa-spin' : 'fa-circle-check') + '"></i> ' + (done < items.length ? 'Adding to ' : 'Added to ') + '<b>' + esc(b.name) + '</b> · ' + done + ' / ' + items.length + '</div>' +
                '<div class="prog-bar"><i style="width:' + Math.round(100 * done / items.length) + '%"></i></div>' + (notes.length ? '<div class="prog-n">' + notes.slice(-4).map(esc).join('<br>') + '</div>' : '');
        }
        var notes = []; paintP(0, notes);
        return addItems(b.kb_id, items, function (i, it, row, err) {
            if (err) notes.push('✗ ' + (it.title || it.url || '').slice(0, 60) + ' — ' + err);
            else if (row && row.partial) notes.push('◐ ' + (row.title || '').slice(0, 60) + ' — kept the snippet (' + row.partial + ')');
            paintP(i, notes);
        }).then(function (r) {
            C.toast('Added ' + r.ok + ' to ' + b.name + (r.failed.length ? ' · ' + r.failed.length + ' could not be read' : ''), r.failed.length && !r.ok ? 'err' : 'ok');
            setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, r.failed.length ? 9000 : 3500);
            return r;
        });
    }

    // ─────────────── the Knowledge tab ───────────────
    function mountLauncher(el) { state.el = el; el.innerHTML = '<div class="kb"><div class="kb-side"></div><div class="kb-main"></div></div>'; refresh(); }
    function refresh() { return load(true).then(paint, function (e) { if (state.el) state.el.querySelector('.kb-main').innerHTML = '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>Could not open the knowledge bases.</b><div>' + esc(e.message) + '</div></div>'; }); }
    function paint() {
        if (!state.el) return;
        var side = state.el.querySelector('.kb-side'), main = state.el.querySelector('.kb-main');
        if (!state.cur || !base(state.cur)) state.cur = (state.bases[0] && state.bases[0].kb_id) || null;
        side.innerHTML = '<button class="btn btn-primary kb-new"><i class="fas fa-plus"></i> New knowledge base</button>' +
            state.bases.map(function (b) {
                var s = stats(b.kb_id);
                return '<div class="kbc' + (b.kb_id === state.cur ? ' on' : '') + '" data-id="' + esc(b.kb_id) + '"><span class="pk-i" style="background:' + esc(b.color || '#0f766e') + '"><i class="fas ' + esc(b.icon || 'fa-book') + '"></i></span><span class="pk-t"><b>' + esc(b.name) + '</b><small>' + s.docs + ' items · ' + s.words.toLocaleString() + ' words</small></span></div>';
            }).join('') + '<div class="store-note"><i class="fas fa-database"></i> ' + esc(DB.note || '') + '</div>';
        side.querySelector('.kb-new').onclick = function () { editBase(null); };
        Array.prototype.forEach.call(side.querySelectorAll('.kbc'), function (c) { c.onclick = function () { state.cur = c.getAttribute('data-id'); paint(); }; });
        if (!state.cur) {
            main.innerHTML = '<div class="kb-empty"><i class="fas fa-book-bookmark"></i><h3>Keep what you find</h3><p>A knowledge base is your own library of web pages, AI answers, notes and files — kept on this PC as clean text. Search inside it, ask questions answered only from it, and give it to agents.</p>' +
                '<div class="kb-steps"><div><b>1</b> Search anything and tick the useful results</div><div><b>2</b> <i>Add to knowledge base</i> — each page is read and kept</div><div><b>3</b> Ask it questions, or make an agent that uses it</div></div>' +
                '<button class="btn btn-primary kb-new2"><i class="fas fa-plus"></i> New knowledge base</button></div>';
            main.querySelector('.kb-new2').onclick = function () { editBase(null); };
            return;
        }
        var b = base(state.cur), docs = docsOf(b.kb_id), s = stats(b.kb_id);
        main.innerHTML =
            '<div class="kb-h"><span class="pk-i lg" style="background:' + esc(b.color || '#0f766e') + '"><i class="fas ' + esc(b.icon || 'fa-book') + '"></i></span><div class="kb-ht"><h2>' + esc(b.name) + '</h2><div class="kb-d">' + esc(b.descr || 'No description') + '</div>' +
            '<div class="kb-s">' + s.docs + ' items · ' + s.words.toLocaleString() + ' words · updated ' + esc(E.relTime(b.updated_at) || '') + '</div></div><span class="sp"></span>' +
            '<button class="btn kb-agent" title="An agent that answers from this knowledge base (and the web, if you like)"><i class="fas fa-robot"></i> Make an agent</button>' +
            '<div class="dd"><button class="btn kb-more"><i class="fas fa-ellipsis"></i></button><div class="dd-m" hidden><a data-x="edit"><i class="fas fa-pen"></i> Rename / describe</a><a data-x="md"><i class="fab fa-markdown"></i> Export as Markdown</a><a data-x="json"><i class="fas fa-file-code"></i> Export as JSON</a><a data-x="del" class="danger"><i class="fas fa-trash"></i> Delete knowledge base</a></div></div></div>' +
            '<div class="kb-ask"><div class="sa-box sm"><i class="fas fa-wand-magic-sparkles"></i><input type="text" class="kb-q" placeholder="Ask this knowledge base a question…"><button class="btn btn-primary kb-go">Ask</button></div>' +
            '<label class="kb-web"><input type="checkbox" class="kb-useweb"> also search the web</label><div class="kb-ans"></div></div>' +
            '<div class="kb-add"><span class="lbl">Add</span><button class="btn sm" data-add="urls"><i class="fas fa-link"></i> Web addresses</button><button class="btn sm" data-add="text"><i class="fas fa-paste"></i> Paste text</button>' +
            '<button class="btn sm" data-add="file"><i class="fas fa-file-arrow-up"></i> Files</button><button class="btn sm" data-add="search"><i class="fas fa-magnifying-glass"></i> Search the web</button>' +
            '<input type="file" class="kb-file" multiple accept=".txt,.md,.markdown,.csv,.json,.html,.htm,.xml,.log" hidden><span class="sp"></span>' +
            '<div class="sa-box sm kb-findbox"><i class="fas fa-filter"></i><input type="text" class="kb-find" placeholder="Search inside…"></div></div>' +
            '<div class="kb-found"></div>' +
            (docs.length ? '<div class="kb-docs">' + docs.map(function (d) {
                return '<div class="kd" data-doc="' + esc(d.doc_id) + '"><i class="fas ' + (KIND[d.kind] || 'fa-file-lines') + ' kd-k" title="' + esc(d.kind || '') + '"></i><div class="kd-m"><a href="#" class="kd-t">' + esc(d.title) + '</a>' +
                    '<div class="kd-s">' + (d.site ? C.favicon(d.site) + esc(d.site) + ' · ' : '') + (Number(d.words) || 0).toLocaleString() + ' words · added ' + esc(E.relTime(d.added_at)) + (d.query ? ' · from “' + esc(d.query.slice(0, 50)) + '”' : '') + '</div>' +
                    (d.excerpt ? '<div class="kd-x">' + esc(d.excerpt.slice(0, 240)) + '</div>' : '') + '</div>' +
                    '<div class="kd-a">' + (d.url ? '<a href="#" data-href="' + esc(d.url) + '" title="Open the page"><i class="fas fa-arrow-up-right-from-square"></i></a><a href="#" data-a="reread" title="Read the page again"><i class="fas fa-rotate"></i></a>' : '') +
                    '<a href="#" data-a="del" title="Remove from this knowledge base"><i class="fas fa-trash"></i></a></div></div>';
            }).join('') + '</div>' : '<div class="empty"><i class="fas fa-inbox"></i><b>Nothing here yet.</b><div>Add web addresses, paste text, upload files — or search the web and tick results.</div></div>');
        C.wireLinks(main);
        var dd = main.querySelector('.dd-m');
        main.querySelector('.kb-more').onclick = function (e) { e.stopPropagation(); dd.hidden = !dd.hidden; };
        document.addEventListener('click', function () { dd.hidden = true; }, { once: true });
        Array.prototype.forEach.call(dd.querySelectorAll('[data-x]'), function (a) {
            a.onclick = function () {
                dd.hidden = true; var x = a.getAttribute('data-x');
                if (x === 'edit') editBase(b);
                else if (x === 'md' || x === 'json') exportKb(b, x);
                else if (x === 'del') C.modal({ title: 'Delete “' + b.name + '”?', html: '<p>Its ' + s.docs + ' items are removed from this PC. Agents that use it keep working without it.</p>', buttons: [{ label: 'Cancel' }, { label: '<i class="fas fa-trash"></i> Delete', kind: 'danger', click: function () { removeBase(b.kb_id).then(function () { state.cur = null; paint(); C.toast('Deleted', 'ok'); }); } }] });
            };
        });
        main.querySelector('.kb-agent').onclick = function () { if (window.ISA) ISA.edit({ name: b.name + ' assistant', kb_ids: [b.kb_id], icon: 'fa-robot', role: 'Answer questions about ' + b.name + ' using its knowledge base. Quote numbers and names exactly; say when the knowledge base does not cover something.' }); };
        var q = main.querySelector('.kb-q'), go = function () { askKb(b, q.value, main.querySelector('.kb-ans'), main.querySelector('.kb-useweb').checked); };
        main.querySelector('.kb-go').onclick = go; q.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
        Array.prototype.forEach.call(main.querySelectorAll('[data-add]'), function (btn) { btn.onclick = function () { addUi(b, btn.getAttribute('data-add'), main); }; });
        main.querySelector('.kb-file').onchange = function (e) { addFiles(b, e.target.files); e.target.value = ''; };
        var findT = null, find = main.querySelector('.kb-find');
        find.addEventListener('input', function () { clearTimeout(findT); findT = setTimeout(function () { findIn(b, find.value, main.querySelector('.kb-found')); }, 250); });
        Array.prototype.forEach.call(main.querySelectorAll('.kd'), function (row) {
            var id = row.getAttribute('data-doc'), d = docs.filter(function (x) { return x.doc_id === id; })[0];
            row.querySelector('.kd-t').onclick = function (e) { e.preventDefault(); openDoc(b.kb_id, id); };
            Array.prototype.forEach.call(row.querySelectorAll('[data-a]'), function (a) {
                a.onclick = function (e) {
                    e.preventDefault();
                    if (a.getAttribute('data-a') === 'del') removeDoc(b.kb_id, id).then(function () { paint(); C.toast('Removed', 'ok'); });
                    else runAdd(b, [{ url: d.url, title: d.title, kind: d.kind, source: d.source, query: d.query }]);
                };
            });
        });
    }
    function editBase(b) {
        var isNew = !b; b = b || {};
        C.modal({
            title: isNew ? 'New knowledge base' : 'Rename / describe',
            html: '<label class="fl">Name<input type="text" class="eb-n" value="' + esc(b.name || '') + '" placeholder="e.g. BSE market news, Oracle Fusion 26A, Competitors"></label>' +
                '<label class="fl">What it is for<textarea class="eb-d" rows="3" placeholder="Helps agents know when to use it">' + esc(b.descr || '') + '</textarea></label>' +
                '<div class="fl">Look<div class="eb-icons">' + ICONS.map(function (i) { return '<button class="ic' + (i === (b.icon || ICONS[0]) ? ' on' : '') + '" data-i="' + i + '"><i class="fas ' + i + '"></i></button>'; }).join('') + '</div>' +
                '<div class="eb-colors">' + COLORS.map(function (c) { return '<button class="co' + (c === (b.color || COLORS[0]) ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + '"></button>'; }).join('') + '</div></div>',
            buttons: [{ label: 'Cancel' }, {
                label: isNew ? 'Create' : 'Save', kind: 'primary', click: function (close, el) {
                    var name = el.querySelector('.eb-n').value.trim(); if (!name) { C.toast('Give it a name', 'err'); return false; }
                    var icon = (el.querySelector('.ic.on') || {}).getAttribute ? el.querySelector('.ic.on').getAttribute('data-i') : ICONS[0];
                    var color = (el.querySelector('.co.on') || {}).getAttribute ? el.querySelector('.co.on').getAttribute('data-c') : COLORS[0];
                    var p = isNew ? newBase(name, el.querySelector('.eb-d').value) : saveBase(Object.assign(b, { name: name, descr: el.querySelector('.eb-d').value }));
                    p.then(function (nb) { nb.icon = icon; nb.color = color; return saveBase(nb); }).then(function (nb) { state.cur = nb.kb_id; paint(); });
                }
            }],
            onOpen: function (el) {
                Array.prototype.forEach.call(el.querySelectorAll('.ic'), function (x) { x.onclick = function () { Array.prototype.forEach.call(el.querySelectorAll('.ic'), function (y) { y.classList.remove('on'); }); x.classList.add('on'); }; });
                Array.prototype.forEach.call(el.querySelectorAll('.co'), function (x) { x.onclick = function () { Array.prototype.forEach.call(el.querySelectorAll('.co'), function (y) { y.classList.remove('on'); }); x.classList.add('on'); }; });
            }
        });
    }
    function addUi(b, how, main) {
        if (how === 'file') { main.querySelector('.kb-file').click(); return; }
        if (how === 'search') { IS.activate('launch-search'); var q = document.getElementById('sa-q'); if (q) q.focus(); localStorage.setItem(LAST_KEY, b.kb_id); return; }
        if (how === 'urls') {
            C.modal({
                title: 'Add web addresses to ' + b.name, html: '<label class="fl">One address per line<textarea class="au" rows="7" placeholder="https://www.bseindia.com/markets.html&#10;https://en.wikipedia.org/wiki/BSE_SENSEX"></textarea></label>',
                buttons: [{ label: 'Cancel' }, {
                    label: '<i class="fas fa-book-bookmark"></i> Read and add', kind: 'primary', click: function (close, el) {
                        var urls = el.querySelector('.au').value.split(/\s+/).map(function (u) { u = u.trim(); return u && !/^https?:\/\//i.test(u) && /\./.test(u) ? 'https://' + u : u; }).filter(function (u) { return /^https?:\/\/\S+\.\S+/i.test(u); });
                        if (!urls.length) { C.toast('No web addresses found', 'err'); return false; }
                        runAdd(b, urls.slice(0, 50).map(function (u) { return { url: u, kind: 'web', source: 'Added by hand' }; }));
                    }
                }]
            });
        } else if (how === 'text') {
            C.modal({
                title: 'Paste text into ' + b.name, wide: true, html: '<label class="fl">Title<input type="text" class="at-t" placeholder="e.g. Meeting notes 10 Dec, Supplier price list"></label><label class="fl">Text<textarea class="at-x" rows="12" placeholder="Paste anything — notes, an e-mail, a report…"></textarea></label><label class="fl">Source address (optional)<input type="text" class="at-u" placeholder="https://…"></label>',
                buttons: [{ label: 'Cancel' }, {
                    label: 'Add', kind: 'primary', click: function (close, el) {
                        var t = el.querySelector('.at-x').value.trim(); if (!t) { C.toast('Paste some text', 'err'); return false; }
                        runAdd(b, [{ text: t, title: el.querySelector('.at-t').value.trim() || t.split('\n')[0].slice(0, 80), url: el.querySelector('.at-u').value.trim(), kind: 'note', source: 'Pasted' }]);
                    }
                }]
            });
        }
    }
    function addFiles(b, files) {
        var list = Array.prototype.slice.call(files || []).slice(0, 30);
        if (!list.length) return;
        Promise.all(list.map(function (f) {
            return new Promise(function (resolve) {
                if (f.size > 8e6) { C.toast(f.name + ' is larger than 8 MB — left out', 'err'); resolve(null); return; }
                var r = new FileReader();
                r.onload = function () {
                    var text = String(r.result || ''), title = f.name;
                    if (/\.html?$/i.test(f.name)) { var page = C.readable(text, ''); text = page.text; title = page.title || f.name; }
                    resolve({ text: text, title: title, kind: 'file', source: 'File ' + f.name });
                };
                r.onerror = function () { resolve(null); };
                r.readAsText(f);
            });
        })).then(function (items) { items = items.filter(Boolean); if (items.length) runAdd(b, items); });
    }
    function findIn(b, text, box) {
        text = String(text || '').trim();
        if (!text) { box.innerHTML = ''; return; }
        search([b.kb_id], text, 12).then(function (hits) {
            var terms = E.tokenize(text);
            box.innerHTML = hits.length ? '<div class="kb-hits"><div class="lbl">' + hits.length + ' passages</div>' + hits.map(function (h) {
                return '<div class="kh" data-doc="' + esc(h.doc_id) + '" data-seq="' + h.seq + '"><div class="kh-t">' + esc(h.title) + (h.heading && h.heading !== h.title ? ' <span>› ' + esc(h.heading) + '</span>' : '') + '</div><div class="kh-x">' + E.highlight(E.bestWindow(h.text, terms, 320), terms) + '</div></div>';
            }).join('') + '</div>' : '<div class="kb-hits none">No passage mentions that.</div>';
            Array.prototype.forEach.call(box.querySelectorAll('.kh'), function (k) { k.onclick = function () { openDoc(b.kb_id, k.getAttribute('data-doc'), text); }; });
        });
    }
    /** Context entries for webAsk from passages: [{n: 'S1', title, url, text}] + a map n → passage. */
    function contextOf(hits) {
        var map = {};
        var ctx = hits.map(function (h, i) { var n = 'S' + (i + 1); map[n] = h; return { n: n, title: h.title + (h.heading && h.heading !== h.title ? ' › ' + h.heading : ''), url: h.url, text: h.text }; });
        return { context: ctx, map: map };
    }
    function askKb(b, question, box, useWeb) {
        question = String(question || '').trim(); if (!question) return;
        box.innerHTML = '<div class="ai-card"><div class="ai-run"><i class="fas fa-circle-notch fa-spin"></i> Looking in ' + esc(b.name) + '…</div></div>';
        var cx;
        search([b.kb_id], question, 8).then(function (hits) { return hits.length ? hits : overview([b.kb_id], 6); }).then(function (hits) {
            if (!hits.length && !useWeb) throw new Error('This knowledge base is empty — add pages first, or tick “also search the web”.');
            cx = contextOf(hits);
            return C.aiStatus().then(function (st) { if (!st.ok) throw new Error(st.why); return C.ask({ query: question, context: cx.context, web: !!useWeb, purpose: 'kb_ask', maxUses: 4, system: 'You answer questions about the knowledge base "' + b.name + '"' + (b.descr ? ' (' + b.descr + ')' : '') + '.' }); });
        }).then(function (d) {
            box.innerHTML = '<div class="ai-card"><div class="ai-turn"><div class="ai-q"><i class="fas fa-user"></i> ' + esc(question) + '</div><div class="ai-md md">' + E.md(d.text) + '</div>' + citesHtml(cx.map, d.sources) +
                '<div class="ai-meta"><span>' + Object.keys(cx.map).length + ' passages</span>' + (d.searches ? '<span>' + d.searches + ' web searches</span>' : '') + '<span>' + esc(d.model || '') + '</span>' + (d.cost != null ? '<span>$' + Number(d.cost).toFixed(3) + '</span>' : '') +
                '<span class="sp"></span><a href="#" class="cp"><i class="fas fa-copy"></i> Copy</a><a href="#" class="sv"><i class="fas fa-book-bookmark"></i> Keep this answer</a></div></div></div>';
            C.wireLinks(box);
            wireCites(box, b.kb_id, cx.map, question);
            box.querySelector('.cp').onclick = function (e) { e.preventDefault(); C.copy(d.text, E.md(d.text)); };
            box.querySelector('.sv').onclick = function (e) { e.preventDefault(); runAdd(b, [{ text: '## ' + question + '\n\n' + d.text, title: 'Q: ' + question.slice(0, 120), kind: 'answer', source: 'AI answer from ' + b.name }]); };
        }).catch(function (e) { box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
    }
    /** The passages (S1 …) and web sources (1 …) an answer used. */
    function citesHtml(map, sources) {
        var keys = Object.keys(map || {});
        return (keys.length ? '<div class="ai-srcs kbs">' + keys.map(function (n) { var h = map[n]; return '<a href="#" class="ai-src kb" data-s="' + n + '"><span class="n">' + n + '</span><span class="t">' + esc(h.title) + '</span><span class="d">' + esc(h.heading && h.heading !== h.title ? h.heading : h.site || '') + '</span></a>'; }).join('') + '</div>' : '') +
            ((sources || []).length ? '<div class="ai-srcs">' + sources.map(function (s, k) { return '<a class="ai-src" href="#" data-href="' + esc(s.url) + '" data-n="' + (k + 1) + '"><span class="n">' + (k + 1) + '</span>' + C.favicon(E.domainOf(s.url)) + '<span class="t">' + esc(s.title || E.domainOf(s.url)) + '</span><span class="d">' + esc(E.domainOf(s.url)) + '</span></a>'; }).join('') + '</div>' : '');
    }
    function wireCites(box, kbIdOrNull, map, question) {
        Array.prototype.forEach.call(box.querySelectorAll('sup.kbcite, .ai-src.kb'), function (s) {
            var h = map[s.getAttribute('data-s')]; if (!h) return;
            s.title = h.title; s.style.cursor = 'pointer';
            s.onclick = function (e) { e.preventDefault(); openDoc(h.kb_id, h.doc_id, question, h.text); };
        });
        Array.prototype.forEach.call(box.querySelectorAll('sup.cite'), function (s) {
            s.onclick = function () { var a = box.querySelector('.ai-src[data-n="' + s.getAttribute('data-n') + '"]'); if (a) { a.classList.add('flash'); setTimeout(function () { a.classList.remove('flash'); }, 1400); } };
        });
    }
    /** A kept document in a reader dialog; the passage (or the query words) marked and scrolled to. */
    function openDoc(kbId, docId, query, passage) {
        docBody(kbId, docId).then(function (d) {
            if (!d) { C.toast('Not found', 'err'); return; }
            var terms = E.tokenize(query || '');
            var m = C.modal({
                title: d.title || 'Document', wide: true,
                html: '<div class="rd-meta">' + [d.site ? esc(d.site) : '', d.published ? esc(E.relTime(d.published) || d.published) : '', (Number(d.words) || 0).toLocaleString() + ' words', 'added ' + esc(E.relTime(d.added_at))].filter(Boolean).join(' · ') +
                    (d.url ? ' · <a href="#" data-href="' + esc(d.url) + '">open the page</a>' : '') + '</div><div class="md rd-text doc">' + E.md(d.body || '') + '</div>',
                buttons: [{ label: '<i class="fas fa-copy"></i> Copy', click: function () { C.copy(d.body || ''); return false; } }, { label: 'Close' }]
            });
            C.wireLinks(m.el);
            var body = m.el.querySelector('.rd-text');
            if (terms.length) {
                var target = null, best = 0, want = passage ? E.tokenize(passage).slice(0, 40) : terms;
                Array.prototype.forEach.call(body.children, function (p) {
                    var toks = E.tokenize(p.textContent), hits = want.filter(function (t) { return toks.indexOf(t) >= 0; }).length;
                    if (hits > best) { best = hits; target = p; }
                });
                Array.prototype.forEach.call(body.querySelectorAll('p,li'), function (p) { if (terms.some(function (t) { return E.tokenize(p.textContent).indexOf(t) >= 0; })) p.innerHTML = E.highlight(p.textContent, terms); });
                if (target) { target.classList.add('hit'); setTimeout(function () { target.scrollIntoView({ block: 'center' }); }, 50); }
            }
        });
    }
    function exportKb(b, how) {
        load().then(function () {
            var docs = docsOf(b.kb_id);
            return Promise.all(docs.map(function (d) { return docBody(b.kb_id, d.doc_id); })).then(function (full) {
                var name = 'knowledge-' + E.slug(b.name) + '-' + new Date().toISOString().slice(0, 10);
                if (how === 'json') C.saveText(name + '.json', JSON.stringify({ name: b.name, description: b.descr, exported: nowIso(), items: full.filter(Boolean) }, null, 2), 'JSON (*.json)|*.json');
                else C.saveText(name + '.md', '# ' + b.name + '\n\n' + (b.descr || '') + '\n\n' + full.filter(Boolean).map(function (d) { return '---\n\n## ' + d.title + '\n\n' + (d.url ? '<' + d.url + '>\n\n' : '') + d.body; }).join('\n\n'), 'Markdown (*.md)|*.md');
            });
        });
    }

    return {
        load: load, refresh: refresh, mountLauncher: mountLauncher, pickAndAdd: pickAndAdd, addItems: addItems, search: search, overview: overview, contextOf: contextOf,
        citesHtml: citesHtml, wireCites: wireCites, openDoc: openDoc, bases: function () { return state.bases; }, base: base, stats: stats, state: state, newBase: newBase
    };
})();
