/* Internet Search · live prices engine tests (node, no browser). Run: node internetsearch/tests/is-live.test.js */
'use strict';
const L = require('../is-live.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 500) : '')); } else console.log('ok   ' + name); }
// an IST wall-clock time as ms (IST = UTC+5:30)
const ist = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 330 * 60000;

// ── market hours ──
const mon10 = L.market(ist(2026, 12, 14, 10, 0)), mon9 = L.market(ist(2026, 12, 14, 9, 5)), mon8 = L.market(ist(2026, 12, 14, 8, 0));
check('market: Monday 10:00 IST is open, closes 15:30', mon10.open && mon10.state === 'open' && /closes 15:30/.test(mon10.label) && mon10.close === ist(2026, 12, 14, 15, 30));
check('market: 9:05 is pre-open (not open), trading starts 9:15 today', !mon9.open && mon9.state === 'pre' && mon9.nextOpen === ist(2026, 12, 14, 9, 15));
check('market: 8:00 is closed and opens today 9:15', mon8.state === 'before' && /opens today 9:15/.test(mon8.label));
check('market: 15:29 open, 15:30 closed (opens tomorrow 9:15)', L.market(ist(2026, 12, 14, 15, 29)).open && !L.market(ist(2026, 12, 14, 15, 30)).open &&
    /opens tomorrow 9:15/.test(L.market(ist(2026, 12, 14, 15, 30)).label) && L.market(ist(2026, 12, 14, 15, 30)).nextOpen === ist(2026, 12, 15, 9, 15));
const fri = L.market(ist(2026, 12, 18, 16, 0)), sat = L.market(ist(2026, 12, 19, 11, 0)), sun = L.market(ist(2026, 12, 20, 23, 50));
check('market: Friday after the close → opens Mon 9:15', fri.state === 'after' && fri.nextOpen === ist(2026, 12, 21, 9, 15) && /opens Mon 9:15/.test(fri.label), fri);
check('market: Saturday and late Sunday are the weekend → Monday', sat.state === 'weekend' && sat.nextOpen === ist(2026, 12, 21, 9, 15) && sun.state === 'weekend' && /opens tomorrow 9:15/.test(sun.label), [sat, sun]);
check('market: IST, not the PC\'s clock — 04:00 UTC Monday is 9:30 IST, open', L.market(Date.UTC(2026, 11, 14, 4, 0)).open);

// ── schedule ──
check('every: off / 1 s / 15 min; an unknown choice reads as off', L.everyOf('off').s === 0 && L.everyOf('1').s === 1 && L.everyOf(900).s === 900 && L.everyOf('7').k === 'off');
check('period: every second from a broker = 1 s; Yahoo never faster than 5 s', L.period('1', 'broker', 0) === 1000 && L.period('1', 'yahoo', 0) === 5000 && L.period('15', 'yahoo', 0) === 15000 && L.period('off', 'broker', 0) === null);
check('period: failures back off (doubling, at most 2 minutes)', L.period('5', 'broker', 1) === 10000 && L.period('5', 'broker', 3) === 40000 && L.period('60', 'broker', 5) === 120000);
const open = ist(2026, 12, 14, 11, 0), closed = ist(2026, 12, 14, 20, 0);
check('plan: off does nothing; Refresh runs even when off or closed', L.plan({ every: 'off', syms: 5, now: open }).act === 'off' && L.plan({ every: 'off', manual: true, syms: 5, now: closed }).act === 'run');
check('plan: nothing on screen → idle (looked at again in 3 s); a hidden window → paused', L.plan({ every: '5', syms: 0, now: open }).act === 'idle' && L.plan({ every: '5', syms: 0, now: open }).wait === 3000 &&
    L.plan({ every: '5', syms: 4, hidden: true, now: open }).act === 'paused');
const pc = L.plan({ every: '5', syms: 4, now: closed });
check('plan: market closed → wait (30 s … 15 min), unless "keep refreshing when closed"', pc.act === 'closed' && pc.wait === 15 * 60000 && L.plan({ every: '5', syms: 4, now: closed, keepClosed: true }).act === 'run' &&
    L.plan({ every: '5', syms: 4, now: ist(2026, 12, 14, 9, 14, 50) }).wait >= 30000);
check('plan: open market, something on screen → run', L.plan({ every: '1', syms: 3, now: open }).act === 'run');

// ── the price book ──
const PX = {};
let ch = L.merge(PX, { 'TCS.NS': { ltp: 4000, prev: 3950, t: 1 }, 'INFY.NS': { ltp: 1500, t: 1 }, 'BAD.NS': { ltp: 0 } }, 'upstox', 1000);
check('merge: new prices are changes; a zero price is ignored', ch.length === 2 && PX['TCS.NS'].ltp === 4000 && PX['TCS.NS'].src === 'upstox' && !PX['BAD.NS']);
ch = L.merge(PX, { 'TCS.NS': { ltp: 4000 }, 'INFY.NS': { ltp: 1510, prev: 1490 } }, 'stream', 2000);
check('merge: the same price is no change; a quote without a previous close keeps the known one', ch.length === 1 && ch[0].sym === 'INFY.NS' && ch[0].from === 1500 && ch[0].to === 1510 && PX['TCS.NS'].prev === 3950 && PX['INFY.NS'].prev === 1490);
check('fresh: a price read 21 hours ago is too old', L.fresh(PX['TCS.NS'], 2000 + 3600000) && !L.fresh(PX['TCS.NS'], 2000 + 21 * 3600000) && !L.fresh(null, 0));

// ── Yahoo ──
const spark = { spark: { result: [
    { symbol: 'RELIANCE.NS', response: [{ meta: { regularMarketPrice: 2950.5, chartPreviousClose: 2920, previousClose: 2921.1, regularMarketTime: 1765700000 } }] },
    { symbol: 'TCS.NS', response: [{ meta: { regularMarketPrice: 4000, chartPreviousClose: 3990 } }] },
    { symbol: 'NOPE.NS', response: [{ meta: {} }] }, { symbol: 'X.NS' }] } };
const sp = L.parseSpark(spark);
check('Yahoo spark: price, the previous close (previousClose first), time', sp['RELIANCE.NS'].ltp === 2950.5 && sp['RELIANCE.NS'].prev === 2921.1 && sp['RELIANCE.NS'].t === 1765700000000 && sp['TCS.NS'].prev === 3990);
check('Yahoo spark: symbols without a price are left out; a broken answer is empty', !sp['NOPE.NS'] && !sp['X.NS'] && Object.keys(L.parseSpark(null)).length === 0 && Object.keys(L.parseSpark({ spark: {} })).length === 0);

// ── Nifty and the day's change ──
check('niftyNow: the same money in Nifty moves with Nifty since its last close', Math.abs(L.niftyNow(100000, 24000, 24240) - 101000) < 1e-6 && L.niftyNow(100000, 24000, null) === 100000 && L.niftyNow(null, 1, 2) === null);
const PX2 = {}; L.merge(PX2, { 'A.NS': { ltp: 110, prev: 100 }, 'B.NS': { ltp: 45, prev: 50 }, 'C.NS': { ltp: 10 } }, 'x', 5000);
const dc = L.dayChange([{ sym: 'A.NS', qty: 10 }, { sym: 'B.NS', qty: 4 }, { sym: 'C.NS', qty: 100 }, { sym: 'D.NS', qty: 5 }], PX2, 6000);
check('dayChange: qty × (price − previous close) over the stocks priced live with a previous close', dc.amt === 10 * 10 + 4 * -5 && dc.base === 1000 + 200 && dc.n === 2 && Math.abs(dc.pct - 80 / 1200) < 1e-12, dc);
check('dayChange: nothing priced → null', L.dayChange([{ sym: 'Z.NS', qty: 1 }], PX2, 6000) === null && L.dayChange([], PX2, 6000) === null);

// ── where the prices come from ──
const accts = [
    { id: 'z', broker: 'zerodha', connected: true, live: { rest: true, stream: true } },
    { id: 'u', broker: 'upstox', connected: false, live: { rest: true, stream: true } },
    { id: 'f', broker: 'fyers', connected: true, live: { rest: true, stream: false } },
    { id: 'i', broker: 'icici', connected: true, live: { rest: false } }];
check('source: automatic = a connected account that gives prices, Zerodha last (its free plan has none)', L.pickSource('auto', accts, {}).id === 'f');
check('source: an account that said no this session is skipped', L.pickSource('auto', accts, { f: 'no data' }).id === 'z' && L.pickSource('auto', accts, { f: 1, z: 1 }) === null);
check('source: a chosen account only when connected and able; Yahoo only = none', L.pickSource('z', accts, {}).id === 'z' && L.pickSource('u', accts, {}) === null && L.pickSource('i', accts, {}) === null && L.pickSource('yahoo', accts, {}) === null);
check('batches: 45 symbols in 20s', JSON.stringify(L.batches(Array.from({ length: 45 }, (_, i) => i), 20).map(b => b.length)) === '[20,20,5]');

console.log('\n' + (n - bad) + ' / ' + n + ' passed');
process.exit(bad ? 1 : 0);
