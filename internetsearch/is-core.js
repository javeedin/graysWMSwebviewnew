/*
 * Internet Search — shared page layer (window.ISC): host bridge with time limits, what this exe can do (hostCaps),
 * reading the web (host webFetch → executeGet on an older exe), Claude (webAsk), the store (the WMS 2.0 DuckDB file
 * through w2Put / w2Queries, else this PC's localStorage), readable text out of an HTML page, file saving through the
 * host's Save dialog, toasts and dialogs. Needs is-engine.js (ISE) and the bridge in index.html (sendMessageToCSharp).
 */
var ISC = (function () {
    'use strict';
    var E = window.ISE;

    function hosted() { return !!(window.chrome && window.chrome.webview && typeof sendMessageToCSharp === 'function'); }
    function user() { try { return localStorage.getItem('wms_user') || localStorage.getItem('username') || localStorage.getItem('loggedInUser') || 'UNKNOWN'; } catch (e) { return 'UNKNOWN'; } }

    /** One host call as a promise: resolves with the reply's data (restResponse → the body text), rejects with the error. */
    function host(msg, ms) {
        return new Promise(function (resolve, reject) {
            if (!hosted()) { reject(new Error('Open this page inside the WMS app.')); return; }
            var done = false, t = setTimeout(function () { if (!done) { done = true; reject(new Error('No answer from the app (' + Math.round((ms || 60000) / 1000) + ' s).')); } }, ms || 60000);
            sendMessageToCSharp(msg, function (err, r) {
                if (done) return; done = true; clearTimeout(t);
                if (err) { reject(new Error(String(err))); return; }
                resolve(r && typeof r === 'object' && r.action && r.data !== undefined ? r.data : r);
            });
        });
    }

    var capsP = null;
    /** {saveDialog, webAsk, webFetch} — {} on an exe built before hostCaps (it never answers). */
    function caps() {
        if (!capsP) capsP = hosted() ? host({ action: 'hostCaps' }, 2500).then(function (d) { return d || {}; }, function () { return {}; }) : Promise.resolve({});
        return capsP;
    }

    /** A web page / API read: → {ok, status, body, finalUrl, contentType, error}. */
    function get(url, opts) {
        opts = opts || {};
        return caps().then(function (c) {
            if (c.webFetch) return host({ action: 'webFetch', url: url, maxBytes: opts.maxBytes || 3000000, accept: opts.accept, timeoutS: opts.timeoutS || 25 }, (opts.timeoutS || 25) * 1000 + 15000)
                .then(function (d) { return d && d.ok ? d : { ok: false, error: (d && d.error) || 'Could not read the page.', status: d && d.status }; });
            if (!hosted()) {
                return fetch(url).then(function (r) { return r.text().then(function (b) { return { ok: r.ok, status: r.status, body: b, finalUrl: r.url, contentType: r.headers.get('content-type') || '' }; }); })
                    .catch(function (e) { return { ok: false, error: 'This browser cannot read ' + E.domainOf(url) + ' (' + e.message + '). Open the page inside the WMS app.' }; });
            }
            return host({ action: 'executeGet', fullUrl: url }, (opts.timeoutS || 25) * 1000 + 10000)
                .then(function (body) { return { ok: true, status: 200, body: typeof body === 'string' ? body : JSON.stringify(body), finalUrl: url, contentType: '' }; },
                    function (e) { return { ok: false, error: e.message }; });
        });
    }
    function getJson(url, opts) {
        return get(url, opts).then(function (r) {
            if (!r.ok) throw new Error(r.error || ('HTTP ' + r.status));
            if (r.status >= 400) throw new Error('HTTP ' + r.status);
            try { return JSON.parse(r.body); } catch (e) { throw new Error('The answer was not JSON (' + E.domainOf(url) + ').'); }
        });
    }

    /**
     * The public NSE / BSE websites through the app (host webExchange — fixed addresses, cookies per site):
     * ex 'NSE' | 'BSE', op 'search' | 'quote' | 'history' | 'history2', args {q, sym, sc, from, to, series, flag}
     * → {ok, status, body, refused, error}; {ok: false, old: true} on an app built before it (or outside the app).
     */
    function exchange(ex, op, args) {
        return caps().then(function (c) {
            if (!c.webExchange) return { ok: false, old: true, error: hosted() ? 'this version of the WMS app cannot read the NSE / BSE websites — update it' : 'the NSE / BSE websites are read only inside the WMS app' };
            return host(Object.assign({ action: 'webExchange', ex: ex, op: op }, args || {}), 60000)
                .then(function (d) { return d || { ok: false, error: 'No answer from the app.' }; }, function (e) { return { ok: false, error: e.message }; });
        });
    }

    var aiCache = null, aiAt = 0;
    /** {ok, hasKey, enabled, model, why} — why the AI cannot answer, in words, when it cannot. */
    function aiStatus(force) {
        if (aiCache && !force && Date.now() - aiAt < 60000) return Promise.resolve(aiCache);
        return caps().then(function (c) {
            if (!hosted()) return { ok: false, why: 'AI answers work inside the WMS app.' };
            if (!c.webAsk) return { ok: false, why: 'AI answers need the latest WMS app (this one is older) — update it, then reopen this page.' };
            return host({ action: 'webAiStatus', appUser: user() }, 8000).then(function (d) {
                d = d || {};
                if (!d.hasKey) d.why = 'No Claude API key is saved — add it in Fusion SQL › Ask AI › gear.';
                else if (d.enabled === false) d.why = 'The AI is paused (AI Digital Employee › Control).';
                d.ok = !!(d.hasKey && d.enabled !== false);
                return d;
            }, function (e) { return { ok: false, why: e.message }; });
        }).then(function (d) { aiCache = d; aiAt = Date.now(); return d; });
    }
    /** Claude with web search: payload → {ok, text, sources, queries, cost …}. */
    function ask(payload) {
        return host(Object.assign({ action: 'webAsk', appUser: user() }, payload), 300000).then(function (d) {
            if (!d || d.ok === false) throw new Error((d && d.error) || 'No answer.');
            return d;
        });
    }

    function open(url) {
        if (!url) return;
        if (hosted()) sendMessageToCSharp({ action: 'openExternalUrl', url: url });
        else window.open(url, '_blank', 'noopener');
    }

    // ─────────────── store: DuckDB (w2_kb_*) or localStorage ───────────────
    var COLS = {
        w2_kb_bases: ['kb_id', 'name', 'descr', 'icon', 'color', 'created_at', 'updated_at', 'by_user'],
        w2_kb_docs: ['kb_id', 'doc_id', 'url', 'norm', 'title', 'site', 'kind', 'source', 'query', 'published', 'added_at', 'by_user', 'words', 'chunks_n', 'excerpt', 'body'],
        w2_kb_chunks: ['kb_id', 'doc_id', 'seq', 'heading', 'text', 'words'],
        w2_kb_agents: ['agent_id', 'name', 'icon', 'color', 'role', 'kb_ids', 'web', 'fetch', 'domains', 'country', 'watch_q', 'watch_every', 'watch_kb', 'watch_last', 'watch_digest', 'created_at', 'updated_at', 'by_user'],
        w2_kb_chats: ['agent_id', 'msg_id', 'seq', 'role', 'text', 'sources_json', 'at'],
        w2_kb_inbox: ['agent_id', 'norm', 'url', 'title', 'site', 'snippet', 'kind', 'published', 'found_at', 'seen'],
        // Sectors (is-sectors.js / is-sector-moves.js): prices, AI answers, news, turns and daily snapshots kept on this PC
        w2_sx_px: ['sym', 'read_at', 'nm', 'bad', 'err', 'v'],
        w2_sx_lh: ['sym', 'read_at', 'from_day', 'first_day', 'bad', 'err', 'v'],
        w2_sx_fund: ['sym', 'src', 'read_at', 'ok', 'err', 'url', 'data_json'],
        w2_sx_reco: ['trade_day', 'sym', 'sec', 'call', 'score', 'conf', 'price', 'saved_at'],
        w2_sx_ai: ['k', 'kind', 'sec', 'trade_day', 'title', 'text', 'sources_json', 'meta_json', 'saved_at', 'by_user'],
        w2_sx_news: ['k', 'sec', 'from_day', 'to_day', 'items_json', 'saved_at'],
        w2_sx_turns: ['sec', 'mv_mode', 'mv_sens', 'pivot_day', 'pkind', 'lvl', 'confirmed_day', 'first_seen', 'cause_json', 'saved_at'],
        w2_sx_snap: ['trade_day', 'sec', 'score', 'quad', 'stg', 'outlook', 'dir', 'age', 'price', 'rs3m', 'met', 'saved_at'],
        // Buy & sell planner (is-plan.js): saved plans with their simulated futures, what was bought and sold
        w2_sx_plans: ['plan_id', 'name', 'created_at', 'start_day', 'status', 'plan_json', 'saved_at', 'by_user']
    };
    var LS_KEY = 'is.store.v1';
    var DB = {
        mode: null, probing: null, io: Promise.resolve(), note: '',
        call: function (action, payload, ms, attempt) {
            return host(Object.assign({ action: action, appUser: user() }, payload || {}), ms || 120000).then(function (d) {
                var busy = d && d.ok === false && (d.busy || /another .*window|busy/i.test(String(d.error || '')));
                if (busy && (attempt || 0) < 3) return new Promise(function (r) { setTimeout(r, 1500 + 1500 * (attempt || 0)); }).then(function () { return DB.call(action, payload, ms, (attempt || 0) + 1); });
                return d;
            });
        },
        /** → 'duck' | 'local' */
        ready: function () {
            if (DB.probing) return DB.probing;
            if (!hosted()) { DB.mode = 'local'; DB.note = 'kept in this browser'; DB.probing = Promise.resolve('local'); return DB.probing; }
            DB.probing = DB.call('w2Status', {}, 15000).then(function (d) {
                DB.mode = d && d.ok !== false ? 'duck' : 'local';
                DB.note = DB.mode === 'duck' ? 'kept on this PC (encrypted DuckDB)' : 'kept in this page only — update the WMS app to keep it in DuckDB';
                return DB.mode;
            }, function () { DB.mode = 'local'; DB.note = 'kept in this page only — update the WMS app to keep it in DuckDB'; return 'local'; });
            return DB.probing;
        },
        lit: function (v) { return "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"; },
        rowsOf: function (d) { var cols = (d.columns || []).map(function (c) { return String(c).toLowerCase(); }); return (d.rows || []).map(function (r) { var o = {}; cols.forEach(function (c, i) { o[c] = r[i]; }); return o; }); },
        // localStorage copy: {table: [rows]}
        lsAll: function () { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; } },
        lsSave: function (all) {
            try { localStorage.setItem(LS_KEY, JSON.stringify(all)); }
            catch (e) { throw new Error('This page\'s storage is full — update the WMS app so knowledge bases are kept in DuckDB.'); }
        },
        /** Rows of a table where every given column equals (or is in) the value; cols = the columns wanted. */
        select: function (table, where, cols, order) {
            return DB.ready().then(function (mode) {
                if (mode === 'local') {
                    var rows = (DB.lsAll()[table] || []).filter(function (r) { return DB.matches(r, where); });
                    if (order) rows.sort(function (a, b) { var x = a[order.col], y = b[order.col]; if (order.num) { x = Number(x) || 0; y = Number(y) || 0; } return (x > y ? 1 : x < y ? -1 : 0) * (order.desc ? -1 : 1); });
                    return rows.map(function (r) { if (!cols) return Object.assign({}, r); var o = {}; cols.forEach(function (c) { o[c] = r[c]; }); return o; });
                }
                var conds = Object.keys(where || {}).map(function (k) {
                    var v = where[k];
                    return Array.isArray(v) ? (v.length ? k + ' IN (' + v.map(DB.lit).join(',') + ')' : '1=0') : k + ' = ' + DB.lit(v);
                });
                var sql = 'SELECT ' + (cols ? cols.join(', ') : '*') + ' FROM ' + table + (conds.length ? ' WHERE ' + conds.join(' AND ') : '') +
                    (order ? ' ORDER BY ' + (order.num ? 'TRY_CAST(' + order.col + ' AS DOUBLE)' : order.col) + (order.desc ? ' DESC' : '') : '');
                return DB.call('w2Queries', { queries: [sql] }).then(function (d) {
                    var r = d && d.results && d.results[0];
                    if (!r) throw new Error((d && d.error) || 'The local database did not answer.');
                    if (r.error) { if (/does not exist|not found|Catalog Error/i.test(r.error)) return []; throw new Error(r.error); }
                    return DB.rowsOf(r);
                });
            });
        },
        matches: function (r, where) {
            return Object.keys(where || {}).every(function (k) { var v = where[k]; return Array.isArray(v) ? v.map(String).indexOf(String(r[k])) >= 0 : String(r[k]) === String(v); });
        },
        /** Replaces the rows matching scope with rows (rows [] = delete). Writes one after another. */
        put: function (table, scope, rows) {
            var job = function () {
                return DB.ready().then(function (mode) {
                    rows = (rows || []).map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { o[k] = r[k] == null ? '' : String(r[k]); }); return o; });
                    if (mode === 'local') {
                        var all = DB.lsAll();
                        all[table] = (all[table] || []).filter(function (r) { return !DB.matches(r, scope); }).concat(rows);
                        DB.lsSave(all);
                        return { ok: true, rows: rows.length };
                    }
                    return DB.call('w2Put', { table: table, scope: scope, rows: rows, replaceAll: false, columns: COLS[table] || [] }, 300000).then(function (d) {
                        if (!d || d.ok === false) throw new Error((d && d.error) || 'Could not save.');
                        return d;
                    });
                });
            };
            var p = DB.io.then(job, job);
            DB.io = p.catch(function () { /* the caller sees the error */ });
            return p;
        }
    };

    // ─────────────── readable text out of an HTML page ───────────────
    var DROP = 'script,style,noscript,iframe,svg,canvas,form,button,input,select,textarea,nav,footer,aside,template,dialog,' +
        '[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[aria-hidden=true],[hidden],' +
        '.ad,.ads,.advert,.advertisement,.cookie,.cookies,.share,.social,.newsletter,.subscribe,.promo,.related,.comments,.comment,.breadcrumb,.sidebar,.menu,.mw-editsection,.reference,.navbox,.toc';
    function meta(doc, names) {
        for (var i = 0; i < names.length; i++) {
            var el = doc.querySelector('meta[property="' + names[i] + '"],meta[name="' + names[i] + '"]');
            if (el && el.getAttribute('content')) return el.getAttribute('content').trim();
        }
        return '';
    }
    function textLen(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim().length; }
    /** The element holding the article: <article> / <main> / the block whose paragraphs hold the most text. */
    function pickMain(doc) {
        var cands = Array.prototype.slice.call(doc.querySelectorAll('article,[itemprop=articleBody],main,[role=main],#mw-content-text,.post-content,.entry-content,.article-body,.story-body'));
        cands = cands.filter(function (c) { return textLen(c) > 400; });
        if (cands.length) { cands.sort(function (a, b) { return textLen(b) - textLen(a); }); return cands[0]; }
        var best = null, bestScore = 0;
        Array.prototype.forEach.call(doc.querySelectorAll('div,section,td'), function (el) {
            var s = 0;
            Array.prototype.forEach.call(el.children, function (c) { if (/^(P|PRE|BLOCKQUOTE|UL|OL|H2|H3)$/.test(c.tagName)) s += textLen(c); });
            if (s > bestScore) { bestScore = s; best = el; }
        });
        return bestScore > 300 ? best : doc.body;
    }
    function walk(el, out) {
        Array.prototype.forEach.call(el.childNodes, function (n) {
            if (n.nodeType === 3) { var t = n.textContent.replace(/\s+/g, ' '); if (t.trim()) out.push({ inline: t }); return; }
            if (n.nodeType !== 1) return;
            var tag = n.tagName;
            if (/^H[1-6]$/.test(tag)) { var h = n.textContent.replace(/\s+/g, ' ').trim(); if (h) out.push({ block: '#'.repeat(Math.max(1, +tag[1] - 1)) + ' ' + h }); return; }
            if (tag === 'BR') { out.push({ inline: '\n' }); return; }
            if (tag === 'LI') { var li = n.textContent.replace(/\s+/g, ' ').trim(); if (li) out.push({ block: '- ' + li }); return; }
            if (tag === 'PRE') { out.push({ block: n.textContent.trim() }); return; }
            if (tag === 'TR') { var cells = Array.prototype.map.call(n.children, function (c) { return c.textContent.replace(/\s+/g, ' ').trim(); }).filter(Boolean); if (cells.length) out.push({ block: cells.join(' | ') }); return; }
            if (tag === 'IMG' || tag === 'FIGURE' && !textLen(n)) return;
            var isBlock = /^(P|DIV|SECTION|ARTICLE|BLOCKQUOTE|UL|OL|DL|DT|DD|TABLE|TBODY|THEAD|FIGURE|FIGCAPTION|HEADER|MAIN|ADDRESS|CENTER)$/.test(tag);
            if (isBlock) out.push({ sep: 1 });
            walk(n, out);
            if (isBlock) out.push({ sep: 1 });
        });
    }
    /**
     * html (+ the page address) → {title, site, byline, published, description, image, text (paragraphs, '# ' headings,
     * '- ' list items), words, excerpt}.
     */
    function readable(html, url) {
        var doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
        var title = meta(doc, ['og:title', 'twitter:title']) || (doc.title || '').trim();
        var info = {
            title: title, site: meta(doc, ['og:site_name', 'application-name']) || E.domainOf(url), byline: meta(doc, ['author', 'article:author', 'byl', 'parsely-author']),
            published: meta(doc, ['article:published_time', 'og:published_time', 'datePublished', 'pubdate', 'date', 'dc.date', 'parsely-pub-date']),
            description: meta(doc, ['og:description', 'description', 'twitter:description']), image: meta(doc, ['og:image', 'twitter:image']), url: url
        };
        if (!info.published) { var tm = doc.querySelector('time[datetime]'); if (tm) info.published = tm.getAttribute('datetime'); }
        Array.prototype.forEach.call(doc.querySelectorAll(DROP), function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
        var main = pickMain(doc) || doc.body || doc.documentElement;
        var parts = []; walk(main, parts);
        var blocks = [], line = '';
        parts.forEach(function (p) {
            if (p.inline != null) { line += p.inline; return; }
            if (line.trim()) blocks.push(line.replace(/[ \t]+/g, ' ').trim()); line = '';
            if (p.block) blocks.push(p.block);
        });
        if (line.trim()) blocks.push(line.replace(/[ \t]+/g, ' ').trim());
        var seen = {}, clean = [];
        blocks.forEach(function (b) {
            b = b.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).join('\n');
            if (b.length < 2) return;
            var k = b.toLowerCase();
            if (seen[k] && b.length < 200) return;
            seen[k] = 1; clean.push(b);
        });
        var text = clean.join('\n\n');
        if (title && clean.length && clean[0].replace(/^#+\s*/, '') === title) text = clean.slice(1).join('\n\n');
        info.text = text;
        info.words = E.wordCount(text);
        info.excerpt = info.description || E.bestWindow(text.replace(/^#.*$/gm, ''), [], 300);
        return info;
    }
    /** A page read and made readable, or plain text / JSON as it came. */
    function readUrl(url) {
        return get(url, { maxBytes: 4000000 }).then(function (r) {
            if (!r.ok) throw new Error(r.error || 'Could not read the page.');
            if (r.status >= 400) throw new Error('The site answered HTTP ' + r.status + '.');
            if (r.binary) throw new Error('This is a ' + (r.contentType || 'binary') + ' file, not a web page — open it in the browser.');
            var ct = String(r.contentType || ''), body = r.body || '';
            if (/json/.test(ct) || /^\s*[{[]/.test(body) && !/</.test(body.slice(0, 200))) {
                var txt = body; try { txt = JSON.stringify(JSON.parse(body), null, 2); } catch (e) { /* keep */ }
                return { title: E.domainOf(url), site: E.domainOf(url), url: r.finalUrl || url, text: txt, words: E.wordCount(txt), excerpt: txt.slice(0, 300) };
            }
            if (/text\/plain|markdown/.test(ct)) return { title: url.split('/').pop() || E.domainOf(url), site: E.domainOf(url), url: r.finalUrl || url, text: body, words: E.wordCount(body), excerpt: body.slice(0, 300) };
            var info = readable(body, r.finalUrl || url);
            info.url = r.finalUrl || url;
            if (r.truncated) info.truncated = true;
            return info;
        });
    }

    // ─────────────── files ───────────────
    function b64(text) {
        var bytes = new TextEncoder().encode(text), s = '';
        for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(s);
    }
    function download(name, text, mime) {
        var url = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain' }));
        var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
        setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* gone */ } }, 1500);
    }
    /** Text saved through the app's Save dialog (Downloads folder first); a plain download on an older exe. */
    function saveText(name, text, filter) {
        return caps().then(function (c) {
            if (c.saveDialog !== 'deferred') { download(name, text); toast('Saved to Downloads as ' + name, 'ok'); return { ok: true }; }
            return host({ action: 'saveFileAs', fileName: name, base64: b64(text), filter: filter || 'All files (*.*)|*.*', title: 'Save ' + name }, 600000).then(function (d) {
                if (d && d.ok) toast('Saved · ' + (d.path || name), 'ok');
                return d || {};
            });
        }).catch(function (e) { toast('Could not save: ' + e.message, 'err'); return { ok: false }; });
    }
    /** Columns + rows → an Excel-readable .xls (an HTML table), through saveText. */
    function saveExcel(name, columns, rows) {
        var thead = '<tr>' + columns.map(function (c) { return '<th style="background:#0f766e;color:#fff;border:1px solid #999;padding:4px 8px;text-align:left;">' + E.esc(c) + '</th>'; }).join('') + '</tr>';
        var tbody = rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td style="border:1px solid #ccc;padding:3px 8px;mso-number-format:\'\\@\';">' + E.esc(c == null ? '' : String(c)) + '</td>'; }).join('') + '</tr>'; }).join('');
        var wb = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8">' +
            '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Results</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->' +
            '</head><body><table border="1" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt;"><thead>' + thead + '</thead><tbody>' + tbody + '</tbody></table></body></html>';
        return saveText(name, '\ufeff' + wb, 'Excel (*.xls)|*.xls');
    }
    function copy(text, html) {
        try {
            if (html && window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
                return navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]).then(function () { toast('Copied', 'ok'); });
            }
            if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { toast('Copied', 'ok'); });
        } catch (e) { /* fall through */ }
        var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); toast('Copied', 'ok'); } catch (e) { toast('Copy failed', 'err'); }
        document.body.removeChild(ta);
        return Promise.resolve();
    }

    // ─────────────── toasts and dialogs ───────────────
    function toast(msg, kind) {
        var box = document.getElementById('is-toasts');
        if (!box) { box = document.createElement('div'); box.id = 'is-toasts'; document.body.appendChild(box); }
        var el = document.createElement('div'); el.className = 'is-toast ' + (kind || '');
        el.innerHTML = '<i class="fas ' + (kind === 'err' ? 'fa-circle-exclamation' : kind === 'ok' ? 'fa-circle-check' : 'fa-circle-info') + '"></i> ' + E.esc(msg);
        box.appendChild(el);
        setTimeout(function () { el.classList.add('out'); setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 400); }, kind === 'err' ? 6500 : 3500);
    }
    /** {title, html, buttons: [{label, kind, click(close) → false keeps it open}], wide, onOpen(el)} → {el, close} */
    function modal(o) {
        var back = document.createElement('div'); back.className = 'is-modal-back';
        back.innerHTML = '<div class="is-modal' + (o.wide ? ' wide' : '') + '" role="dialog"><div class="is-modal-h"><b>' + E.esc(o.title || '') + '</b><span class="is-modal-x" title="Close">✕</span></div>' +
            '<div class="is-modal-b">' + (o.html || '') + '</div><div class="is-modal-f"></div></div>';
        document.body.appendChild(back);
        var foot = back.querySelector('.is-modal-f');
        function close() { document.removeEventListener('keydown', onKey, true); if (back.parentNode) back.parentNode.removeChild(back); if (o.onClose) o.onClose(); }
        function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
        document.addEventListener('keydown', onKey, true);
        back.querySelector('.is-modal-x').onclick = close;
        back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
        (o.buttons || [{ label: 'Close' }]).forEach(function (b) {
            var btn = document.createElement('button'); btn.className = 'btn' + (b.kind ? ' btn-' + b.kind : ''); btn.innerHTML = b.label;
            btn.onclick = function () { var keep = b.click ? b.click(close, back) : undefined; if (keep !== false) close(); };
            foot.appendChild(btn);
        });
        if (o.onOpen) o.onOpen(back);
        var first = back.querySelector('input,textarea,select'); if (first) setTimeout(function () { first.focus(); }, 30);
        return { el: back, close: close };
    }
    /** Links in rendered Markdown (data-href) open in the user's browser. */
    function wireLinks(el) {
        el.addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('a[data-href]');
            if (!a) return;
            e.preventDefault(); open(a.getAttribute('data-href'));
        });
    }
    function favicon(domain) {
        var d = String(domain || '');
        var letter = (d.replace(/^www\./, '')[0] || '?').toUpperCase();
        var hue = 0; for (var i = 0; i < d.length; i++) hue = (hue * 31 + d.charCodeAt(i)) % 360;
        return '<span class="fav" style="background:hsl(' + hue + ',55%,45%)"><img alt="" loading="lazy" src="https://www.google.com/s2/favicons?sz=32&domain=' + encodeURIComponent(d) + '" onerror="this.remove()">' + E.esc(letter) + '</span>';
    }

    return {
        hosted: hosted, user: user, host: host, caps: caps, get: get, getJson: getJson, exchange: exchange, aiStatus: aiStatus, ask: ask, open: open,
        DB: DB, readable: readable, readUrl: readUrl, saveText: saveText, saveExcel: saveExcel, copy: copy, toast: toast, modal: modal,
        wireLinks: wireLinks, favicon: favicon
    };
})();
