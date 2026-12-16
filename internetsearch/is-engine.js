/*
 * Internet Search — pure engine (no DOM, no host): runs in the page (window.ISE) and in node (tests).
 * Query parsing, URL normalising, merging results from many sources (reciprocal-rank fusion), filters,
 * highlighting, safe Markdown with citations, RSS / DuckDuckGo HTML parsing, text chunking and a BM25 index
 * for the knowledge bases, watch schedules.
 */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ISE = api;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    function reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

    var STOP = {};
    ('a an and are as at be but by for from has have he her his i in is it its of on or our she so that the their them they this to was we were what when where which who why will with you your about into than then there these those can could would should may might not no yes do does did done how also any all each more most other some such only own same too very just over under again once here both few nor off out up down').split(' ').forEach(function (w) { STOP[w] = 1; });

    function fold(s) {
        s = String(s == null ? '' : s).toLowerCase();
        try { s = s.normalize('NFKD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* old engines */ }
        return s;
    }
    function stem(w) {
        if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
        if (w.length > 4 && /(sses|shes|ches|xes)$/.test(w)) return w.slice(0, -2);
        if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
        return w;
    }
    /** Lower-cased word tokens without accents and stop words; numbers kept. */
    function tokenize(s, keepStop) {
        var out = [], m, re = /[a-z0-9]+(?:[.'][a-z0-9]+)*/g, t = fold(s);
        while ((m = re.exec(t))) {
            var w = m[0].replace(/'/g, '');
            if (!keepStop && (STOP[w] || (w.length < 2 && !/\d/.test(w)))) continue;
            out.push(stem(w));
        }
        return out;
    }

    /** "exact phrase", -exclude, site:domain.com, the rest as words. */
    function parseQuery(q) {
        var raw = String(q == null ? '' : q).trim(), phrases = [], exclude = [], sites = [], rest = raw;
        rest = rest.replace(/"([^"]{1,200})"/g, function (_, p) { phrases.push(p.trim()); return ' '; });
        rest = rest.replace(/(^|\s)site:([^\s]+)/gi, function (_, sp, d) { sites.push(domainOf(d) || d.toLowerCase()); return ' '; });
        rest = rest.replace(/(^|\s)-([^\s"]+)/g, function (_, sp, w) { exclude.push(w.toLowerCase()); return ' '; });
        var words = rest.split(/\s+/).filter(Boolean);
        var terms = tokenize(words.concat(phrases).join(' '));
        var text = words.join(' ') + (phrases.length ? ' ' + phrases.map(function (p) { return '"' + p + '"'; }).join(' ') : '');
        return { raw: raw, text: text.trim(), plain: words.concat(phrases).join(' ').trim(), words: words, terms: uniq(terms), phrases: phrases, exclude: exclude, sites: sites };
    }
    function uniq(a) { var s = {}, o = []; (a || []).forEach(function (x) { if (!s[x]) { s[x] = 1; o.push(x); } }); return o; }

    function domainOf(u) {
        var m = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#:]+)/i.exec(String(u || '').trim()) || /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/:?#]|$)/i.exec(String(u || '').trim());
        if (!m) return '';
        return m[1].toLowerCase().replace(/^www\./, '');
    }
    var JUNK_PARAMS = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|ref|ref_src|igshid|_hsenc|_hsmi|oc|ved|usg|si)$/i;
    /** One key per page: no scheme / www / #hash / tracking parameters / trailing slash. */
    function normUrl(u) {
        u = String(u || '').trim();
        var m = /^(?:https?:)?\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(u);
        if (!m) return u.toLowerCase();
        var host = m[1].toLowerCase().replace(/^www\./, '').replace(/:(80|443)$/, ''), path = m[2] || '/', qs = '';
        if (m[3]) {
            var keep = m[3].slice(1).split('&').filter(function (p) { return p && !JUNK_PARAMS.test(p.split('=')[0]); }).sort();
            if (keep.length) qs = '?' + keep.join('&');
        }
        path = path.replace(/\/+$/, '') || '';
        return host + path + qs;
    }

    var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£' };
    function decodeEntities(s) {
        return String(s == null ? '' : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (all, e) {
            if (e[0] === '#') { var n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return isFinite(n) ? String.fromCodePoint(n) : all; } catch (x) { return all; } }
            var k = e.toLowerCase(); return ENT[k] != null ? ENT[k] : all;
        });
    }
    /** Tags out, entities decoded, white space folded. */
    function stripTags(html) {
        return decodeEntities(String(html == null ? '' : html).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    }

    /** A date from ISO / RFC 822 text, epoch seconds or milliseconds → ms, else 0. */
    function toTime(v) {
        if (v == null || v === '') return 0;
        if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
        if (/^\d{9,13}$/.test(String(v))) return toTime(Number(v));
        var t = Date.parse(String(v));
        return isNaN(t) ? 0 : t;
    }
    var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function relTime(v, now) {
        var t = toTime(v); if (!t) return '';
        now = now || Date.now();
        var s = Math.round((now - t) / 1000);
        if (s < 0) s = 0;
        if (s < 90) return 'just now';
        if (s < 3600) return Math.round(s / 60) + ' min ago';
        if (s < 86400) return Math.round(s / 3600) + ' h ago';
        if (s < 86400 * 8) { var d = Math.round(s / 86400); return d + (d === 1 ? ' day ago' : ' days ago'); }
        var x = new Date(t);
        return x.getDate() + ' ' + MON[x.getMonth()] + ' ' + x.getFullYear();
    }
    /** Time-range code → earliest time (ms) or 0. */
    function sinceOf(range, now) {
        now = now || Date.now();
        var map = { h: 3600e3, d: 86400e3, w: 7 * 86400e3, m: 31 * 86400e3, y: 366 * 86400e3 };
        return map[range] ? now - map[range] : 0;
    }

    var TYPES = [
        { key: 'web', label: 'Web', icon: 'fa-globe' },
        { key: 'news', label: 'News', icon: 'fa-newspaper' },
        { key: 'wiki', label: 'Wikipedia', icon: 'fa-book-open' },
        { key: 'code', label: 'Code', icon: 'fa-code' },
        { key: 'qa', label: 'Q&A', icon: 'fa-comments' },
        { key: 'paper', label: 'Papers', icon: 'fa-graduation-cap' },
        { key: 'discussion', label: 'Discussions', icon: 'fa-fire' }
    ];

    /**
     * Merges result lists of several sources: one item per page (normUrl), reciprocal-rank fusion
     * (score += weight / (60 + rank)), a small boost for query words in the title / snippet and for exact phrases,
     * items with an excluded word or outside the asked sites dropped. Keeps every source that found the page.
     */
    function merge(lists, query) {
        var q = typeof query === 'string' ? parseQuery(query) : (query || parseQuery(''));
        var byKey = {}, out = [];
        (lists || []).forEach(function (l) {
            var w = l.weight == null ? 1 : l.weight;
            (l.items || []).forEach(function (it, rank) {
                if (!it || !it.url) return;
                var key = normUrl(it.url);
                var hay = fold((it.title || '') + ' ' + (it.snippet || '') + ' ' + (it.url || ''));
                if (q.exclude.some(function (x) { return hay.indexOf(fold(x)) >= 0; })) return;
                var dom = it.domain || domainOf(it.url);
                if (q.sites.length && !q.sites.some(function (s) { return dom === s || dom.slice(-(s.length + 1)) === '.' + s; })) return;
                var cur = byKey[key];
                if (!cur) {
                    cur = byKey[key] = {
                        id: 'r' + out.length, key: key, url: it.url, title: it.title || it.url, snippet: it.snippet || '', content: it.content || '', type: it.type || 'web',
                        domain: dom, date: it.date || '', time: toTime(it.date), sources: [], meta: {}, image: it.image || '', score: 0, ranks: {}
                    };
                    out.push(cur);
                }
                cur.score += w / (60 + rank);
                if (cur.sources.indexOf(l.source) < 0) cur.sources.push(l.source);
                cur.ranks[l.source] = rank + 1;
                if ((it.snippet || '').length > cur.snippet.length) cur.snippet = it.snippet;
                if ((it.content || '').length > cur.content.length) cur.content = it.content;
                if ((!cur.title || cur.title === cur.url) && it.title) cur.title = it.title;
                if (!cur.time && it.date) { cur.date = it.date; cur.time = toTime(it.date); }
                if (!cur.image && it.image) cur.image = it.image;
                if (cur.type === 'web' && it.type && it.type !== 'web') cur.type = it.type;
                Object.keys(it.meta || {}).forEach(function (k) { if (cur.meta[k] == null) cur.meta[k] = it.meta[k]; });
            });
        });
        out.forEach(function (it) {
            var title = tokenize(it.title), snip = tokenize(it.snippet), hits = 0;
            q.terms.forEach(function (t) { if (title.indexOf(t) >= 0) hits += 2; else if (snip.indexOf(t) >= 0) hits += 1; });
            it.score += hits * 0.0015;
            var hay = fold(it.title + ' ' + it.snippet);
            q.phrases.forEach(function (p) { if (hay.indexOf(fold(p)) >= 0) it.score += 0.004; });
            if (it.sources.length > 1) it.score += 0.002 * (it.sources.length - 1);
        });
        out.sort(function (a, b) { return b.score - a.score; });
        out.forEach(function (it, i) { it.id = 'r' + i; });
        return out;
    }

    /** f: {type, source, since (ms), text, domain} */
    function filterItems(items, f) {
        f = f || {};
        var words = tokenize(f.text || '', true);
        return (items || []).filter(function (it) {
            if (f.type && f.type !== 'all' && it.type !== f.type) return false;
            if (f.source && it.sources.indexOf(f.source) < 0) return false;
            if (f.domain && it.domain !== f.domain) return false;
            if (f.since && (!it.time || it.time < f.since)) return false;
            if (words.length) {
                var hay = tokenize(it.title + ' ' + it.snippet + ' ' + it.domain, true).join(' ');
                if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return false;
            }
            return true;
        });
    }
    function sortItems(items, by) {
        var a = (items || []).slice();
        if (by === 'new') a.sort(function (x, y) { return (y.time || 0) - (x.time || 0) || y.score - x.score; });
        else a.sort(function (x, y) { return y.score - x.score; });
        return a;
    }
    function countBy(items, fn) { var o = {}; (items || []).forEach(function (it) { var k = fn(it); if (Array.isArray(k)) k.forEach(function (x) { o[x] = (o[x] || 0) + 1; }); else if (k) o[k] = (o[k] || 0) + 1; }); return o; }

    /** Escaped text with the query words marked (word starts, accents ignored). */
    function highlight(text, terms) {
        var s = esc(text);
        var words = uniq((terms || []).filter(function (t) { return t && t.length > 1; })).sort(function (a, b) { return b.length - a.length; });
        if (!words.length) return s;
        var re = new RegExp('(^|[^a-z0-9])(' + words.map(reEsc).join('|') + ')', 'gi');
        return s.replace(re, function (all, pre, w) { return pre + '<mark>' + w + '</mark>'; });
    }

    // ─────────────── Markdown (safe: everything escaped first) ───────────────
    function inline(s) {
        var codes = [];
        s = s.replace(/`([^`]+)`/g, function (_, c) { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
        s = esc(s);
        s = s.replace(/\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]+)\)/g, function (_, t, u) { return '<a href="#" data-href="' + u + '" title="' + u + '">' + t + '</a>'; });
        s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, function (_, pre, u) { return pre + '<a href="#" data-href="' + u + '">' + u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60) + '</a>'; });
        s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/__([^_\n]+)__/g, '<b>$1</b>');
        s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<i>$2</i>');
        s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
        s = s.replace(/\[(\d{1,3})\]/g, '<sup class="cite" data-n="$1">$1</sup>');
        s = s.replace(/\[(S\d{1,3})\]/g, '<sup class="kbcite" data-s="$1">$1</sup>');
        s = s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return '<code>' + esc(codes[+i]) + '</code>'; });
        return s;
    }
    function md(text) {
        var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n'), out = [], i = 0;
        function isTableSep(l) { return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l); }
        function cells(l) { l = l.trim().replace(/^\|/, '').replace(/\|$/, ''); return l.split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); }); }
        while (i < lines.length) {
            var l = lines[i];
            if (/^\s*```/.test(l)) {
                var buf = []; i++;
                while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i++; }
                i++; out.push('<pre><code>' + esc(buf.join('\n')) + '</code></pre>'); continue;
            }
            var h = /^(#{1,6})\s+(.*)$/.exec(l);
            if (h) { var lv = Math.min(6, h[1].length + 1); out.push('<h' + lv + '>' + inline(h[2].replace(/\s+#+\s*$/, '')) + '</h' + lv + '>'); i++; continue; }
            if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
            if (/\|/.test(l) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
                var head = cells(l), rows = []; i += 2;
                while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) { rows.push(cells(lines[i])); i++; }
                out.push('<div class="md-table"><table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
                    rows.map(function (r) { return '<tr>' + head.map(function (_, k) { return '<td>' + inline(r[k] || '') + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
                continue;
            }
            if (/^\s*>/.test(l)) {
                var q = [];
                while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
                out.push('<blockquote>' + md(q.join('\n')) + '</blockquote>'); continue;
            }
            if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
                var ordered = /^\s*\d+[.)]/.test(l), items = [];
                while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
                    var item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ''); i++;
                    while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) { item += ' ' + lines[i].trim(); i++; }
                    var task = /^\[( |x|X)\]\s+/.exec(item);
                    items.push(task ? '<li class="task">' + (task[1] === ' ' ? '☐ ' : '☑ ') + inline(item.slice(task[0].length)) + '</li>' : '<li>' + inline(item) + '</li>');
                }
                out.push(ordered ? '<ol>' + items.join('') + '</ol>' : '<ul>' + items.join('') + '</ul>'); continue;
            }
            if (!l.trim()) { i++; continue; }
            var para = [l]; i++;
            while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i]) && !(/\|/.test(lines[i]) && i + 1 < lines.length && isTableSep(lines[i + 1]))) { para.push(lines[i]); i++; }
            out.push('<p>' + inline(para.join('\n')).replace(/\n/g, '<br>') + '</p>');
        }
        return out.join('');
    }
    /** The first Markdown table of a text → {columns, rows}, else null (for Excel export). */
    function firstTable(text) {
        var lines = String(text || '').split(/\r?\n/);
        for (var i = 0; i + 1 < lines.length; i++) {
            if (/\|/.test(lines[i]) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
                var cells = function (l) { return l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim().replace(/\*\*/g, ''); }); };
                var cols = cells(lines[i]), rows = [];
                for (var j = i + 2; j < lines.length && /\|/.test(lines[j]) && lines[j].trim(); j++) rows.push(cells(lines[j]));
                return { columns: cols, rows: rows };
            }
        }
        return null;
    }

    // ─────────────── feeds and result pages (string parsing, works without a DOM) ───────────────
    function tag(xml, name) {
        var m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i').exec(xml);
        return m ? m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim() : '';
    }
    function attr(xml, name, a) {
        var m = new RegExp('<' + name + '\\s[^>]*' + a + '\\s*=\\s*"([^"]*)"', 'i').exec(xml);
        return m ? decodeEntities(m[1]) : '';
    }
    /** RSS 2.0 / Atom → [{title, url, date, snippet, source, sourceUrl}] */
    function parseRss(xml) {
        xml = String(xml || '');
        var items = [], m, re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
        while ((m = re.exec(xml))) {
            var x = m[2];
            var link = tag(x, 'link') || attr(x, 'link', 'href');
            if (!/^https?:/i.test(decodeEntities(link))) link = attr(x, 'link', 'href') || link;
            var title = stripTags(tag(x, 'title'));
            var source = stripTags(tag(x, 'source')), sourceUrl = attr(x, 'source', 'url');
            var desc = stripTags(tag(x, 'description') || tag(x, 'summary') || tag(x, 'content'));
            if (source && title.slice(-(source.length + 3)) === ' - ' + source) title = title.slice(0, -(source.length + 3));
            if (desc && desc.indexOf(title) === 0 && desc.length < title.length + source.length + 6) desc = '';
            items.push({ title: title, url: decodeEntities(link).trim(), date: tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date'), snippet: desc, source: source, sourceUrl: sourceUrl });
        }
        return items.filter(function (it) { return it.url && it.title; });
    }
    /** html.duckduckgo.com result page → [{title, url, snippet}] (the uddg redirect is unwrapped). */
    function parseDdg(html) {
        html = String(html || '');
        var out = [], blocks = html.split(/(?=<div[^>]+class="[^"]*\bresult\b)/i).filter(function (b) { return /^<div/i.test(b); });
        blocks.forEach(function (b) {
            if (/result--ad/i.test(b.slice(0, 200))) return;
            var a = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b) || /<a[^>]+href="([^"]+)"[^>]+class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(b);
            if (!a) return;
            var href = decodeEntities(a[1]), u = /[?&]uddg=([^&]+)/.exec(href);
            if (u) { try { href = decodeURIComponent(u[1]); } catch (e) { /* keep */ } }
            if (/^\/\//.test(href)) href = 'https:' + href;
            if (!/^https?:/i.test(href) || /duckduckgo\.com\/y\.js/.test(href)) return;
            var s = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(a|div|td)>/i.exec(b);
            out.push({ title: stripTags(a[2]), url: href, snippet: s ? stripTags(s[1]) : '' });
        });
        return out;
    }

    // ─────────────── knowledge base text ───────────────
    function wordCount(s) { var m = String(s || '').match(/\S+/g); return m ? m.length : 0; }
    function readMinutes(words) { return Math.max(1, Math.round((words || 0) / 220)); }
    /**
     * Text (with '# heading' lines) → passages of about `size` words, `overlap` words repeated from the previous one,
     * each with the heading it sits under. A paragraph longer than the size is cut by words.
     */
    function chunk(text, opts) {
        opts = opts || {};
        var size = opts.size || 220, overlap = opts.overlap == null ? 40 : opts.overlap;
        var paras = [], buf = [];
        String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
            var t = line.trim();
            if (!t || /^#{1,6}\s+/.test(t)) { if (buf.length) { paras.push(buf.join(' ')); buf = []; } if (t) paras.push(t); }
            else buf.push(t);
        });
        if (buf.length) paras.push(buf.join(' '));
        var out = [], heading = '', cur = [], curHead = '', fresh = 0;
        function flush() {
            if (!fresh) return;
            var words = cur.join(' ').split(/\s+/).filter(Boolean);
            out.push({ seq: out.length, heading: curHead, text: words.join(' '), words: words.length });
            cur = overlap > 0 ? [words.slice(-overlap).join(' ')] : [];
            fresh = 0;
        }
        paras.forEach(function (p) {
            var h = /^#{1,6}\s+(.*)$/.exec(p);
            if (h) { flush(); cur = []; heading = h[1].trim(); curHead = heading; return; }
            var words = p.split(/\s+/).filter(Boolean);
            while (words.length) {
                var room = Math.max(1, size - wordCount(cur.join(' ')));
                var take = words.slice(0, room);
                cur.push(take.join(' ')); fresh += take.length; words = words.slice(take.length);
                if (wordCount(cur.join(' ')) >= size) { flush(); curHead = heading; }
            }
        });
        flush();
        return out;
    }

    /** docs: [{id, text, title?, heading?}] → a BM25 index (title / heading words count twice). */
    function bm25Index(docs) {
        var df = {}, list = [], total = 0;
        (docs || []).forEach(function (d) {
            var toks = tokenize((d.title ? d.title + ' ' + d.title + ' ' : '') + (d.heading ? d.heading + ' ' + d.heading + ' ' : '') + (d.text || ''));
            var tf = {};
            toks.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
            Object.keys(tf).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
            list.push({ id: d.id, tf: tf, len: toks.length || 1 });
            total += toks.length;
        });
        return { N: list.length, avgdl: list.length ? total / list.length : 1, df: df, docs: list };
    }
    /** → [{id, score}] best first; k1 1.2, b 0.75. */
    function bm25Search(index, query, k) {
        if (!index || !index.N) return [];
        var terms = uniq(tokenize(query)), k1 = 1.2, b = 0.75, res = [];
        if (!terms.length) return [];
        index.docs.forEach(function (d) {
            var s = 0;
            terms.forEach(function (t) {
                var f = d.tf[t]; if (!f) return;
                var n = index.df[t] || 0, idf = Math.log(1 + (index.N - n + 0.5) / (n + 0.5));
                s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / index.avgdl));
            });
            if (s > 0) res.push({ id: d.id, score: s });
        });
        res.sort(function (a, b2) { return b2.score - a.score; });
        return res.slice(0, k || 8);
    }
    /** The part of a passage with the most query words, about `len` characters. */
    function bestWindow(text, terms, len) {
        text = String(text || ''); len = len || 280;
        if (text.length <= len) return text;
        var words = text.split(/\s+/), best = 0, bestAt = 0, want = (terms || []);
        var toks = words.map(function (w) { return tokenize(w)[0] || ''; });
        var per = Math.max(10, Math.round(len / 6));
        for (var i = 0; i < words.length; i += 4) {
            var hits = 0;
            for (var j = i; j < Math.min(words.length, i + per); j++) if (want.indexOf(toks[j]) >= 0) hits++;
            if (hits > best) { best = hits; bestAt = i; }
        }
        var piece = words.slice(bestAt, bestAt + per).join(' ');
        return (bestAt > 0 ? '… ' : '') + piece + (bestAt + per < words.length ? ' …' : '');
    }

    // ─────────────── watch agents ───────────────
    /** agent: {watch_every (minutes, 0 = off), watch_last (ISO / ms)} → due now? */
    function watchDue(agent, now) {
        var every = Number(agent && agent.watch_every) || 0;
        if (every <= 0 || !String(agent.watch_q || '').trim()) return false;
        var last = toTime(agent.watch_last);
        return !last || (now || Date.now()) - last >= every * 60000;
    }
    /** Items whose page is not in `seen` (normUrl keys). */
    function newItems(items, seen) {
        var s = seen || {};
        return (items || []).filter(function (it) { return it && it.url && !s[normUrl(it.url)]; });
    }


    // ─────────────── markets (Yahoo Finance chart answers) ───────────────
    /** 'open' | 'pre' | 'post' | 'closed' from the chart's currentTradingPeriod. */
    function marketState(meta, now) {
        var p = meta && meta.currentTradingPeriod, t = Math.floor((now || Date.now()) / 1000);
        if (!p || !p.regular) return '';
        if (t >= p.regular.start && t < p.regular.end) return 'open';
        if (p.pre && t >= p.pre.start && t < p.pre.end) return 'pre';
        if (p.post && t >= p.post.start && t < p.post.end) return 'post';
        return 'closed';
    }
    /** /v8/finance/chart answer → {symbol, name, price, prev, change, pct, points [{t, v}], dayHigh, dayLow, w52h, w52l, …}. */
    function parseChart(j, now) {
        var r = j && j.chart && j.chart.result && j.chart.result[0];
        if (!r) { var err = j && j.chart && j.chart.error; throw new Error(err ? (err.description || err.code) : 'No price data.'); }
        var m = r.meta || {}, ts = r.timestamp || [], q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {}, close = q.close || [];
        var pts = [];
        for (var i = 0; i < ts.length; i++) if (close[i] != null && isFinite(close[i])) pts.push({ t: ts[i] * 1000, v: close[i] });
        var price = m.regularMarketPrice != null ? m.regularMarketPrice : (pts.length ? pts[pts.length - 1].v : null);
        var prev = m.previousClose != null ? m.previousClose : (m.range === '1d' || !m.range ? m.chartPreviousClose : null);
        var change = price != null && prev ? price - prev : null;
        var first = m.chartPreviousClose != null ? m.chartPreviousClose : (pts.length ? pts[0].v : null);
        return {
            symbol: m.symbol || '', name: m.longName || m.shortName || m.symbol || '', short: m.shortName || m.symbol || '', currency: m.currency || '', exchange: m.fullExchangeName || m.exchangeName || '',
            type: m.instrumentType || '', price: price, prev: prev, change: change, pct: change != null && prev ? change / prev * 100 : null,
            dayHigh: m.regularMarketDayHigh, dayLow: m.regularMarketDayLow, w52h: m.fiftyTwoWeekHigh, w52l: m.fiftyTwoWeekLow, volume: m.regularMarketVolume,
            time: m.regularMarketTime ? m.regularMarketTime * 1000 : (pts.length ? pts[pts.length - 1].t : 0), state: marketState(m, now), range: m.range || '',
            rangeFirst: first, rangeChange: price != null && first ? price - first : null, rangePct: price != null && first ? (price - first) / first * 100 : null,
            hint: m.priceHint == null ? 2 : m.priceHint, points: pts
        };
    }
    function fmtNum(v, dec) {
        if (v == null || !isFinite(v)) return '—';
        dec = dec == null ? 2 : dec;
        var s = Math.abs(v).toFixed(dec).split('.'), int = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return (v < 0 ? '−' : '') + int + (s[1] ? '.' + s[1] : '');
    }
    function fmtSigned(v, dec, suffix) { if (v == null || !isFinite(v)) return '—'; return (v > 0 ? '+' : v < 0 ? '−' : '') + fmtNum(Math.abs(v), dec) + (suffix || ''); }
    function fmtBig(v) {
        if (v == null || !isFinite(v)) return '—';
        var a = Math.abs(v);
        return a >= 1e12 ? fmtNum(v / 1e12, 2) + 'T' : a >= 1e9 ? fmtNum(v / 1e9, 2) + 'B' : a >= 1e6 ? fmtNum(v / 1e6, 2) + 'M' : a >= 1e3 ? fmtNum(v / 1e3, 1) + 'K' : fmtNum(v, 0);
    }
    /** SVG path of the points in a w × h box (pad px inside) + the y of a reference value (e.g. the previous close). */
    function sparkPath(points, w, h, pad, ref) {
        pad = pad == null ? 2 : pad;
        if (!points || points.length < 2) return { d: '', refY: null, min: null, max: null };
        var min = Infinity, max = -Infinity;
        points.forEach(function (p) { if (p.v < min) min = p.v; if (p.v > max) max = p.v; });
        if (ref != null && isFinite(ref)) { if (ref < min) min = ref; if (ref > max) max = ref; }
        if (max === min) { max += 1; min -= 1; }
        var t0 = points[0].t, t1 = points[points.length - 1].t, span = t1 - t0 || 1;
        function x(t) { return pad + (t - t0) / span * (w - 2 * pad); }
        function y(v) { return pad + (1 - (v - min) / (max - min)) * (h - 2 * pad); }
        var d = points.map(function (p, i) { return (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join(' ');
        return { d: d, refY: ref != null && isFinite(ref) ? y(ref) : null, min: min, max: max, x: x, y: y };
    }
    /**
     * A price alert {above, below, firedAbove, firedBelow} against the latest price → {alert (flags updated), hit: 'above' | 'below' | ''}.
     * Fires once per crossing; re-arms when the price goes back to the other side.
     */
    function alertCheck(alert, price) {
        var a = Object.assign({}, alert || {}), hit = '';
        if (price == null || !isFinite(price)) return { alert: a, hit: '' };
        var up = parseFloat(a.above), dn = parseFloat(a.below);
        if (isFinite(up)) { if (price >= up && !a.firedAbove) { a.firedAbove = true; hit = 'above'; } else if (price < up) a.firedAbove = false; }
        if (isFinite(dn)) { if (price <= dn && !a.firedBelow) { a.firedBelow = true; hit = hit || 'below'; } else if (price > dn) a.firedBelow = false; }
        return { alert: a, hit: hit };
    }
    /** Quotes → a plain-text table the AI can quote exactly. */
    function quotesText(list) {
        return (list || []).filter(function (q) { return q && q.price != null; }).map(function (q) {
            return q.name + ' (' + q.symbol + '): ' + fmtNum(q.price, q.hint) + ' ' + (q.currency || '') + ', ' + fmtSigned(q.change, q.hint) + ' (' + fmtSigned(q.pct, 2, '%') + ') vs previous close ' + fmtNum(q.prev, q.hint) +
                (q.dayLow != null ? ', day range ' + fmtNum(q.dayLow, q.hint) + '–' + fmtNum(q.dayHigh, q.hint) : '') + (q.w52l != null ? ', 52-week range ' + fmtNum(q.w52l, q.hint) + '–' + fmtNum(q.w52h, q.hint) : '') +
                (q.state ? ', market ' + q.state : '') + (q.time ? ', as of ' + new Date(q.time).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
        }).join('\n');
    }

    function uid(prefix) { return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
    function csvCell(v) { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    function toCsv(columns, rows) { return [columns.map(csvCell).join(',')].concat((rows || []).map(function (r) { return r.map(csvCell).join(','); })).join('\r\n'); }
    function slug(s, max) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max || 40) || 'search'; }

    // ─────────────── the NSE and BSE websites (a second source when Yahoo has no prices for a stock) ───────────────
    var MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    /** A date as the exchanges write it → ms at 11:30 IST that day (never the day before or after in India), or null.
     *  '2026-12-16', '2026-12-16T00:00:00', '16-Dec-2026', '16-12-2026', '16/12/2026', 'Wed Dec 16 2026 00:00:00', 'Dec 16 2026'. */
    function exDay(v) {
        if (v == null || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var s = String(v).trim(), m, y, mo, d;
        if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; }
        else if ((m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[A-Za-z]*[-\/ ,]+(\d{4})/))) { y = +m[3]; mo = MON[m[2].toLowerCase()]; d = +m[1]; }
        else if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/))) { y = +m[3]; mo = +m[2] - 1; d = +m[1]; }
        else if ((m = s.match(/(?:^|\s)([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/))) { y = +m[3]; mo = MON[m[1].toLowerCase()]; d = +m[2]; }
        else return null;
        if (mo == null || !(mo >= 0 && mo <= 11) || !(d >= 1 && d <= 31) || !(y > 1980 && y < 2200)) return null;
        return Date.UTC(y, mo, d, 6, 0);
    }
    /** '1,234.50' / ' 1234.5 ' / 1234.5 → 1234.5; '-', '' → null. */
    function exNum(v) {
        if (v == null) return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var n = parseFloat(String(v).replace(/[,\s₹]/g, ''));
        return isFinite(n) ? n : null;
    }
    function exDmy(ms) { var d = new Date(ms + 19800000); return ('0' + d.getUTCDate()).slice(-2) + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + d.getUTCFullYear(); }
    /** from … to (ms) in windows of at most `maxDays` (the NSE history answers about a year at a time) → [{from, to}] as dd-mm-yyyy, oldest first. */
    function exChunks(fromMs, toMs, maxDays) {
        var out = [], step = (maxDays || 360) * 86400000, a = fromMs;
        while (a <= toMs && out.length < 20) { var b = Math.min(toMs, a + step - 86400000); out.push({ from: exDmy(a), to: exDmy(b) }); a = b + 86400000; }
        return out;
    }
    function exFirst(o, keys) { for (var i = 0; i < keys.length; i++) { var v = o[keys[i]]; if (v != null && v !== '' && v !== '-') return v; } return null; }
    function exJson(j) { if (typeof j === 'string') { try { return JSON.parse(j); } catch (e) { return null; } } return j; }
    /** points [{t, v}] → oldest first, one per day (the last wins), positive closes only. */
    function exPoints(list) {
        var m = {};
        list.forEach(function (p) { if (p && p.t != null && p.v != null && p.v > 0) m[Math.floor((p.t + 19800000) / 86400000)] = p; });
        return Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return m[k]; });
    }
    /** NSE /api/search/autocomplete → listed shares [{code, name, isin, ex: 'NSE', sym: CODE.NS, src: 'NSE'}] (mutual funds, indices, derivatives left out). */
    function nseHits(j) {
        j = exJson(j); if (!j) return [];
        var list = Array.isArray(j) ? j : (j.symbols || j.data || []), out = [], seen = {};
        list.forEach(function (x) {
            if (!x || typeof x !== 'object') return;
            var code = String(x.symbol || x.Symbol || '').trim().toUpperCase();
            var type = String(x.result_sub_type || x.result_type || x.type || '').toLowerCase();
            if (!code || seen[code] || /^[^A-Z0-9]/.test(code) || /mf|mutual|index|deriv|fno|future|option|bond|etf/.test(type)) return;
            if (x.result_type && !/symbol|equity/.test(String(x.result_type).toLowerCase())) return;
            seen[code] = 1;
            out.push({ code: code, name: decodeEntities(String(x.symbol_info || x.companyName || x.name || code)).trim(), isin: x.isin || x.ISIN || '', ex: 'NSE', sym: code + '.NS', src: 'NSE' });
        });
        return out;
    }
    /** NSE /api/quote-equity → {code, name, isin, series, listed (ms), price, prev}. */
    function nseQuote(j) {
        j = exJson(j); if (!j || typeof j !== 'object') return null;
        var info = j.info || {}, meta = j.metadata || {}, pi = j.priceInfo || {};
        var series = meta.series || (Array.isArray(info.activeSeries) ? info.activeSeries[0] : '') || '';
        return { code: String(info.symbol || meta.symbol || '').toUpperCase(), name: info.companyName || '', isin: info.isin || meta.isin || '', series: String(series || '').toUpperCase(),
            listed: exDay(meta.listingDate || info.listingDate), price: exNum(pi.lastPrice != null ? pi.lastPrice : pi.close), prev: exNum(pi.previousClose) };
    }
    /** NSE /api/historical/cm/equity (or historicalOR) → daily closes [{t, v}], oldest first. */
    function nseHistory(j) {
        j = exJson(j); if (!j) return [];
        var list = Array.isArray(j) ? j : (j.data || j.Data || []), pts = [];
        (Array.isArray(list) ? list : []).forEach(function (x) {
            if (!x || typeof x !== 'object') return;
            var t = exDay(exFirst(x, ['CH_TIMESTAMP', 'mTIMESTAMP', 'TIMESTAMP', 'Date', 'date', 'DATE1', 'TRADE_DATE']));
            var v = exNum(exFirst(x, ['CH_CLOSING_PRICE', 'CLOSE_PRICE', 'close', 'Close', 'closePrice', 'CLOSE', 'CH_LAST_TRADED_PRICE']));
            if (t != null && v != null) pts.push({ t: t, v: v });
        });
        return exPoints(pts);
    }
    /** BSE getQouteSearch.aspx (an HTML list of links …/stock-share-price/<name>/<code>/<scrip code>/) → [{code, sc, name, isin, ex: 'BSE', sym: CODE.BO, src: 'BSE'}]. */
    function bseHits(html) {
        var out = [], seen = {}, re = /<a\b[^>]*href\s*=\s*["']([^"']*stock-share-price\/([^\/"']+)\/([^\/"']+)\/(\d{5,6})\/?)["'][^>]*>([\s\S]*?)<\/a>/gi, m;
        while ((m = re.exec(String(html || '')))) {
            var sc = m[4], code = decodeURIComponent(m[3]).toUpperCase().replace(/[^A-Z0-9&\-]/g, '');
            if (seen[sc]) continue;
            var inner = m[5], isin = (inner.match(/\bIN[A-Z0-9]{10}\b/) || [''])[0];
            var parts = inner.split(/<br\s*\/?>/i), name = stripTags(decodeEntities(parts.length > 1 ? parts.slice(1).join(' ') : '')).replace(/\s+/g, ' ').trim();
            if (!name) name = m[2].replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
            seen[sc] = 1;
            out.push({ code: code || sc, sc: sc, name: name, isin: isin, ex: 'BSE', sym: (code || sc) + '.BO', src: 'BSE' });
        }
        return out;
    }
    /** BSE StockReachGraph (Data = a JSON text of [{dttm, vale1}]) → daily closes [{t, v}], oldest first. */
    function bseHistory(j) {
        j = exJson(j); if (!j) return [];
        var list = Array.isArray(j) ? j : exJson(j.Data != null ? j.Data : j.data);
        if (!Array.isArray(list)) return [];
        var pts = [];
        list.forEach(function (x) {
            if (!x || typeof x !== 'object') return;
            var t = exDay(exFirst(x, ['dttm', 'Date', 'date', 'DT_TM'])), v = exNum(exFirst(x, ['vale1', 'close', 'Close', 'value', 'Value']));
            if (t != null && v != null) pts.push({ t: t, v: v });
        });
        return exPoints(pts);
    }
    /** BSE getScripHeaderData → {name, price, prev}. */
    function bseQuote(j) {
        j = exJson(j); if (!j || typeof j !== 'object') return null;
        var h = j.Header || {}, c = j.CurrRate || {};
        return { name: (j.Cmpname && (j.Cmpname.FullN || j.Cmpname.ShortN)) || h.ScripName || '', price: exNum(c.LTP != null ? c.LTP : h.LTP), prev: exNum(h.PrevClose) };
    }
    /** Did an exchange website refuse us (its firewall page, a login wall) rather than answer? */
    function exRefused(status, body) { return status === 401 || status === 403 || /<title>\s*Access Denied/i.test(String(body || '').slice(0, 600)); }

    return {
        exDay: exDay, exNum: exNum, exChunks: exChunks, nseHits: nseHits, nseQuote: nseQuote, nseHistory: nseHistory, bseHits: bseHits, bseHistory: bseHistory, bseQuote: bseQuote, exRefused: exRefused,
        esc: esc, fold: fold, tokenize: tokenize, parseQuery: parseQuery, domainOf: domainOf, normUrl: normUrl,
        decodeEntities: decodeEntities, stripTags: stripTags, toTime: toTime, relTime: relTime, sinceOf: sinceOf,
        TYPES: TYPES, merge: merge, filterItems: filterItems, sortItems: sortItems, countBy: countBy, highlight: highlight,
        md: md, inline: inline, firstTable: firstTable, parseRss: parseRss, parseDdg: parseDdg,
        wordCount: wordCount, readMinutes: readMinutes, chunk: chunk, bm25Index: bm25Index, bm25Search: bm25Search, bestWindow: bestWindow,
        watchDue: watchDue, newItems: newItems, marketState: marketState, parseChart: parseChart, fmtNum: fmtNum, fmtSigned: fmtSigned, fmtBig: fmtBig, sparkPath: sparkPath, alertCheck: alertCheck, quotesText: quotesText, uid: uid, csvCell: csvCell, toCsv: toCsv, slug: slug, uniq: uniq
    };
});
