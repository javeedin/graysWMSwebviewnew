/* Internet Search · engine tests (node, no browser). Run: node internetsearch/tests/is-engine.test.js */
'use strict';
const E = require('../is-engine.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 300) : '')); } else console.log('ok   ' + name); }

// query parsing
const q = E.parseQuery('bse stock "market cap" -crypto site:www.moneycontrol.com India');
check('parseQuery: phrase', q.phrases.length === 1 && q.phrases[0] === 'market cap', q);
check('parseQuery: exclude', q.exclude[0] === 'crypto', q);
check('parseQuery: site without www', q.sites[0] === 'moneycontrol.com', q);
check('parseQuery: words', q.words.join(' ') === 'bse stock India', q);
check('parseQuery: terms stemmed, stop words out', q.terms.indexOf('stock') >= 0 && q.terms.indexOf('market') >= 0 && q.terms.indexOf('the') < 0, q.terms);
check('parseQuery: text keeps the phrase quoted', q.text === 'bse stock India "market cap"', q.text);
check('tokenize: accents folded, plural stemmed', E.tokenize('Cafés and Companies').join(',') === 'cafe,company');

// urls
check('domainOf: www dropped', E.domainOf('https://www.Example.com/a?b=1') === 'example.com');
check('domainOf: bare host', E.domainOf('example.org/path') === 'example.org');
check('normUrl: tracking params, hash, slash, scheme', E.normUrl('https://www.example.com/a/b/?utm_source=x&id=7&fbclid=y#top') === E.normUrl('http://example.com/a/b?id=7'));
check('normUrl: query order', E.normUrl('https://a.com/p?b=2&a=1') === E.normUrl('https://a.com/p?a=1&b=2'));

// entities / tags
check('stripTags: tags, entities, CDATA', E.stripTags('<![CDATA[<b>Tata &amp; Sons</b>&nbsp;&#8211; <i>news</i>]]>') === 'Tata & Sons – news', E.stripTags('<![CDATA[<b>Tata &amp; Sons</b>&nbsp;&#8211; <i>news</i>]]>'));

// dates
const now = Date.parse('2026-12-11T10:00:00Z');
check('toTime: epoch seconds', E.toTime(1765447200) === 1765447200000);
check('toTime: RFC 822', E.toTime('Thu, 10 Dec 2026 10:00:00 GMT') === Date.parse('2026-12-10T10:00:00Z'));
check('relTime: hours', E.relTime('2026-12-11T07:00:00Z', now) === '3 h ago');
check('relTime: days', E.relTime('2026-12-09T10:00:00Z', now) === '2 days ago');
check('relTime: old date', /2025$/.test(E.relTime('2025-03-01T10:00:00Z', now)));
check('sinceOf: week', E.sinceOf('w', now) === now - 7 * 86400e3);

// merge
const lists = [
    { source: 'Bing', weight: 1, items: [{ url: 'https://www.bseindia.com/', title: 'BSE India', snippet: 'Asia\'s first stock exchange' }, { url: 'https://example.com/crypto-bse', title: 'BSE crypto', snippet: 'crypto token' }, { url: 'https://news.site/x', title: 'Markets today', snippet: 'Sensex up' }] },
    { source: 'DuckDuckGo', weight: 1, items: [{ url: 'http://bseindia.com?utm_source=ddg', title: 'BSE Ltd', snippet: 'BSE stock exchange official site with market data' }, { url: 'https://other.com/bse', title: 'Other', snippet: '' }] },
    { source: 'News', weight: 0.9, items: [{ url: 'https://news.site/x', title: 'Markets today', date: '2026-12-10T08:00:00Z', type: 'news' }] }
];
const m = E.merge(lists, 'bse stock -crypto');
check('merge: dedupe by page', m.filter(function (x) { return x.domain === 'bseindia.com'; }).length === 1, m.map(function (x) { return x.url; }));
check('merge: excluded word dropped', !m.some(function (x) { return /crypto/.test(x.url); }));
check('merge: found by two sources ranks first', m[0].domain === 'bseindia.com' && m[0].sources.length === 2, m[0]);
check('merge: longest snippet kept', /official site/.test(m[0].snippet));
check('merge: news type and date carried', m.find(function (x) { return x.domain === 'news.site'; }).type === 'news' && m.find(function (x) { return x.domain === 'news.site'; }).time > 0);
const mc = E.merge([{ source: 'Tavily', items: [{ url: 'https://news.site/x', title: 'Markets today', snippet: 'short', content: 'The Sensex closed 500 points higher as banks rallied; the full page text.' }] }].concat(lists), 'markets');
check('merge: page text from a search API kept', /full page text/.test(mc.find(function (x) { return x.domain === 'news.site'; }).content));
check('merge: no page text = empty string', m.find(function (x) { return x.domain === 'bseindia.com'; }).content === '');
const ms = E.merge(lists, 'bse site:news.site');
check('merge: site: keeps only that site', ms.length === 1 && ms[0].domain === 'news.site', ms);

// filters
check('filterItems: type', E.filterItems(m, { type: 'news' }).length === 1);
check('filterItems: source', E.filterItems(m, { source: 'DuckDuckGo' }).length === 2);
check('filterItems: since drops undated', E.filterItems(m, { since: now - 5 * 86400e3 }).length === 1);
check('filterItems: text words', E.filterItems(m, { text: 'official' }).length === 1);
check('sortItems: newest first, undated last', E.sortItems(m, 'new')[0].domain === 'news.site');
check('countBy: sources', E.countBy(m, function (x) { return x.sources; }).Bing === 2);

// highlight + markdown safety
check('highlight: marks words, escapes html', E.highlight('<b>Stock</b> exchange stocks', ['stock']) === '&lt;b&gt;<mark>Stock</mark>&lt;/b&gt; exchange <mark>stock</mark>s', E.highlight('<b>Stock</b> exchange stocks', ['stock']));
const html = E.md('# Title\nSome **bold** text [1][2] and a [link](https://a.com/x) <script>x</script>\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- one\n- two [S3]\n\n```\n<raw>\n```');
check('md: heading', /<h2>Title<\/h2>/.test(html));
check('md: script escaped', html.indexOf('<script>') < 0 && html.indexOf('&lt;script&gt;') >= 0);
check('md: citations', /<sup class="cite" data-n="1">1<\/sup><sup class="cite" data-n="2">2<\/sup>/.test(html));
check('md: knowledge citation', /<sup class="kbcite" data-s="S3">S3<\/sup>/.test(html));
check('md: link uses data-href', /<a href="#" data-href="https:\/\/a.com\/x"/.test(html));
check('md: table', /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr>/.test(html));
check('md: list', /<ul><li>one<\/li><li>two/.test(html));
check('md: code block escaped', /<pre><code>&lt;raw&gt;<\/code><\/pre>/.test(html));
check('md: javascript: links not made', E.md('[x](javascript:alert(1))').indexOf('data-href') < 0);
const t = E.firstTable('Intro\n\n| Company | Country |\n| --- | --- |\n| **Acme** | UAE |\n| Beta | India |\n');
check('firstTable: columns and rows, bold removed', t && t.columns.join() === 'Company,Country' && t.rows.length === 2 && t.rows[0][0] === 'Acme', t);

// feeds
const rss = '<rss><channel><item><title><![CDATA[Sensex jumps 500 points - Economic Times]]></title><link>https://news.google.com/rss/articles/abc?oc=5</link><pubDate>Thu, 10 Dec 2026 08:00:00 GMT</pubDate><description>&lt;a href="x"&gt;Sensex jumps 500 points&lt;/a&gt;&amp;nbsp;Economic Times</description><source url="https://economictimes.indiatimes.com">Economic Times</source></item>' +
    '<item><title>Second &amp; more</title><link>https://b.com/2</link><description>Body text here</description></item></channel></rss>';
const items = E.parseRss(rss);
check('parseRss: two items', items.length === 2, items);
check('parseRss: source suffix removed from title', items[0].title === 'Sensex jumps 500 points', items[0]);
check('parseRss: source and date', items[0].source === 'Economic Times' && /2026/.test(items[0].date));
check('parseRss: entity decoded', items[1].title === 'Second & more');
const atom = E.parseRss('<feed><entry><title>Atom post</title><link href="https://c.com/p"/><updated>2026-12-01T00:00:00Z</updated><summary>Sum</summary></entry></feed>');
check('parseRss: atom link href', atom.length === 1 && atom[0].url === 'https://c.com/p', atom);
const ddg = '<div class="result results_links results_links_deep web-result "><div class="links_main"><h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.bseindia.com%2Fmarkets.html&amp;rut=abc">BSE <b>Markets</b></a></h2><a class="result__snippet" href="x">Live <b>stock</b> prices &amp; indices</a></div></div>' +
    '<div class="result result--ad"><a class="result__a" href="https://ad.com">Ad</a></div>';
const dd = E.parseDdg(ddg);
check('parseDdg: result unwrapped, ad skipped', dd.length === 1 && dd[0].url === 'https://www.bseindia.com/markets.html' && dd[0].title === 'BSE Markets' && dd[0].snippet === 'Live stock prices & indices', dd);

// chunking + BM25
const text = '# Overview\nBSE is the oldest stock exchange in Asia. ' + 'word '.repeat(300) + '\n\n# Indices\nThe Sensex tracks thirty large companies listed on the exchange.';
const ch = E.chunk(text, { size: 120, overlap: 20 });
check('chunk: several passages', ch.length >= 3, ch.map(function (c) { return c.words; }));
check('chunk: size respected', ch.every(function (c) { return c.words <= 141; }), ch.map(function (c) { return c.words; }));
check('chunk: heading carried', ch[0].heading === 'Overview' && ch[ch.length - 1].heading === 'Indices', ch.map(function (c) { return c.heading; }));
check('chunk: overlap repeats words', ch[1].text.split(' ').slice(0, 5).join(' ') === ch[0].text.split(' ').slice(-20, -15).join(' '));
check('chunk: empty text', E.chunk('').length === 0);
const idx = E.bm25Index([
    { id: 'a', title: 'Sensex', text: 'The Sensex tracks thirty large companies on the Bombay Stock Exchange.' },
    { id: 'b', title: 'Nifty', text: 'Nifty 50 is the index of the National Stock Exchange of India.' },
    { id: 'c', title: 'Weather', text: 'Rain is expected in Mumbai tomorrow.' }]);
const hits = E.bm25Search(idx, 'which index tracks companies on bombay exchange', 3);
check('bm25: best passage first', hits[0].id === 'a', hits);
check('bm25: unrelated passage not returned', !hits.some(function (h) { return h.id === 'c'; }), hits);
check('bm25: empty query', E.bm25Search(idx, 'the of', 3).length === 0);
check('bestWindow: around the hits', /Sensex/.test(E.bestWindow('x '.repeat(200) + 'The Sensex index rose ' + 'y '.repeat(200), ['sensex'], 60)));

// watch
check('watchDue: never run', E.watchDue({ watch_every: 60, watch_q: 'bse' }, now) === true);
check('watchDue: ran 10 min ago', E.watchDue({ watch_every: 60, watch_q: 'bse', watch_last: new Date(now - 600e3).toISOString() }, now) === false);
check('watchDue: off', E.watchDue({ watch_every: 0, watch_q: 'bse' }, now) === false);
const seen = {}; seen[E.normUrl('https://a.com/1')] = 1;
check('newItems: skips seen pages', E.newItems([{ url: 'https://www.a.com/1/' }, { url: 'https://a.com/2' }], seen).length === 1);
check('toCsv: quotes', E.toCsv(['a', 'b'], [['x,y', 'he said "hi"']]) === 'a,b\r\n"x,y","he said ""hi"""');


// markets
const chart = { chart: { result: [{ meta: { symbol: '^BSESN', shortName: 'S&P BSE SENSEX', currency: 'INR', fullExchangeName: 'BSE', regularMarketPrice: 81500.5, previousClose: 81000, chartPreviousClose: 81000, range: '1d', regularMarketDayHigh: 81600, regularMarketDayLow: 80900, fiftyTwoWeekHigh: 85978, fiftyTwoWeekLow: 71425, regularMarketTime: 1765446000, priceHint: 2,
    currentTradingPeriod: { pre: { start: 1765424100, end: 1765424700 }, regular: { start: 1765424700, end: 1765447200 }, post: { start: 1765447200, end: 1765450800 } } },
    timestamp: [1765424700, 1765425000, 1765425300, 1765425600], indicators: { quote: [{ close: [81050, null, 81300, 81500.5] }] } }], error: null } };
const qt = E.parseChart(chart, 1765440000000);
check('parseChart: price and previous close', qt.price === 81500.5 && qt.prev === 81000, qt);
check('parseChart: change and percent', Math.abs(qt.change - 500.5) < 1e-9 && Math.abs(qt.pct - 0.6179) < 0.001, qt);
check('parseChart: null closes skipped', qt.points.length === 3);
check('parseChart: market open', qt.state === 'open', qt.state);
check('parseChart: closed after hours', E.parseChart(chart, 1765460000000).state === 'closed');
let threw = false; try { E.parseChart({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }); } catch (e) { threw = /delisted/.test(e.message); }
check('parseChart: error explained', threw);
check('fmtNum: thousands and decimals', E.fmtNum(81500.5, 2) === '81,500.50' && E.fmtNum(-1234.5, 1) === '−1,234.5');
check('fmtSigned: plus / minus', E.fmtSigned(500.5, 2) === '+500.50' && E.fmtSigned(-0.62, 2, '%') === '−0.62%');
check('fmtBig: millions', E.fmtBig(12345678) === '12.35M');
const sp = E.sparkPath([{ t: 0, v: 10 }, { t: 1, v: 20 }, { t: 2, v: 15 }], 100, 20, 0, 12);
check('sparkPath: starts bottom-left, peak at top', /^M0\.0 20\.0 L50\.0 0\.0/.test(sp.d), sp.d);
check('sparkPath: reference line inside', sp.refY > 0 && sp.refY < 20, sp.refY);
let al = E.alertCheck({ above: 100 }, 99);
check('alertCheck: below the level, no hit', al.hit === '');
al = E.alertCheck(al.alert, 101);
check('alertCheck: crossing up fires', al.hit === 'above');
al = E.alertCheck(al.alert, 102);
check('alertCheck: fires once', al.hit === '');
al = E.alertCheck(E.alertCheck(al.alert, 95).alert, 100.5);
check('alertCheck: re-arms after going back', al.hit === 'above');
check('alertCheck: below level', E.alertCheck({ below: 50 }, 49).hit === 'below');
check('quotesText: exact numbers', /S&P BSE SENSEX \(\^BSESN\): 81,500\.50 INR, \+500\.50 \(\+0\.62%\)/.test(E.quotesText([qt])), E.quotesText([qt]));

console.log('\n' + (n - bad) + ' / ' + n + ' passed');
process.exit(bad ? 1 : 0);
