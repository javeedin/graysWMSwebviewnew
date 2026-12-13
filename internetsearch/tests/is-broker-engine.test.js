/* Internet Search · trading accounts engine tests (node, no browser). Run: node internetsearch/tests/is-broker-engine.test.js */
'use strict';
const B = require('../is-broker-engine.js');
let n = 0, bad = 0;
function check(name, ok, extra) { n++; if (!ok) { bad++; console.log('FAIL ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra).slice(0, 500) : '')); } else console.log('ok   ' + name); }
const near = (a, b, eps) => a != null && Math.abs(a - b) <= (eps || 1e-9);
const by = (rows, code) => rows.filter(r => r.code === code || r.bcode === code)[0];

// ── the catalog ──
check('catalog: every broker has a name, a way to connect and setup steps', B.BROKERS.length >= 8 && B.BROKERS.every(b => b.k && b.n && /^(oauth|token|file)$/.test(b.how) && b.steps.length >= 3));
check('catalog: every API broker says what it costs and how long a session lasts', B.BROKERS.filter(b => b.how !== 'file').every(b => b.cost && b.life && b.fields.length));
check('catalog: secrets are marked secret (never shown back), sign-in brokers show the redirect address in a step',
    B.BROKERS.every(b => (b.fields || []).filter(f => /secret|token/i.test(f.k)).every(f => f.secret)) &&
    B.BROKERS.filter(b => b.how === 'oauth').every(b => b.steps.some(s => s.copy === 'redirect')));
check('redirects: ICICI 127.0.0.1 over https, FYERS its own page, Angel One (no IPs) and the rest a https name',
    /^https:\/\/127\.0\.0\.1/.test(B.redirectOf('icici')) && /fyers\.in/.test(B.redirectOf('fyers')) && /^https:\/\/[a-z-]+\.example\//.test(B.redirectOf('angel')) && B.redirectOf('zerodha') === B.REDIRECT);

// ── symbols ──
check('cleanCode: NSE:SBIN-EQ / SBIN-EQ / sbin → SBIN; M&M and BAJAJ-AUTO kept; an instrument key is no symbol',
    B.cleanCode('NSE:SBIN-EQ') === 'SBIN' && B.cleanCode('SBIN-EQ') === 'SBIN' && B.cleanCode(' sbin ') === 'SBIN' && B.cleanCode('M&M') === 'M&M' &&
    B.cleanCode('BAJAJ-AUTO') === 'BAJAJ-AUTO' && B.cleanCode('NSE_EQ|INE002A01018') === null && B.cleanCode('') === null);
check('yahoo / isIsin', B.yahoo('TCS') === 'TCS.NS' && B.yahoo(null) === null && B.isIsin('INE002A01018') && !B.isIsin('RELIANCE'));
check('num: Indian grouping, rupee sign, brackets = negative, blanks', B.num('1,25,000.50') === 125000.5 && B.num('₹ 2,450') === 2450 && B.num('(1,200)') === -1200 && B.num('--') === null && B.num('abc') === null);

// ── holdings from each broker ──
const kite = { status: 'success', data: [
    { tradingsymbol: 'INFY', exchange: 'NSE', isin: 'INE009A01021', quantity: 10, t1_quantity: 2, average_price: 1400, last_price: 1500, close_price: 1490, pnl: 1200, day_change: 10 },
    { tradingsymbol: 'SBIN', exchange: 'BSE', isin: 'INE062A01020', quantity: 5, t1_quantity: 0, average_price: 600, last_price: 800, pnl: 1000 },
    { tradingsymbol: 'SBIN', exchange: 'NSE', isin: 'INE062A01020', quantity: 5, t1_quantity: 0, average_price: 700, last_price: 800, pnl: 500 },
    { tradingsymbol: 'IDEA', exchange: 'NSE', isin: 'INE669E01016', quantity: 0, t1_quantity: 0, average_price: 10, last_price: 8 }] };
const hk = B.normHoldings('zerodha', kite);
check('Zerodha: quantity + T1, Yahoo symbol, zero quantities left out', hk.length === 2 && by(hk, 'INFY').qty === 12 && by(hk, 'INFY').t1 === 2 && by(hk, 'INFY').sym === 'INFY.NS' && !by(hk, 'IDEA'), hk);
check('Zerodha: the same stock on NSE and BSE becomes one, average cost weighted', by(hk, 'SBIN').qty === 10 && near(by(hk, 'SBIN').avg, 650) && near(by(hk, 'SBIN').value, 8000), by(hk, 'SBIN'));
const ups = { status: 'success', data: [{ isin: 'INE528G01035', company_name: 'YES BANK LTD.', trading_symbol: 'YESBANK', quantity: 36, t1_quantity: 4, average_price: 18.75, last_price: 17.05, close_price: 17.05, pnl: -61.2, exchange: 'NSE', instrument_token: 'NSE_EQ|INE528G01035' }] };
const hu = B.normHoldings('upstox', ups);
check('Upstox: trading_symbol, company name, quantity + T1', hu.length === 1 && hu[0].code === 'YESBANK' && hu[0].qty === 40 && hu[0].name === 'YES BANK LTD.' && hu[0].avg === 18.75, hu);
const ic = {
    demat: { Success: [{ stock_code: 'RELIND', stock_ISIN: 'INE002A01018', quantity: '20', demat_total_bulk_quantity: '20' }, { stock_code: 'TATSTE', stock_ISIN: 'INE081A01020', quantity: '100' }], Status: 200 },
    portfolio: { Success: [{ stock_code: 'RELIND', exchange_code: 'NSE', quantity: '20', average_price: '2400.5', current_market_price: '2900', unrealized_profit: '9990' },
        { stock_code: 'NIFTY', exchange_code: 'NFO', quantity: '50', average_price: '100' }] } };
const hi = B.normHoldings('icici', ic);
check('ICICI: demat holdings (ISIN) joined to portfolio holdings (average price) by ICICI\'s code; F&O rows left out; matched later by ISIN',
    hi.length === 2 && by(hi, 'RELIND').isin === 'INE002A01018' && by(hi, 'RELIND').avg === 2400.5 && by(hi, 'RELIND').ltp === 2900 && by(hi, 'RELIND').needIsin && by(hi, 'RELIND').code === null &&
    by(hi, 'TATSTE').qty === 100 && by(hi, 'TATSTE').avg == null, hi);
const fy = { s: 'ok', holdings: [{ holdingType: 'HLD', quantity: 10, remainingQuantity: 8, costPrice: 500, ltp: 550, pl: 400, symbol: 'NSE:SBIN-EQ', isin: 'INE062A01020' },
    { holdingType: 'T1', quantity: 2, remainingQuantity: 2, costPrice: 560, ltp: 550, pl: -20, symbol: 'NSE:SBIN-EQ', isin: 'INE062A01020' }] };
const hf = B.normHoldings('fyers', fy);
check('FYERS: remaining quantity (after today\'s sales), the T1 row merged into the same stock', hf.length === 1 && hf[0].code === 'SBIN' && hf[0].qty === 10 && hf[0].t1 === 2 && near(hf[0].avg, (8 * 500 + 2 * 560) / 10), hf);
const an = { status: true, data: { holdings: [{ tradingsymbol: 'TCS-EQ', exchange: 'NSE', isin: 'INE467B01029', quantity: 3, t1quantity: 1, averageprice: 3500, ltp: 3800, close: 3790, profitandloss: 1200 },
    { tradingsymbol: null, exchange: 'NSE', isin: 'INE040A01034', quantity: 4, t1quantity: 0, averageprice: 1500, ltp: 1600 }], totalholding: {} } };
const ha = B.normHoldings('angel', an);
check('Angel One: TCS-EQ → TCS, quantity + T1; a holding without a symbol is matched by ISIN', by(ha, 'TCS').qty === 4 && ha.length === 2 && ha[1].needIsin && ha[1].isin === 'INE040A01034', ha);
const dh = [{ exchange: 'NSE_EQ', tradingSymbol: 'HDFC', isin: 'INE001A01036', totalQty: 7, dpQty: 5, t1Qty: 2, availableQty: 7, avgCostPrice: 2500 }];
const hd = B.normHoldings('dhan', dh);
check('Dhan: a bare array, total quantity, no price in the answer (the planner adds today\'s)', hd.length === 1 && hd[0].code === 'HDFC' && hd[0].qty === 7 && hd[0].ltp == null && hd[0].value === 17500, hd);
check('an empty or broken answer gives no holdings', B.normHoldings('zerodha', null).length === 0 && B.normHoldings('zerodha', { data: 'x' }).length === 0 && B.normHoldings('nobody', kite).length === 0);

// ── funds and profile ──
check('funds: Zerodha equity net / live balance', near(B.normFunds('zerodha', { data: { equity: { net: 12345.5, available: { live_balance: 20000, cash: 1 }, utilised: { debits: 7654.5 } } } }).avail, 12345.5));
check('funds: Upstox available margin, Dhan (its spelling), FYERS by title',
    B.normFunds('upstox', { data: { equity: { available_margin: 999, used_margin: 1 } } }).avail === 999 &&
    B.normFunds('dhan', { availabelBalance: 555, sodLimit: 600, utilizedAmount: 45 }).avail === 555 &&
    B.normFunds('fyers', { s: 'ok', fund_limit: [{ title: 'Available Balance', equityAmount: 777 }, { title: 'Total Balance', equityAmount: 800 }] }).avail === 777);
check('profile: user id and name from each broker\'s field names',
    B.normProfile('zerodha', { data: { user_id: 'AB1234', user_name: 'Asha Rao' } }).id === 'AB1234' && B.normProfile('icici', { Success: { idirect_userid: 'X1', idirect_user_name: 'Y' } }).name === 'Y');

// ── a holdings file ──
const csv = 'Holdings statement as on 12-Dec-2026\n\nSr No,Company Name,Symbol,ISIN,Qty.,Avg. Cost Price,Current Price,Current Value\n' +
    '1,Reliance Industries,RELIANCE,INE002A01018,"1,000",2400.50,2900,"29,00,000"\n2,Tata Steel,TATASTEEL-EQ,INE081A01020,50,120,140,7000\n3,Pledged thing,,,0,10,10,0\n,Total,,,,,,"29,07,000"\n';
const pt = B.parseTable(csv);
check('file: finds the header under a title line, the columns by their names (Qty., Avg. Cost Price, Current Price)', pt.head === 2 && pt.cols.code === 2 && pt.cols.isin === 3 && pt.cols.qty === 4 && pt.cols.avg === 5 && pt.cols.ltp === 6, pt.cols);
check('file: Indian grouping in quotes, -EQ removed, the zero row and the total row skipped', pt.rows.length === 2 && pt.rows[0].qty === 1000 && pt.rows[0].avg === 2400.5 && pt.rows[1].code === 'TATASTEEL' && pt.rows[0].name === 'Reliance Industries', pt);
const tsv = 'Instrument\tQty.\tAvg. cost\tLTP\tCur. val\nINFY\t12\t1,400.00\t1,500.00\t18000\nHDFCBANK\t3\t1600\t1700\t5100';
const pt2 = B.parseTable(tsv);
check('file: Kite Console style pasted from Excel (tabs)', pt2.rows.length === 2 && pt2.rows[0].code === 'INFY' && pt2.rows[0].avg === 1400 && pt2.rows[1].ltp === 1700, pt2);
const pt3 = B.parseTable([['Scrip Name', 'ISIN', 'Free Qty', 'Pledged Qty'], ['HDFC Bank', 'INE040A01034', 10, 2]]);
check('file: rows from Excel, a name + ISIN only (matched by ISIN later), the pledged column not taken for the quantity', pt3.rows.length === 1 && pt3.rows[0].qty === 10 && pt3.rows[0].needIsin && pt3.cols.qty === 2 && /average price/.test(pt3.warnings.join(' ')), pt3);
const pt4 = B.parseTable('foo,bar\n1,2');
check('file: no stock / quantity columns → a clear message, nothing invented', pt4.rows.length === 0 && pt4.head === -1 && /pick the columns/.test(pt4.warnings[0]));
const pt5 = B.parseTable(tsv, { qty: 0, code: 1 });
check('file: your own column choice wins', pt5.cols.qty === 0 && pt5.cols.code === 1);

// ── the plan against the account ──
const pos = { 'INFY.NS': { qty: 10, avg: 1400 }, 'TCS.NS': { qty: 4, avg: 3500 }, 'SBIN.NS': { qty: 20, avg: 600 } };
const hold = [{ sym: 'INFY.NS', code: 'INFY', qty: 12, avg: 1416.67, ltp: 1500 }, { sym: 'TCS.NS', code: 'TCS', qty: 4, avg: 3500, ltp: 3800 },
    { sym: 'SBIN.NS', code: 'SBIN', qty: 15, avg: 600, ltp: 800 }, { sym: 'ITC.NS', code: 'ITC', qty: 100, avg: 400, ltp: 420 }];
const rec = B.reconcile(pos, ['INFY.NS', 'TCS.NS', 'SBIN.NS', 'HDFCBANK.NS'], hold);
const rr = s => rec.rows.filter(r => r.sym === s)[0];
check('reconcile: same / more / less / none, and holdings outside the plan listed apart',
    rr('TCS.NS').st === 'same' && rr('INFY.NS').st === 'more' && rr('INFY.NS').diff === 2 && rr('SBIN.NS').st === 'less' && rr('SBIN.NS').diff === -5 && rr('HDFCBANK.NS').st === 'none' &&
    rec.extra.length === 1 && rec.extra[0].code === 'ITC' && rec.same === 1 && rec.differ === 2, rec);
const rec2 = B.reconcile({ 'WIPRO.NS': { qty: 5, avg: 300 } }, [], []);
check('reconcile: a stock the plan holds and the account does not = missing', rec2.rows[0].st === 'missing' && rec2.nMissing === 1);
check('impliedPrice: the 2 shares bought since cost (12 × 1416.67 − 10 × 1400) / 2 = 1500', near(B.impliedPrice(rr('INFY.NS')), 1500, 0.1));
check('impliedPrice: an absurd result (a split, a bonus) is not used', B.impliedPrice({ diff: 10, planQty: 10, planAvg: 1000, brkQty: 20, brkAvg: 500, ltp: 520 }) === null);
const adj = B.adjustTrades(rec, 20000, s => ({ 'INFY.NS': 1510, 'SBIN.NS': 805, 'TCS.NS': 3800 })[s]);
check('adjustTrades: BUY 2 INFY at the price read from the average cost, SELL 5 SBIN at today\'s price, nothing for the matching ones',
    adj.length === 2 && adj[0].side === 'BUY' && adj[0].qty === 2 && near(adj[0].price, 1500, 0.05) && adj[1].side === 'SELL' && adj[1].qty === 5 && adj[1].price === 805, adj);
check('adjustTrades: at today\'s price when asked, only the stocks ticked', B.adjustTrades(rec, 1, () => 1510, { at: 'today', only: ['INFY.NS'] }).map(t => t.price + t.sym).join() === '1510INFY.NS');

// ── orders ──
const bk = B.kiteBasket([{ sym: 'INFY.NS', side: 'BUY', qty: 3.7, price: 1501.23 }, { code: 'SBIN', side: 'SELL', qty: 5 }, { sym: 'X.NS', side: 'BUY', qty: 0 }]);
check('kiteBasket: NSE CNC, LIMIT at the price on the 5-paise tick, MARKET without a price, whole shares, nothing for 0',
    bk.length === 2 && bk[0].tradingsymbol === 'INFY' && bk[0].order_type === 'LIMIT' && bk[0].price === 1501.25 && bk[0].quantity === 3 && bk[0].product === 'CNC' && bk[0].variety === 'regular' &&
    bk[1].order_type === 'MARKET' && bk[1].transaction_type === 'SELL' && bk[1].price === undefined, bk);
check('kiteBasket: MARKET for every order when chosen', B.kiteBasket([{ sym: 'INFY.NS', side: 'BUY', qty: 1, price: 10 }], { type: 'MARKET' })[0].order_type === 'MARKET');
check('orderText: one line per order, tab-separated', B.orderText([{ sym: 'INFY.NS', side: 'BUY', qty: 2, price: 1500 }]) === 'BUY\tINFY\tNSE\t2\t1500.00\tCNC (delivery)');

// ── the session ──
const now = new Date(2026, 11, 13, 22, 0).getTime();
check('tokenState: connected until a time tomorrow / ends soon / ended / not signed in / file',
    B.tokenState({ how: 'oauth', hasToken: true, expiresAt: now + 8 * 3600000 }, now).k === 'on' && /tomorrow/.test(B.tokenState({ how: 'oauth', hasToken: true, expiresAt: now + 8 * 3600000 }, now).text) &&
    B.tokenState({ how: 'oauth', hasToken: true, expiresAt: now + 1800000 }, now).k === 'soon' && B.tokenState({ how: 'oauth', hasToken: true, expiresAt: now - 1 }, now).k === 'off' &&
    B.tokenState({ how: 'oauth', hasToken: false }, now).k === 'off' && B.tokenState({ how: 'token', hasToken: false }).text.indexOf('paste') > 0 &&
    B.tokenState({ how: 'file', lastSync: 1 }).k === 'file' && B.tokenState(null).k === 'none');
check('mask: a client ID shows its first and last 2', B.mask('AB1234') === 'AB••34' && B.mask('X1') === 'X1');

console.log('\n' + (n - bad) + ' of ' + n + ' passed');
process.exit(bad ? 1 : 0);
