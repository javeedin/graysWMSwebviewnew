/*
 * Internet Search — "Search anything" (window.ISS): one box, many sources at once (Bing, DuckDuckGo, Google via
 * SerpApi when a key is saved, Google News, Wikipedia, Hacker News, GitHub, Stack Overflow, OpenAlex papers), merged
 * into one ranked list (is-engine merge), an AI answer with numbered citations (Claude web search through the host,
 * or a cheap summary of the results), a knowledge panel, a reader, and every result ready to go into a knowledge base
 * or to become a watch agent. Each search opens its own tab (IS.newResultTab).
 */
var ISS = (function () {
    'use strict';
    var E = window.ISE, C = window.ISC;
    var esc = E.esc;

    var REGIONS = [
        { k: '', label: 'Anywhere', ddg: 'wt-wt', bing: 'en-US', gn: ['en-US', 'US', 'US:en'], wiki: 'en' },
        { k: 'IN', label: 'India', ddg: 'in-en', bing: 'en-IN', gn: ['en-IN', 'IN', 'IN:en'], wiki: 'en' },
        { k: 'AE', label: 'UAE', ddg: 'xa-en', bing: 'en-AE', gn: ['en-AE', 'AE', 'AE:en'], wiki: 'en' },
        { k: 'SA', label: 'Saudi Arabia', ddg: 'xa-en', bing: 'en-SA', gn: ['en-SA', 'SA', 'SA:en'], wiki: 'en' },
        { k: 'MU', label: 'Mauritius', ddg: 'wt-wt', bing: 'en-US', gn: ['en-US', 'US', 'US:en'], wiki: 'en', extra: 'Mauritius' },
        { k: 'GB', label: 'United Kingdom', ddg: 'uk-en', bing: 'en-GB', gn: ['en-GB', 'GB', 'GB:en'], wiki: 'en' },
        { k: 'US', label: 'United States', ddg: 'us-en', bing: 'en-US', gn: ['en-US', 'US', 'US:en'], wiki: 'en' },
        { k: 'SG', label: 'Singapore', ddg: 'sg-en', bing: 'en-SG', gn: ['en-SG', 'SG', 'SG:en'], wiki: 'en' },
        { k: 'AU', label: 'Australia', ddg: 'au-en', bing: 'en-AU', gn: ['en-AU', 'AU', 'AU:en'], wiki: 'en' },
        { k: 'ZA', label: 'South Africa', ddg: 'za-en', bing: 'en-ZA', gn: ['en-ZA', 'ZA', 'ZA:en'], wiki: 'en' }
    ];
    var TIMES = [{ k: '', label: 'Any time' }, { k: 'd', label: 'Past day' }, { k: 'w', label: 'Past week' }, { k: 'm', label: 'Past month' }, { k: 'y', label: 'Past year' }];
    var AIMODES = [
        { k: 'summary', label: 'Quick AI answer', hint: 'A fast Claude model answers from the results found here — a few seconds' },
        { k: 'research', label: 'AI web research', hint: 'Claude runs its own web searches and answers with citations — 10 to 40 seconds' },
        { k: 'deep', label: 'AI deep research', hint: 'More searches, and Claude reads the most useful pages in full — slower, costs more' },
        { k: 'off', label: 'No AI', hint: 'Only the search results' }
    ];
    function region(k) { for (var i = 0; i < REGIONS.length; i++) if (REGIONS[i].k === k) return REGIONS[i]; return REGIONS[0]; }
    function serpKey() { try { var s = JSON.parse(localStorage.getItem('is_settings_v1') || 'null'); return (s && s.keys && s.keys.serpapi) || ''; } catch (e) { return ''; } }
    function enc(s) { return encodeURIComponent(s); }
    var P = window.ISP || { has: function () { return false; }, isOn: function () { return true; }, ready: function () { return Promise.resolve(); } };
    /** One search through a connected search API (the app adds the key). Google-backed ones get the query with its operators. */
    function apiRun(id, q, o) {
        var text = id === 'tavily' ? q.text : q.raw;
        return P.search(id, text, { kind: 'web', country: o.region || '', time: o.time || '', num: 10 }).then(function (d) {
            var items = (d.items || []).map(function (x) {
                return { url: x.url, title: x.title, snippet: x.snippet || '', content: x.content || '', date: x.date || '', type: x.type === 'news' ? 'news' : 'web', image: x.image || '', meta: x.source ? { publisher: x.source } : {} };
            });
            if (d.quick && d.quick.text) { items.quick = d.quick.text; items.quickUrl = d.quick.url || ''; }
            if (d.kg) items.kg = d.kg;
            if (d.related && d.related.length) items.related = d.related;
            return items;
        });
    }
    /** Can this source run here? API sources need their key (SerpApi: in the app's vault, or the old page key). */
    function avail(s) { return !s.api ? true : P.has(s.api) || (s.key === 'serp' && !!serpKey()); }
    /** Is it switched on? API sources: the Search APIs setting; the others: the launcher chips. */
    function srcOn(s, o) { return s.api ? avail(s) && P.isOn(s.api) : o.sources.indexOf(s.key) >= 0; }

    // ─────────────── sources ───────────────
    var SOURCES = [
        {
            key: 'bing', label: 'Bing', icon: 'fa-b', type: 'web', on: true, weight: 1,
            run: function (q, o) {
                var r = region(o.region), f = { d: 'ez1', w: 'ez2', m: 'ez3' }[o.time];
                var url = 'https://www.bing.com/search?format=rss&count=20&setlang=en&mkt=' + r.bing + '&q=' + enc(q.text + (r.extra && !/mauritius/i.test(q.text) ? ' ' + r.extra : '')) + (f ? '&filters=' + enc('ex1:"' + f + '"') : '');
                return C.get(url).then(function (res) {
                    if (!res.ok) throw new Error(res.error);
                    return E.parseRss(res.body).map(function (it) { return { url: it.url, title: it.title, snippet: it.snippet, date: it.date, type: 'web' }; });
                });
            }
        },
        {
            key: 'ddg', label: 'DuckDuckGo', icon: 'fa-shield-halved', type: 'web', on: true, weight: 1,
            run: function (q, o) {
                var r = region(o.region);
                var url = 'https://html.duckduckgo.com/html/?q=' + enc(q.text + (r.extra && !/mauritius/i.test(q.text) ? ' ' + r.extra : '')) + '&kl=' + r.ddg + (o.time && o.time !== 'h' ? '&df=' + o.time : '');
                return C.get(url).then(function (res) {
                    if (!res.ok) throw new Error(res.error);
                    var items = E.parseDdg(res.body);
                    if (!items.length && /anomaly|captcha|challenge/i.test(res.body)) throw new Error('DuckDuckGo asked for a check — try again later');
                    return items.map(function (it) { return { url: it.url, title: it.title, snippet: it.snippet, type: 'web' }; });
                });
            }
        },
        { key: 'serper', label: 'Google (Serper)', icon: 'fa-bolt', type: 'web', weight: 1.2, api: 'serper', run: function (q, o) { return apiRun('serper', q, o); } },
        { key: 'brave', label: 'Brave', icon: 'fa-shield', type: 'web', weight: 1.1, api: 'brave', run: function (q, o) { return apiRun('brave', q, o); } },
        { key: 'tavily', label: 'Tavily', icon: 'fa-wand-magic-sparkles', type: 'web', weight: 1.1, api: 'tavily', rich: true, run: function (q, o) { return apiRun('tavily', q, o); } },
        {
            key: 'serp', label: 'Google (SerpApi)', icon: 'fa-g', type: 'web', on: true, weight: 1.15, api: 'serpapi',
            run: function (q, o) {
                if (P.has('serpapi')) return apiRun('serpapi', q, o);
                var key = serpKey();
                if (!key) throw new Error('no key');
                var r = region(o.region), tbs = { d: 'qdr:d', w: 'qdr:w', m: 'qdr:m', y: 'qdr:y' }[o.time];
                var url = 'https://serpapi.com/search.json?engine=google&hl=en&num=10&q=' + enc(q.text) + (r.k ? '&gl=' + r.k.toLowerCase() : '') + (tbs ? '&tbs=' + tbs : '') + '&api_key=' + enc(key);
                return C.getJson(url).then(function (j) {
                    if (j.error) throw new Error(j.error);
                    var items = (j.organic_results || []).map(function (x) { return { url: x.link, title: x.title, snippet: x.snippet || '', date: x.date || '', type: 'web', meta: x.rich_snippet ? { rich: 1 } : {} }; });
                    (j.top_stories || j.news_results || []).forEach(function (x) { items.push({ url: x.link, title: x.title, snippet: x.snippet || x.source || '', date: x.date || '', type: 'news' }); });
                    var ab = j.answer_box || {};
                    items.quick = ab.answer || ab.snippet || (ab.list && ab.list.join('; ')) || '';
                    items.quickUrl = ab.link || '';
                    return items;
                });
            }
        },
        {
            key: 'news', label: 'Google News', icon: 'fa-newspaper', type: 'news', on: true, weight: 0.9,
            run: function (q, o) {
                var r = region(o.region), when = { h: ' when:1h', d: ' when:1d', w: ' when:7d', m: ' when:30d', y: ' when:365d' }[o.time] || '';
                var url = 'https://news.google.com/rss/search?q=' + enc(q.text + (r.extra && !/mauritius/i.test(q.text) ? ' ' + r.extra : '') + when) + '&hl=' + r.gn[0] + '&gl=' + r.gn[1] + '&ceid=' + enc(r.gn[2]);
                return C.get(url).then(function (res) {
                    if (!res.ok) throw new Error(res.error);
                    return E.parseRss(res.body).slice(0, 25).map(function (it) {
                        return { url: it.url, title: it.title, snippet: it.snippet && it.snippet !== it.title ? it.snippet : '', date: it.date, type: 'news', domain: E.domainOf(it.sourceUrl) || E.domainOf(it.url), meta: { publisher: it.source } };
                    });
                });
            }
        },
        {
            key: 'yahoo', label: 'Yahoo Finance', icon: 'fa-yahoo', brand: 1, type: 'news', on: true, weight: 0.85,
            run: function (q) {
                return C.getJson('https://query2.finance.yahoo.com/v1/finance/search?quotesCount=0&listsCount=0&newsCount=12&q=' + enc(q.plain || q.text), { timeoutS: 10 }).then(function (j) {
                    return (j.news || []).filter(function (n) { return n.link && n.title; }).map(function (n) {
                        return { url: n.link, title: n.title, snippet: (n.relatedTickers && n.relatedTickers.length ? 'Tickers: ' + n.relatedTickers.slice(0, 6).join(', ') : ''), date: n.providerPublishTime, type: 'news', image: n.thumbnail && n.thumbnail.resolutions && n.thumbnail.resolutions[0] ? n.thumbnail.resolutions[0].url : '', meta: { publisher: n.publisher } };
                    });
                });
            }
        },
        {
            key: 'wiki', label: 'Wikipedia', icon: 'fa-wikipedia-w', brand: 1, type: 'wiki', on: true, weight: 0.8,
            run: function (q, o) {
                var lang = region(o.region).wiki || 'en';
                return C.getJson('https://' + lang + '.wikipedia.org/w/rest.php/v1/search/page?limit=6&q=' + enc(q.plain || q.text)).then(function (j) {
                    var items = (j.pages || []).map(function (p) {
                        return { url: 'https://' + lang + '.wikipedia.org/wiki/' + enc(p.key), title: p.title, snippet: E.stripTags(p.excerpt || '') + (p.description ? ' — ' + p.description : ''), type: 'wiki', image: p.thumbnail && p.thumbnail.url ? (/^\/\//.test(p.thumbnail.url) ? 'https:' + p.thumbnail.url : p.thumbnail.url) : '', meta: { wikiKey: p.key, lang: lang, description: p.description || '' } };
                    });
                    return items;
                });
            }
        },
        {
            key: 'hn', label: 'Hacker News', icon: 'fa-hacker-news', brand: 1, type: 'discussion', on: false, weight: 0.6,
            run: function (q, o) {
                var since = E.sinceOf(o.time);
                return C.getJson('https://hn.algolia.com/api/v1/search?hitsPerPage=10&query=' + enc(q.plain || q.text) + (since ? '&numericFilters=' + enc('created_at_i>' + Math.floor(since / 1000)) : '')).then(function (j) {
                    return (j.hits || []).filter(function (h) { return h.title || h.story_title; }).map(function (h) {
                        var disc = 'https://news.ycombinator.com/item?id=' + h.objectID;
                        return { url: h.url || disc, title: h.title || h.story_title, snippet: E.stripTags(h.story_text || h.comment_text || '').slice(0, 300) || ('Discussion on Hacker News · ' + (h.num_comments || 0) + ' comments'), date: h.created_at, type: 'discussion', meta: { points: h.points, comments: h.num_comments, discussion: disc } };
                    });
                });
            }
        },
        {
            key: 'github', label: 'GitHub', icon: 'fa-github', brand: 1, type: 'code', on: false, weight: 0.6,
            run: function (q) {
                return C.getJson('https://api.github.com/search/repositories?per_page=8&q=' + enc(q.plain || q.text), { accept: 'application/vnd.github+json' }).then(function (j) {
                    if (j.message && !j.items) throw new Error(j.message);
                    return (j.items || []).map(function (r) { return { url: r.html_url, title: r.full_name, snippet: r.description || '', date: r.pushed_at || r.updated_at, type: 'code', meta: { stars: r.stargazers_count, language: r.language } }; });
                });
            }
        },
        {
            key: 'stack', label: 'Stack Overflow', icon: 'fa-stack-overflow', brand: 1, type: 'qa', on: false, weight: 0.6,
            run: function (q) {
                return C.getJson('https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&pagesize=8&site=stackoverflow&filter=withbody&q=' + enc(q.plain || q.text)).then(function (j) {
                    if (j.error_message) throw new Error(j.error_message);
                    return (j.items || []).map(function (x) { return { url: x.link, title: E.decodeEntities(x.title), snippet: E.stripTags(x.body || '').slice(0, 320), date: x.creation_date, type: 'qa', meta: { score: x.score, answers: x.answer_count, answered: x.is_answered, tags: (x.tags || []).slice(0, 4).join(', ') } }; });
                });
            }
        },
        {
            key: 'papers', label: 'Research papers', icon: 'fa-graduation-cap', type: 'paper', on: false, weight: 0.6,
            run: function (q, o) {
                var since = E.sinceOf(o.time), f = since ? '&filter=from_publication_date:' + new Date(since).toISOString().slice(0, 10) : '';
                return C.getJson('https://api.openalex.org/works?per-page=8&search=' + enc(q.plain || q.text) + f).then(function (j) {
                    return (j.results || []).map(function (w) {
                        var abs = '';
                        if (w.abstract_inverted_index) {
                            var pos = []; Object.keys(w.abstract_inverted_index).forEach(function (word) { w.abstract_inverted_index[word].forEach(function (i) { pos[i] = word; }); });
                            abs = pos.join(' ').slice(0, 360);
                        }
                        var url = (w.primary_location && w.primary_location.landing_page_url) || w.doi || w.id;
                        var authors = (w.authorships || []).slice(0, 3).map(function (a) { return a.author && a.author.display_name; }).filter(Boolean).join(', ');
                        return { url: url, title: w.display_name || w.title, snippet: abs || authors, date: w.publication_date, type: 'paper', meta: { year: w.publication_year, cited: w.cited_by_count, authors: authors } };
                    });
                });
            }
        }
    ];
    function source(k) { for (var i = 0; i < SOURCES.length; i++) if (SOURCES[i].key === k) return SOURCES[i]; return null; }
    function srcIcon(s) { return '<i class="' + (s.brand || /^fa-(g|b)$/.test(s.icon) ? 'fab ' : 'fas ') + s.icon + '"></i>'; }

    // ─────────────── options and recent searches ───────────────
    var OPTS_KEY = 'is.search.opts', RECENT_KEY = 'is.search.recent';
    function opts() {
        var d = { region: '', time: '', ai: 'summary', sources: SOURCES.filter(function (s) { return s.on; }).map(function (s) { return s.key; }) };
        try { var o = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null'); if (o) Object.assign(d, o); } catch (e) { /* defaults */ }
        return d;
    }
    function saveOpts(o) { try { localStorage.setItem(OPTS_KEY, JSON.stringify(o)); } catch (e) { /* full */ } }
    function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') || []; } catch (e) { return []; } }
    function remember(q) {
        var r = recent().filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); });
        r.unshift(q); try { localStorage.setItem(RECENT_KEY, JSON.stringify(r.slice(0, 14))); } catch (e) { /* full */ }
    }

    var EXAMPLES = ['Sensex Nifty today', 'Reliance Industries share news', 'RBI policy rate decision', 'gold price outlook this week',
        'best electric cars 2026', 'how does GST input credit work', '"pick to light" vs "voice picking"', 'site:reuters.com India markets'];

    // ─────────────── launcher ───────────────
    var launcherEl = null, acT = null, acSeq = 0;
    function mountLauncher(el) {
        launcherEl = el;
        var o = opts();
        el.innerHTML =
            '<div class="sa-hero">' +
            '<div class="sa-title"><i class="fas fa-magnifying-glass-chart"></i> Search anything</div>' +
            '<div class="sa-sub">Anything — the web, news, finance, Wikipedia, code, Q&amp;A and research papers at once. Results appear in a second or two; the AI answer follows with its sources. Keep what you find in a knowledge base and let agents watch for more.</div>' +
            '<div class="sa-box"><i class="fas fa-magnifying-glass"></i><input type="text" id="sa-q" autocomplete="off" placeholder="Search anything…  e.g. bse stock, &quot;exact phrase&quot;, -exclude, site:moneycontrol.com">' +
            '<button class="btn btn-primary" id="sa-go"><i class="fas fa-arrow-right"></i> Search</button><div id="sa-ac" class="sa-ac" hidden></div></div>' +
            '<div class="sa-opts">' +
            '<label>AI <select id="sa-ai">' + AIMODES.map(function (m) { return '<option value="' + m.k + '"' + (m.k === o.ai ? ' selected' : '') + ' title="' + esc(m.hint) + '">' + esc(m.label) + '</option>'; }).join('') + '</select></label>' +
            '<label>Region <select id="sa-region">' + REGIONS.map(function (r) { return '<option value="' + r.k + '"' + (r.k === o.region ? ' selected' : '') + '>' + esc(r.label) + '</option>'; }).join('') + '</select></label>' +
            '<label>Time <select id="sa-time">' + TIMES.map(function (t) { return '<option value="' + t.k + '"' + (t.k === o.time ? ' selected' : '') + '>' + esc(t.label) + '</option>'; }).join('') + '</select></label>' +
            '<span id="sa-ai-state" class="sa-ai-state"></span>' +
            '</div>' +
            '<div class="sa-srcs" id="sa-srcs"></div>' +
            '<div id="sa-apis"></div>' +
            '<div class="sa-recent" id="sa-recent"></div>' +
            '<div class="sa-tips"><b>Tips</b> · <code>"exact phrase"</code> must appear · <code>-word</code> leaves pages out · <code>site:domain.com</code> searches one site · tick results and <b>Add to knowledge base</b> · <b>Watch</b> a search to have an agent collect new results.</div>' +
            '</div>';
        paintSources(); paintRecent();
        if (P.onChange) P.onChange(paintSources);
        P.ready().then(paintSources);
        var q = el.querySelector('#sa-q');
        el.querySelector('#sa-go').onclick = function () { go(q.value); };
        q.addEventListener('keydown', function (e) {
            var ac = el.querySelector('#sa-ac'), items = ac.querySelectorAll('.ac-i'), cur = ac.querySelector('.ac-i.on'), idx = Array.prototype.indexOf.call(items, cur);
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                if (ac.hidden || !items.length) return; e.preventDefault();
                if (cur) cur.classList.remove('on');
                idx = e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx <= 0 ? items.length - 1 : idx - 1);
                items[idx].classList.add('on'); q.value = items[idx].getAttribute('data-q');
            } else if (e.key === 'Enter') { e.preventDefault(); ac.hidden = true; go(q.value); }
            else if (e.key === 'Escape') ac.hidden = true;
        });
        q.addEventListener('input', function () { clearTimeout(acT); acT = setTimeout(function () { suggest(q.value); }, 220); });
        q.addEventListener('blur', function () { setTimeout(function () { el.querySelector('#sa-ac').hidden = true; }, 180); });
        ['sa-ai', 'sa-region', 'sa-time'].forEach(function (id) {
            el.querySelector('#' + id).onchange = function () { var o2 = opts(); o2.ai = el.querySelector('#sa-ai').value; o2.region = el.querySelector('#sa-region').value; o2.time = el.querySelector('#sa-time').value; saveOpts(o2); paintAiState(); };
        });
        paintAiState();
    }
    function paintSources() {
        var o = opts(), box = launcherEl && launcherEl.querySelector('#sa-srcs'); if (!box) return;
        // connected search APIs first, then the free sources; APIs without a key are offered in the strip below
        var list = SOURCES.filter(function (s) { return s.api && avail(s); }).concat(SOURCES.filter(function (s) { return !s.api; }));
        box.innerHTML = '<span class="lbl">Sources</span>' + list.map(function (s) {
            var on = srcOn(s, o);
            return '<button class="chip' + (on ? ' on' : '') + (s.api ? ' api' : '') + '" data-src="' + s.key + '" title="' + esc(s.label + (s.api ? ' — your ' + ((P.prov && P.prov(s.api)) || { name: s.api }).name + ' key' : ' — free')) + '">' + srcIcon(s) + ' ' + esc(s.label) + '</button>';
        }).join('');
        Array.prototype.forEach.call(box.querySelectorAll('[data-src]'), function (b) {
            b.onclick = function () {
                var k = b.getAttribute('data-src'), s = source(k), o2 = opts();
                if (s.api) { P.setOn(s.api, !P.isOn(s.api)); paintSources(); return; }
                var i = o2.sources.indexOf(k); if (i >= 0) o2.sources.splice(i, 1); else o2.sources.push(k);
                saveOpts(o2); paintSources();
            };
        });
        var st = launcherEl.querySelector('#sa-apis');
        if (st && P.strip) { st.innerHTML = P.strip(); P.wireStrip(st); }
    }
    function paintRecent() {
        var box = launcherEl && launcherEl.querySelector('#sa-recent'); if (!box) return;
        var r = recent();
        box.innerHTML = (r.length ? '<span class="lbl">Recent</span>' + r.map(function (x) { return '<button class="chip ghost" data-q="' + esc(x) + '"><i class="fas fa-clock-rotate-left"></i> ' + esc(x) + '</button>'; }).join('') + '<button class="chip ghost" id="sa-clear-recent" title="Forget recent searches">✕</button>'
            : '<span class="lbl">Try</span>' + EXAMPLES.map(function (x) { return '<button class="chip ghost" data-q="' + esc(x) + '">' + esc(x) + '</button>'; }).join(''));
        Array.prototype.forEach.call(box.querySelectorAll('[data-q]'), function (b) { b.onclick = function () { var q = b.getAttribute('data-q'); launcherEl.querySelector('#sa-q').value = q; go(q); }; });
        var cl = box.querySelector('#sa-clear-recent'); if (cl) cl.onclick = function () { localStorage.removeItem(RECENT_KEY); paintRecent(); };
    }
    function paintAiState() {
        var box = launcherEl && launcherEl.querySelector('#sa-ai-state'); if (!box) return;
        var mode = opts().ai;
        if (mode === 'off') { box.innerHTML = ''; return; }
        box.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        C.aiStatus().then(function (s) {
            box.innerHTML = s.ok ? '<span class="ok"><i class="fas fa-circle-check"></i> AI ready</span>' : '<span class="warn" title="' + esc(s.why || '') + '"><i class="fas fa-triangle-exclamation"></i> ' + esc(s.why || 'AI not available') + '</span>';
        });
    }
    /** DuckDuckGo's suggestions as you type (only inside the app). */
    function suggest(text) {
        var ac = launcherEl.querySelector('#sa-ac'), my = ++acSeq;
        text = String(text || '').trim();
        if (text.length < 2 || !C.hosted()) { ac.hidden = true; return; }
        C.caps().then(function (c) {
            if (!c.webFetch) return;
            return C.getJson('https://duckduckgo.com/ac/?type=list&q=' + enc(text), { timeoutS: 6 }).then(function (j) {
                if (my !== acSeq) return;
                var list = (Array.isArray(j) && Array.isArray(j[1]) ? j[1] : []).slice(0, 8);
                if (!list.length) { ac.hidden = true; return; }
                ac.innerHTML = list.map(function (s) { return '<div class="ac-i" data-q="' + esc(s) + '"><i class="fas fa-magnifying-glass"></i> ' + E.highlight(s, E.tokenize(text, true)) + '</div>'; }).join('');
                ac.hidden = false;
                Array.prototype.forEach.call(ac.querySelectorAll('.ac-i'), function (d) { d.onmousedown = function (e) { e.preventDefault(); var q = d.getAttribute('data-q'); launcherEl.querySelector('#sa-q').value = q; ac.hidden = true; go(q); }; });
            });
        }).catch(function () { ac.hidden = true; });
    }

    // ─────────────── a search (one result tab) ───────────────
    var TABS = {};
    function go(raw, extra) {
        raw = String(raw || '').trim();
        if (!raw) { C.toast('Type what to search for', 'err'); return null; }
        clearTimeout(acT); acSeq++;                       // a suggestion still on its way must not reopen the list
        var acEl = launcherEl && launcherEl.querySelector('#sa-ac'); if (acEl) acEl.hidden = true;
        remember(raw); paintRecent();
        var o = Object.assign(opts(), extra || {});
        var rt = IS.newResultTab(raw.length > 34 ? raw.slice(0, 32) + '…' : raw, 'fa-magnifying-glass');
        var T = {
            id: rt.id, panel: rt.panel, raw: raw, q: E.parseQuery(raw), o: o, lists: {}, items: [], ticked: {}, sel: null,
            f: { type: 'all', source: '', domain: '', text: '', sort: 'best', time: '' }, ai: { mode: o.ai, status: o.ai === 'off' ? 'off' : 'wait', turns: [] }, kp: null, started: Date.now()
        };
        TABS[T.id] = T;
        shell(T);
        run(T);
        return T;
    }
    function run(T) {
        T.lists = {}; T.items = []; T.quick = null; T.kp = null; T.apiKg = null; T.related = [];
        T.seq = (T.seq || 0) + 1;
        var my = T.seq;
        P.ready().then(function () { if (my === T.seq) runNow(T); });
    }
    function runNow(T) {
        var keys = SOURCES.filter(function (s) { return srcOn(s, T.o); }).map(function (s) { return s.key; });
        if (!keys.length) keys = ['bing', 'ddg', 'news', 'wiki'];
        keys.forEach(function (k) { T.lists[k] = { status: 'run', items: [], started: Date.now() }; });
        paintSrcBar(T); paintList(T);
        var jobs = keys.map(function (k) {
            var s = source(k);
            return Promise.resolve().then(function () { return s.run(T.q, T.o); }).then(function (items) {
                T.lists[k] = { status: 'ok', items: (items || []).filter(function (x) { return x && x.url && /^https?:/i.test(x.url); }), ms: Date.now() - T.lists[k].started };
                if (items && items.quick && !T.quick) T.quick = { text: items.quick, url: items.quickUrl, source: s.label };
                if (items && items.kg && !T.apiKg) T.apiKg = items.kg;
                if (items && items.related) items.related.forEach(function (r) { if (T.related.indexOf(r) < 0 && T.related.length < 10) T.related.push(r); });
            }, function (e) {
                T.lists[k] = { status: 'err', items: [], error: e && e.message || String(e), ms: Date.now() - T.lists[k].started };
            }).then(function () {
                remerge(T);
                var okN = Object.keys(T.lists).filter(function (x) { return T.lists[x].status === 'ok' && T.lists[x].items.length; }).length;
                var left = Object.keys(T.lists).filter(function (x) { return T.lists[x].status === 'run'; }).length;
                // a source that brings page text (Tavily) is worth waiting for — at most 4 s (below)
                var richLeft = Object.keys(T.lists).some(function (x) { var s2 = source(x); return s2 && s2.rich && T.lists[x].status === 'run'; });
                if (T.ai.mode === 'summary' && T.ai.status === 'wait' && T.items.length >= 8 && (okN >= 2 || !left) && !richLeft) askAi(T, T.raw);
            });
        });
        Promise.all(jobs).then(function () {
            T.done = true; paintSrcBar(T);
            knowledgePanel(T);
            if (!T.kp && T.apiKg && T.apiKg.description) {
                var g = T.apiKg;
                T.kp = { title: g.title, description: g.type || '', extract: g.description, url: g.url || g.website || '', image: g.image || '' };
                if (!T.sel) sideDefault(T);
            }
            paintRelated(T);
            if (T.ai.mode === 'summary' && T.ai.status === 'wait') askAi(T, T.raw);
        });
        if (T.ai.mode === 'research' || T.ai.mode === 'deep') askAi(T, T.raw);
        var seq = T.seq;
        setTimeout(function () { if (seq === T.seq && T.ai.mode === 'summary' && T.ai.status === 'wait' && T.items.length >= 8) askAi(T, T.raw); }, 4000);
    }
    function paintRelated(T) {
        var box = T.panel.querySelector('.rs-related'); if (!box) return;
        box.innerHTML = T.related && T.related.length ? '<span class="lbl">Related searches</span>' + T.related.map(function (r) { return '<button class="chip ghost" data-q="' + esc(r) + '"><i class="fas fa-magnifying-glass"></i> ' + esc(r) + '</button>'; }).join('') : '';
        Array.prototype.forEach.call(box.querySelectorAll('[data-q]'), function (b) { b.onclick = function () { go(b.getAttribute('data-q')); }; });
    }
    function remerge(T) {
        T.items = E.merge(Object.keys(T.lists).map(function (k) { var s = source(k); return { source: s.label, weight: s.weight, items: T.lists[k].items }; }), T.q);
        paintSrcBar(T); paintList(T);
    }

    // ─────────────── result tab layout ───────────────
    function shell(T) {
        T.panel.innerHTML =
            '<div class="rs">' +
            '<div class="rs-head">' +
            '<div class="rs-qrow"><div class="sa-box sm"><i class="fas fa-magnifying-glass"></i><input type="text" class="rs-q" value="' + esc(T.raw) + '"><button class="btn btn-primary rs-again"><i class="fas fa-arrow-right"></i></button></div>' +
            '<div class="rs-acts"><button class="btn rs-kb" disabled><i class="fas fa-book-bookmark"></i> Add to knowledge base</button>' +
            '<button class="btn rs-watch" title="An agent runs this search on a schedule and collects new results"><i class="fas fa-satellite-dish"></i> Watch</button>' +
            '<div class="dd"><button class="btn rs-exp"><i class="fas fa-file-export"></i> Export <i class="fas fa-caret-down"></i></button><div class="dd-m" hidden>' +
            '<a data-x="xls"><i class="fas fa-file-excel"></i> Results → Excel</a><a data-x="csv"><i class="fas fa-file-csv"></i> Results → CSV</a><a data-x="md"><i class="fab fa-markdown"></i> Answer + sources → Markdown</a><a data-x="aitable"><i class="fas fa-table"></i> AI answer table → Excel</a><a data-x="links"><i class="fas fa-link"></i> Copy links</a>' +
            '</div></div></div></div>' +
            '<div class="rs-srcbar"></div>' +
            '</div>' +
            '<div class="rs-body"><div class="rs-main"><div class="rs-ai"></div><div class="rs-quick"></div><div class="rs-tabs"></div><div class="rs-filters"></div><div class="rs-list"></div><div class="rs-related"></div></div>' +
            '<div class="rs-side"></div></div>' +
            '</div>';
        var p = T.panel;
        var qi = p.querySelector('.rs-q');
        p.querySelector('.rs-again').onclick = function () { again(T, qi.value); };
        qi.addEventListener('keydown', function (e) { if (e.key === 'Enter') again(T, qi.value); });
        p.querySelector('.rs-kb').onclick = function () { addTicked(T); };
        p.querySelector('.rs-watch').onclick = function () { if (window.ISA) ISA.edit({ name: 'Watch: ' + T.raw.slice(0, 50), watch_q: T.raw, watch_every: 360, icon: 'fa-satellite-dish', role: 'Collect new information about: ' + T.raw }); };
        var dd = p.querySelector('.dd-m');
        p.querySelector('.rs-exp').onclick = function (e) { e.stopPropagation(); dd.hidden = !dd.hidden; };
        document.addEventListener('click', function () { dd.hidden = true; });
        Array.prototype.forEach.call(dd.querySelectorAll('[data-x]'), function (a) { a.onclick = function () { dd.hidden = true; exportAs(T, a.getAttribute('data-x')); }; });
        C.wireLinks(p);
        p.addEventListener('click', function (e) {
            var cite = e.target.closest('sup.cite'), kc = e.target.closest('sup.kbcite');
            if (cite) { flashSource(T, +cite.getAttribute('data-n')); }
            if (kc && T.ai.ctxMap) { var it = T.ai.ctxMap[kc.getAttribute('data-s')]; if (it) focusResult(T, it.id); }
        });
        paintAi(T); sideDefault(T);
    }
    function again(T, raw) {
        raw = String(raw || '').trim(); if (!raw) return;
        T.raw = raw; T.q = E.parseQuery(raw); T.ticked = {}; T.ai = { mode: T.o.ai, status: T.o.ai === 'off' ? 'off' : 'wait', turns: [] };
        remember(raw); paintRecent();
        IS.rename(T.id, raw.length > 34 ? raw.slice(0, 32) + '…' : raw);
        paintAi(T); sideDefault(T); run(T);
    }
    function paintSrcBar(T) {
        var bar = T.panel.querySelector('.rs-srcbar'); if (!bar) return;
        var total = T.items.length;
        bar.innerHTML = Object.keys(T.lists).map(function (k) {
            var s = source(k), L = T.lists[k];
            var st = L.status === 'run' ? '<i class="fas fa-spinner fa-spin"></i>' : L.status === 'err' ? '<i class="fas fa-circle-xmark"></i>' : '<b>' + L.items.length + '</b>';
            return '<span class="sb ' + L.status + '" title="' + esc(s.label + (L.status === 'err' ? ' — ' + L.error : L.ms != null ? ' · ' + (L.ms / 1000).toFixed(1) + ' s' : '')) + '">' + srcIcon(s) + ' ' + esc(s.label) + ' ' + st + '</span>';
        }).join('') + (T.done && P.connectedCount && !P.connectedCount() ? '<a href="#" class="sb-api" title="Serper, Brave, Tavily or SerpApi — each has a free tier"><i class="fas fa-plug-circle-bolt"></i> Faster search</a>' : '') +
            '<span class="sb-total">' + (T.done ? total + ' results · ' + ((Date.now() - T.started) / 1000).toFixed(1) + ' s' : 'searching…') + '</span>';
        var fa = bar.querySelector('.sb-api'); if (fa) fa.onclick = function (e) { e.preventDefault(); P.open(); };
    }

    // ─────────────── AI answer ───────────────
    function askAi(T, question, followUp) {
        var mode = T.ai.mode;
        T.ai.status = 'run'; T.ai.error = ''; T.ai.t0 = Date.now(); T.ai.pending = question;
        paintAi(T);
        clearInterval(T.ai.timer);
        T.ai.timer = setInterval(function () { var el = T.panel.querySelector('.ai-secs'); if (el) el.textContent = Math.round((Date.now() - T.ai.t0) / 1000) + ' s'; else clearInterval(T.ai.timer); }, 1000);
        C.aiStatus().then(function (st) {
            if (!st.ok) throw new Error(st.why || 'The AI is not available.');
            var payload = { query: question, purpose: mode === 'summary' ? 'summary' : mode === 'deep' ? 'deep' : 'search', country: T.o.region || '' };
            payload.messages = [];
            T.ai.turns.forEach(function (t) { payload.messages.push({ role: 'user', content: t.q }); payload.messages.push({ role: 'assistant', content: t.text }); });
            if (mode === 'summary') {
                var top = T.items.slice(0, 14); T.ai.ctxMap = {};
                payload.web = false; payload.model = 'fast';
                payload.context = top.map(function (it, i) { var n = 'S' + (i + 1); T.ai.ctxMap[n] = it; var body = it.content && it.content.length > (it.snippet || '').length ? it.content.slice(0, 2500) : (it.snippet || ''); return { n: n, title: it.title, url: it.url, text: it.title + '\n' + body + (it.date ? '\nDate: ' + it.date : '') + '\nSite: ' + it.domain }; });
                if (!top.length) throw new Error('No results to summarise yet.');
                if (!followUp) payload.query = 'Search: ' + question + '\nGive the best answer to this search from the results below. Cite them as [S1], [S2] …';
            } else {
                payload.web = true; payload.fetch = mode === 'deep'; payload.maxUses = mode === 'deep' ? 10 : 5;
                if (T.q.sites.length) payload.allowedDomains = T.q.sites;
                if (!followUp && T.o.time) payload.query = question + '\n(Prefer information from the ' + ({ h: 'past hour', d: 'past day', w: 'past week', m: 'past month', y: 'past year' }[T.o.time]) + '.)';
            }
            return C.ask(payload);
        }).then(function (d) {
            clearInterval(T.ai.timer);
            T.ai.turns.push({ q: question, text: d.text || '', sources: d.sources || [], queries: d.queries || [], fetched: d.fetched || [], model: d.model, cost: d.cost, ms: d.ms, searches: d.searches, errors: d.errors || [] });
            T.ai.status = 'done'; T.ai.pending = '';
            paintAi(T);
        }).catch(function (e) {
            clearInterval(T.ai.timer);
            T.ai.status = T.ai.turns.length ? 'done' : 'err'; T.ai.error = e.message || String(e); T.ai.pending = '';
            if (T.ai.turns.length) C.toast(T.ai.error, 'err');
            paintAi(T);
        });
    }
    function turnHtml(T, t, i) {
        var srcs = (t.sources || []);
        return '<div class="ai-turn">' + (i > 0 ? '<div class="ai-q"><i class="fas fa-user"></i> ' + esc(t.q) + '</div>' : '') +
            '<div class="ai-md md">' + E.md(t.text || '_No answer._') + '</div>' +
            (srcs.length ? '<div class="ai-srcs">' + srcs.map(function (s, k) {
                return '<a class="ai-src' + (s.cited ? ' cited' : '') + '" href="#" data-href="' + esc(s.url) + '" data-n="' + (k + 1) + '" title="' + esc((s.quotes && s.quotes[0]) || s.url) + '"><span class="n">' + (k + 1) + '</span>' + C.favicon(E.domainOf(s.url)) +
                    '<span class="t">' + esc(s.title || E.domainOf(s.url)) + '</span><span class="d">' + esc(E.domainOf(s.url)) + (s.age ? ' · ' + esc(s.age) : '') + '</span></a>';
            }).join('') + '</div>' : '') +
            '<div class="ai-meta">' + (t.queries && t.queries.length ? '<span title="' + esc(t.queries.join('\n')) + '"><i class="fas fa-magnifying-glass"></i> ' + t.queries.length + ' search' + (t.queries.length > 1 ? 'es' : '') + '</span>' : '') +
            (t.fetched && t.fetched.length ? '<span title="' + esc(t.fetched.join('\n')) + '"><i class="fas fa-file-lines"></i> ' + t.fetched.length + ' page' + (t.fetched.length > 1 ? 's' : '') + ' read</span>' : '') +
            '<span>' + esc(t.model || '') + '</span>' + (t.cost != null ? '<span>$' + Number(t.cost).toFixed(3) + '</span>' : '') + (t.ms ? '<span>' + (t.ms / 1000).toFixed(1) + ' s</span>' : '') +
            '<span class="sp"></span><a href="#" data-act="copy" data-i="' + i + '"><i class="fas fa-copy"></i> Copy</a><a href="#" data-act="kb" data-i="' + i + '"><i class="fas fa-book-bookmark"></i> Save to knowledge base</a></div></div>';
    }
    function paintAi(T) {
        var box = T.panel.querySelector('.rs-ai'); if (!box) return;
        var a = T.ai, modeLabel = (AIMODES.filter(function (m) { return m.k === a.mode; })[0] || AIMODES[0]).label;
        if (a.mode === 'off') {
            box.innerHTML = '<div class="ai-card off"><i class="fas fa-wand-magic-sparkles"></i> <span>Want an answer instead of links?</span> ' +
                AIMODES.filter(function (m) { return m.k !== 'off'; }).map(function (m) { return '<button class="btn sm" data-mode="' + m.k + '" title="' + esc(m.hint) + '">' + esc(m.label) + '</button>'; }).join('') + '</div>';
            wireModes(T, box); return;
        }
        var html = '<div class="ai-card"><div class="ai-h"><i class="fas fa-wand-magic-sparkles"></i> <b>' + esc(modeLabel) + '</b><span class="sp"></span>' +
            '<select class="ai-mode" title="Answer mode">' + AIMODES.map(function (m) { return '<option value="' + m.k + '"' + (m.k === a.mode ? ' selected' : '') + '>' + esc(m.label) + '</option>'; }).join('') + '</select></div>';
        html += a.turns.map(function (t, i) { return turnHtml(T, t, i); }).join('');
        if (a.status === 'run') html += '<div class="ai-run"><i class="fas fa-circle-notch fa-spin"></i> ' + (a.mode === 'summary' ? 'Claude is reading the results…' : a.mode === 'deep' ? 'Claude is searching and reading pages…' : 'Claude is searching the web…') + ' <span class="ai-secs">0 s</span>' + (a.turns.length ? '<div class="ai-q"><i class="fas fa-user"></i> ' + esc(a.pending) + '</div>' : '') + '<div class="ai-skel"><i></i><i></i><i></i></div></div>';
        if (a.status === 'wait') html += '<div class="ai-run"><i class="fas fa-hourglass-half"></i> The answer starts when the results are in…</div>';
        if (a.status === 'err') html += '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(a.error) + ' <button class="btn sm ai-retry"><i class="fas fa-rotate-right"></i> Try again</button></div>';
        if (a.turns.length && a.status !== 'run') html += '<div class="ai-follow"><input type="text" placeholder="Ask a follow-up…"><button class="btn btn-primary sm"><i class="fas fa-paper-plane"></i></button></div>';
        html += '</div>';
        box.innerHTML = html;
        Array.prototype.forEach.call(box.querySelectorAll('sup.cite'), function (s) {
            var turn = s.closest('.ai-turn'), idx = Array.prototype.indexOf.call(box.querySelectorAll('.ai-turn'), turn), t = a.turns[idx], src = t && t.sources[+s.getAttribute('data-n') - 1];
            if (src) s.title = (src.title || '') + ' — ' + E.domainOf(src.url);
        });
        Array.prototype.forEach.call(box.querySelectorAll('sup.kbcite'), function (s) { var it = a.ctxMap && a.ctxMap[s.getAttribute('data-s')]; if (it) s.title = it.title + ' — ' + it.domain; });
        var sel = box.querySelector('.ai-mode');
        if (sel) sel.onchange = function () { a.mode = sel.value; a.turns = []; a.status = a.mode === 'off' ? 'off' : 'wait'; if (a.mode !== 'off') askAi(T, T.raw); else paintAi(T); };
        var rt = box.querySelector('.ai-retry'); if (rt) rt.onclick = function () { askAi(T, a.turns.length ? a.pending || T.raw : T.raw); };
        var fu = box.querySelector('.ai-follow');
        if (fu) {
            var inp = fu.querySelector('input'), send = function () { var v = inp.value.trim(); if (v) askAi(T, v, true); };
            fu.querySelector('button').onclick = send; inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
        }
        Array.prototype.forEach.call(box.querySelectorAll('[data-act]'), function (b) {
            b.onclick = function (e) {
                e.preventDefault(); var t = a.turns[+b.getAttribute('data-i')]; if (!t) return;
                var mdText = answerMarkdown(t);
                if (b.getAttribute('data-act') === 'copy') C.copy(mdText, '<div>' + E.md(mdText) + '</div>');
                else if (window.ISK) ISK.pickAndAdd([{ kind: 'answer', title: 'AI answer: ' + t.q.slice(0, 120), url: '', text: mdText, source: 'AI answer', query: T.raw }]);
            };
        });
    }
    function wireModes(T, box) {
        Array.prototype.forEach.call(box.querySelectorAll('[data-mode]'), function (b) { b.onclick = function () { T.ai.mode = b.getAttribute('data-mode'); T.ai.turns = []; askAi(T, T.raw); }; });
    }
    function answerMarkdown(t) {
        return '## ' + t.q + '\n\n' + (t.text || '') + (t.sources && t.sources.length ? '\n\n### Sources\n' + t.sources.map(function (s, k) { return (k + 1) + '. [' + (s.title || E.domainOf(s.url)).replace(/[[\]]/g, '') + '](' + s.url + ')'; }).join('\n') : '');
    }
    function flashSource(T, n) {
        var a = T.panel.querySelectorAll('.ai-src[data-n="' + n + '"]');
        var el = a[a.length - 1]; if (!el) return;
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(function () { el.classList.remove('flash'); }, 1400);
    }

    // ─────────────── list ───────────────
    function paintList(T) {
        var p = T.panel, list = p.querySelector('.rs-list'); if (!list) return;
        var f = T.f;
        var base = E.filterItems(T.items, { since: E.sinceOf(f.time), text: f.text, domain: f.domain, source: f.source });
        var byType = E.countBy(base, function (it) { return it.type; });
        p.querySelector('.rs-tabs').innerHTML = '<button class="tt' + (f.type === 'all' ? ' on' : '') + '" data-t="all">All <span>' + base.length + '</span></button>' +
            E.TYPES.filter(function (t) { return byType[t.key]; }).map(function (t) { return '<button class="tt' + (f.type === t.key ? ' on' : '') + '" data-t="' + t.key + '"><i class="fas ' + t.icon + '"></i> ' + t.label + ' <span>' + byType[t.key] + '</span></button>'; }).join('');
        var shown = E.sortItems(E.filterItems(base, { type: f.type }), f.sort);
        var doms = E.countBy(base, function (it) { return it.domain; });
        var topDoms = Object.keys(doms).sort(function (a, b) { return doms[b] - doms[a]; }).slice(0, 6).filter(function (d) { return doms[d] > 1; });
        var fl = p.querySelector('.rs-filters');
        if (!fl.dataset.built) {
            fl.dataset.built = '1';
            fl.innerHTML = '<input type="text" class="f-text" placeholder="Filter these results…"><select class="f-sort"><option value="best">Best match</option><option value="new">Newest first</option></select>' +
                '<select class="f-time">' + TIMES.map(function (t) { return '<option value="' + t.k + '">' + t.label + '</option>'; }).join('') + '</select><span class="f-doms"></span><span class="sp"></span>' +
                '<label class="f-all"><input type="checkbox" class="f-tickall"> Tick all shown</label>';
            fl.querySelector('.f-text').addEventListener('input', function (e) { T.f.text = e.target.value; paintList(T); });
            fl.querySelector('.f-sort').onchange = function (e) { T.f.sort = e.target.value; paintList(T); };
            fl.querySelector('.f-time').onchange = function (e) { T.f.time = e.target.value; paintList(T); };
            fl.querySelector('.f-tickall').onchange = function (e) { T.shown.forEach(function (it) { if (e.target.checked) T.ticked[it.key] = it; else delete T.ticked[it.key]; }); paintList(T); };
        }
        fl.querySelector('.f-doms').innerHTML = topDoms.map(function (d) { return '<button class="chip sm' + (f.domain === d ? ' on' : '') + '" data-d="' + esc(d) + '">' + esc(d) + ' <small>' + doms[d] + '</small></button>'; }).join('') +
            (f.domain && topDoms.indexOf(f.domain) < 0 ? '<button class="chip sm on" data-d="' + esc(f.domain) + '">' + esc(f.domain) + ' ✕</button>' : '');
        Array.prototype.forEach.call(fl.querySelectorAll('[data-d]'), function (b) { b.onclick = function () { var d = b.getAttribute('data-d'); T.f.domain = T.f.domain === d ? '' : d; paintList(T); }; });
        Array.prototype.forEach.call(p.querySelectorAll('.rs-tabs [data-t]'), function (b) { b.onclick = function () { T.f.type = b.getAttribute('data-t'); paintList(T); }; });
        T.shown = shown;
        var quick = p.querySelector('.rs-quick');
        quick.innerHTML = T.quick && T.quick.text ? '<div class="quick"><i class="fas fa-bolt"></i> <span>' + esc(T.quick.text) + '</span>' + (T.quick.url ? ' <a href="#" data-href="' + esc(T.quick.url) + '">' + esc(E.domainOf(T.quick.url)) + '</a>' : '') + ' <small>' + esc(T.quick.source) + '</small></div>' : '';
        var running = Object.keys(T.lists).some(function (k) { return T.lists[k].status === 'run'; });
        if (!shown.length) {
            list.innerHTML = running ? '<div class="skel"><i></i><i></i><i></i><i></i></div>' :
                '<div class="empty"><i class="fas fa-magnifying-glass"></i><b>Nothing found' + (f.text || f.domain || f.time || f.type !== 'all' ? ' with these filters' : '') + '.</b>' +
                (Object.keys(T.lists).some(function (k) { return T.lists[k].status === 'err'; }) ? '<div>Some sources could not be read — hover them above to see why.</div>' : '<div>Try other words, fewer words, or another time / region.</div>') + '</div>';
        } else list.innerHTML = shown.slice(0, 120).map(function (it) { return cardHtml(T, it); }).join('') + (shown.length > 120 ? '<div class="more">Showing 120 of ' + shown.length + ' — filter to narrow down.</div>' : '');
        var nT = Object.keys(T.ticked).length, kb = p.querySelector('.rs-kb');
        kb.disabled = !nT; kb.innerHTML = '<i class="fas fa-book-bookmark"></i> ' + (nT ? 'Add ' + nT + ' to knowledge base' : 'Add to knowledge base');
        fl.querySelector('.f-tickall').checked = shown.length > 0 && shown.every(function (it) { return T.ticked[it.key]; });
        wireCards(T, list);
    }
    function metaBits(it) {
        var m = it.meta || {}, b = [];
        if (m.publisher) b.push('<span><i class="fas fa-newspaper"></i> ' + esc(m.publisher) + '</span>');
        if (m.stars != null) b.push('<span><i class="fas fa-star"></i> ' + Number(m.stars).toLocaleString() + '</span>');
        if (m.language) b.push('<span><i class="fas fa-code"></i> ' + esc(m.language) + '</span>');
        if (m.points != null) b.push('<span><i class="fas fa-arrow-up"></i> ' + m.points + ' points</span>');
        if (m.comments != null) b.push('<span><i class="fas fa-comment"></i> ' + m.comments + '</span>');
        if (m.answers != null) b.push('<span class="' + (m.answered ? 'good' : '') + '"><i class="fas fa-check"></i> ' + m.answers + ' answers · score ' + m.score + '</span>');
        if (m.tags) b.push('<span><i class="fas fa-tag"></i> ' + esc(m.tags) + '</span>');
        if (m.cited != null) b.push('<span><i class="fas fa-quote-left"></i> cited ' + m.cited + '×</span>');
        if (m.authors) b.push('<span><i class="fas fa-user-pen"></i> ' + esc(m.authors) + '</span>');
        return b.join('');
    }
    function cardHtml(T, it) {
        var path = it.url.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '').split('/').filter(Boolean).slice(0, 3).map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } }).join(' › ');
        var type = E.TYPES.filter(function (t) { return t.key === it.type; })[0];
        return '<div class="card' + (T.ticked[it.key] ? ' ticked' : '') + (T.sel === it.key ? ' sel' : '') + '" data-k="' + esc(it.key) + '" data-id="' + it.id + '">' +
            '<input type="checkbox" class="tick"' + (T.ticked[it.key] ? ' checked' : '') + ' title="Tick to add to a knowledge base">' +
            '<div class="c-main"><div class="c-url">' + C.favicon(it.domain) + '<span class="dom">' + esc(it.domain) + '</span>' + (path ? '<span class="path">› ' + esc(path.slice(0, 80)) + '</span>' : '') +
            (it.time ? '<span class="date" title="' + esc(new Date(it.time).toLocaleString()) + '">' + esc(E.relTime(it.time)) + '</span>' : '') + '</div>' +
            '<a class="c-title" href="#" data-href="' + esc(it.url) + '">' + E.highlight(it.title, T.q.terms) + '</a>' +
            (it.snippet ? '<div class="c-snip">' + E.highlight(it.snippet.slice(0, 420), T.q.terms) + '</div>' : '') +
            '<div class="c-meta">' + (type && type.key !== 'web' ? '<span class="typ ' + type.key + '"><i class="fas ' + type.icon + '"></i> ' + type.label + '</span>' : '') + metaBits(it) +
            '<span class="srcs" title="Found by ' + esc(it.sources.join(', ')) + '">' + it.sources.map(function (s) { return '<em>' + esc(s) + '</em>'; }).join('') + '</span></div>' +
            '<div class="c-acts"><a href="#" data-a="read"><i class="fas fa-book-open-reader"></i> Read</a><a href="#" data-a="kb"><i class="fas fa-book-bookmark"></i> Add to knowledge base</a>' +
            '<a href="#" data-a="sum"><i class="fas fa-wand-magic-sparkles"></i> Summarise</a><a href="#" data-a="copy"><i class="fas fa-link"></i> Copy link</a>' +
            (it.meta && it.meta.discussion && it.meta.discussion !== it.url ? '<a href="#" data-href="' + esc(it.meta.discussion) + '"><i class="fas fa-comments"></i> Discussion</a>' : '') + '</div></div>' +
            (it.image ? '<img class="c-img" alt="" loading="lazy" src="' + esc(it.image) + '" onerror="this.remove()">' : '') + '</div>';
    }
    function itemByKey(T, k) { for (var i = 0; i < T.items.length; i++) if (T.items[i].key === k) return T.items[i]; return null; }
    function wireCards(T, list) {
        Array.prototype.forEach.call(list.querySelectorAll('.card'), function (card) {
            var it = itemByKey(T, card.getAttribute('data-k')); if (!it) return;
            card.querySelector('.tick').onchange = function (e) { if (e.target.checked) T.ticked[it.key] = it; else delete T.ticked[it.key]; card.classList.toggle('ticked', e.target.checked); paintKbBtn(T); };
            Array.prototype.forEach.call(card.querySelectorAll('[data-a]'), function (a) {
                a.onclick = function (e) {
                    e.preventDefault();
                    var act = a.getAttribute('data-a');
                    if (act === 'read') reader(T, it);
                    else if (act === 'sum') reader(T, it, true);
                    else if (act === 'kb') { if (window.ISK) ISK.pickAndAdd([itemForKb(T, it)]); }
                    else if (act === 'copy') C.copy(it.url);
                };
            });
        });
    }
    function paintKbBtn(T) {
        var nT = Object.keys(T.ticked).length, kb = T.panel.querySelector('.rs-kb');
        kb.disabled = !nT; kb.innerHTML = '<i class="fas fa-book-bookmark"></i> ' + (nT ? 'Add ' + nT + ' to knowledge base' : 'Add to knowledge base');
    }
    function itemForKb(T, it) { return { kind: it.type, title: it.title, url: it.url, snippet: it.snippet, published: it.date, source: it.sources.join(', '), query: T.raw, site: it.domain }; }
    function addTicked(T) {
        var list = Object.keys(T.ticked).map(function (k) { return itemForKb(T, T.ticked[k]); });
        if (!list.length || !window.ISK) return;
        ISK.pickAndAdd(list).then(function (ok) { if (ok) { T.ticked = {}; paintList(T); } });
    }
    function focusResult(T, id) {
        var card = T.panel.querySelector('.card[data-id="' + id + '"]');
        if (!card) { T.f = { type: 'all', source: '', domain: '', text: '', sort: 'best', time: '' }; paintList(T); card = T.panel.querySelector('.card[data-id="' + id + '"]'); }
        if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.classList.add('flash'); setTimeout(function () { card.classList.remove('flash'); }, 1400); }
    }

    // ─────────────── side panel: knowledge panel / reader ───────────────
    function sideDefault(T) {
        var side = T.panel.querySelector('.rs-side'); if (!side) return;
        T.sel = null;
        side.innerHTML = T.kp ? kpHtml(T) : '<div class="side-hint"><i class="fas fa-book-open-reader"></i><b>Read without leaving</b><span>Click <b>Read</b> on a result to see the page here as clean text — then add it to a knowledge base or let the AI summarise it.</span></div>';
        var add = side.querySelector('.kp-add'); if (add) add.onclick = function () { if (window.ISK) ISK.pickAndAdd([{ kind: 'wiki', title: T.kp.title, url: T.kp.url, source: 'Wikipedia', query: T.raw, site: E.domainOf(T.kp.url) }]); };
        var rd = side.querySelector('.kp-read'); if (rd) rd.onclick = function () { reader(T, { url: T.kp.url, title: T.kp.title, domain: E.domainOf(T.kp.url), key: E.normUrl(T.kp.url), type: 'wiki', sources: ['Wikipedia'] }); };
    }
    /** Wikipedia's summary of the best Wikipedia hit when it clearly matches the query. */
    function knowledgePanel(T) {
        var w = T.lists.wiki; if (!w || w.status !== 'ok' || !w.items.length) return;
        var top = w.items[0], title = E.tokenize(top.title);
        var match = T.q.terms.length && T.q.terms.filter(function (t) { return title.indexOf(t) >= 0; }).length >= Math.max(1, Math.ceil(T.q.terms.length * 0.5));
        if (!match || !top.meta || !top.meta.wikiKey) return;
        C.getJson('https://' + top.meta.lang + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(top.meta.wikiKey)).then(function (s) {
            if (!s || !s.extract || s.type === 'disambiguation') return;
            T.kp = { title: s.title, description: s.description || '', extract: s.extract, url: (s.content_urls && s.content_urls.desktop && s.content_urls.desktop.page) || top.url, image: s.thumbnail && s.thumbnail.source };
            if (!T.sel) sideDefault(T);
        }).catch(function () { /* no panel */ });
    }
    function kpHtml(T) {
        var k = T.kp;
        return '<div class="kp">' + (k.image ? '<img src="' + esc(k.image) + '" alt="" onerror="this.remove()">' : '') + '<div class="kp-t">' + esc(k.title) + '</div>' + (k.description ? '<div class="kp-d">' + esc(k.description) + '</div>' : '') +
            '<div class="kp-x">' + esc(k.extract) + '</div><div class="kp-a"><a href="#" data-href="' + esc(k.url) + '"><i class="fab fa-wikipedia-w"></i> Wikipedia</a><button class="btn sm kp-read"><i class="fas fa-book-open-reader"></i> Read</button><button class="btn sm kp-add"><i class="fas fa-book-bookmark"></i> Add</button></div></div>';
    }
    function reader(T, it, summarise) {
        var side = T.panel.querySelector('.rs-side'); if (!side) return;
        T.sel = it.key;
        Array.prototype.forEach.call(T.panel.querySelectorAll('.card'), function (c) { c.classList.toggle('sel', c.getAttribute('data-k') === it.key); });
        side.innerHTML = '<div class="rd"><div class="rd-h"><button class="btn sm rd-close" title="Close"><i class="fas fa-xmark"></i></button><span class="rd-dom">' + C.favicon(it.domain) + esc(it.domain) + '</span></div>' +
            '<div class="rd-t">' + esc(it.title) + '</div><div class="rd-body"><div class="skel"><i></i><i></i><i></i></div></div></div>';
        side.querySelector('.rd-close').onclick = function () { sideDefault(T); paintList(T); };
        side.scrollTop = 0;
        var my = T.readSeq = (T.readSeq || 0) + 1;
        C.readUrl(it.url).then(function (page) {
            if (my !== T.readSeq) return;
            T.page = page;
            var body = side.querySelector('.rd-body');
            side.querySelector('.rd-t').textContent = page.title || it.title;
            body.innerHTML = '<div class="rd-meta">' + [page.byline ? esc(page.byline) : '', page.published ? esc(E.relTime(page.published) || page.published) : '', page.words ? page.words.toLocaleString() + ' words · ' + E.readMinutes(page.words) + ' min' : '', page.truncated ? 'first part only' : ''].filter(Boolean).join(' · ') + '</div>' +
                '<div class="rd-acts"><button class="btn sm btn-primary rd-kb"><i class="fas fa-book-bookmark"></i> Add to knowledge base</button><button class="btn sm rd-sum"><i class="fas fa-wand-magic-sparkles"></i> Summarise</button>' +
                '<button class="btn sm rd-copy"><i class="fas fa-copy"></i> Copy text</button><button class="btn sm rd-open"><i class="fas fa-arrow-up-right-from-square"></i> Open</button></div>' +
                '<div class="rd-sumbox"></div>' +
                (page.words > 30 ? '<div class="md rd-text">' + E.md(page.text.length > 60000 ? page.text.slice(0, 60000) + '\n\n… (the rest is in the knowledge base copy)' : page.text) + '</div>'
                    : '<div class="empty"><i class="fas fa-file-circle-question"></i><b>This page has little readable text.</b><div>It may need JavaScript or a sign-in — open it in the browser.</div></div>');
            body.querySelector('.rd-kb').onclick = function () { if (window.ISK) ISK.pickAndAdd([Object.assign(itemForKb(T, it), { page: page })]); };
            body.querySelector('.rd-sum').onclick = function () { summarisePage(T, page, body.querySelector('.rd-sumbox')); };
            body.querySelector('.rd-copy').onclick = function () { C.copy(page.title + '\n' + page.url + '\n\n' + page.text); };
            body.querySelector('.rd-open').onclick = function () { C.open(page.url || it.url); };
            if (summarise) summarisePage(T, page, body.querySelector('.rd-sumbox'));
        }).catch(function (e) {
            if (my !== T.readSeq) return;
            side.querySelector('.rd-body').innerHTML = '<div class="empty"><i class="fas fa-triangle-exclamation"></i><b>Could not read this page.</b><div>' + esc(e.message) + '</div><button class="btn sm" data-href="' + esc(it.url) + '"><i class="fas fa-arrow-up-right-from-square"></i> Open in the browser</button></div>';
            var b = side.querySelector('[data-href]'); if (b) b.onclick = function () { C.open(it.url); };
        });
    }
    function summarisePage(T, page, box) {
        box.innerHTML = '<div class="ai-run"><i class="fas fa-circle-notch fa-spin"></i> Summarising…</div>';
        C.aiStatus().then(function (st) {
            if (!st.ok) throw new Error(st.why);
            return C.ask({ web: false, model: 'fast', purpose: 'page_summary', query: 'Summarise this page for a busy reader: 3-6 key points (numbers, names and dates exactly as written), then one line on why it matters for the search "' + T.raw + '". Cite it as [S1].', context: [{ n: 'S1', title: page.title, url: page.url, text: page.text.slice(0, 60000) }] });
        }).then(function (d) {
            box.innerHTML = '<div class="sumcard md">' + E.md(d.text) + '<div class="ai-meta"><span>' + esc(d.model || '') + '</span>' + (d.cost != null ? '<span>$' + Number(d.cost).toFixed(3) + '</span>' : '') + '</div></div>';
        }).catch(function (e) { box.innerHTML = '<div class="ai-err"><i class="fas fa-triangle-exclamation"></i> ' + esc(e.message) + '</div>'; });
    }

    // ─────────────── export ───────────────
    function exportAs(T, how) {
        var rows = (T.shown || T.items);
        var name = 'search-' + E.slug(T.raw) + '-' + new Date().toISOString().slice(0, 10);
        if (how === 'xls' || how === 'csv') {
            var cols = ['#', 'Title', 'URL', 'Site', 'Type', 'Date', 'Found by', 'Snippet'];
            var data = rows.map(function (it, i) { return [i + 1, it.title, it.url, it.domain, it.type, it.time ? new Date(it.time).toISOString().slice(0, 10) : '', it.sources.join(', '), it.snippet]; });
            if (how === 'xls') C.saveExcel(name + '.xls', cols, data); else C.saveText(name + '.csv', '﻿' + E.toCsv(cols, data), 'CSV (*.csv)|*.csv');
        } else if (how === 'md') {
            var md = '# ' + T.raw + '\n\n_Searched ' + new Date().toLocaleString() + '_\n\n' + T.ai.turns.map(answerMarkdown).join('\n\n') + '\n\n## Results\n' + rows.map(function (it, i) { return (i + 1) + '. [' + it.title.replace(/[[\]]/g, '') + '](' + it.url + ') — ' + it.domain + (it.snippet ? '\n   ' + it.snippet.slice(0, 300) : ''); }).join('\n');
            C.saveText(name + '.md', md, 'Markdown (*.md)|*.md');
        } else if (how === 'aitable') {
            var tb = null; T.ai.turns.slice().reverse().some(function (t) { tb = E.firstTable(t.text); return !!tb; });
            if (!tb) { C.toast('The AI answer has no table — ask for one, e.g. "as a table".', 'err'); return; }
            C.saveExcel(name + '-table.xls', tb.columns, tb.rows);
        } else if (how === 'links') C.copy(rows.map(function (it) { return it.url; }).join('\n'));
    }

    return { SOURCES: SOURCES, REGIONS: REGIONS, mountLauncher: mountLauncher, go: go, tabs: TABS, opts: opts, sourceByKey: source };
})();
