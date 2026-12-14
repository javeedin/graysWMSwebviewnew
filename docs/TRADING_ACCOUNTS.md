# Trading accounts in the Buy & sell planner

Internet Search › **Buy & sell** › **Trading accounts** connects your demat / trading accounts
(Zerodha, ICICI Direct, Upstox, FYERS, Angel One, Dhan; Axis Direct and every other broker by
holdings file) to the planner. Once an account is connected the planner:

- reads its **holdings, positions and funds**;
- shows on every plan card and every row of the list **which account the plan is linked to**;
- compares the plan with the account (*Plan vs account*) and records what differs in one click;
- turns the holdings into a plan (*Make a plan* — the stocks keep their shares, the planner adds the
  futures, stops, targets and calls);
- sends a buy or rebalance list to **Kite as a basket** (Zerodha), or copies it for any other broker.

**It never places an order.** The API calls are read-only. A Kite basket only opens Kite with the
orders filled in; you check each order and place it yourself.

## Where things are kept

| What | Where |
|---|---|
| API key, secret, access token / session | On this PC only, encrypted for your Windows user (DPAPI) in `%APPDATA%\GraysWMS\Brokers\accounts.json`. The page never sees them; they are only ever sent to your broker. |
| The last holdings read | On this PC (the encrypted WMS 2.0 DuckDB file, tables `w2_bk_hold`, `w2_bk_files`), so the page opens with them. |
| Which account a plan is linked to | In the plan itself (`w2_sx_plans`). |

Brokers end API sessions every day (SEBI rule). Press **Sign in** once a day; the card turns red with
the reason when a session has ended, and the Trading accounts button gets an amber dot.

## How signing in works

You sign in on the broker's **own login page**, in a window of this app. When you log in, the broker
sends the window to the *redirect address* you registered; the app catches that address (nothing has
to run there) and exchanges the one-time code for a session. The window closes by itself.

If the window cannot be used, sign in in your browser and **paste the address the browser ended on**
into the waiting dialog — the app reads the code from it.

## Connect each broker

In the planner: **Trading accounts › Add a trading account**, pick the broker. The dialog shows the
same steps as below, with a **Copy** button for the redirect address and links that open in your
browser.

### Zerodha (Kite Connect)

- **Cost:** Personal plan free (holdings, positions, funds, orders — all the planner needs). The Connect plan (₹500 a month) adds live market data.
- **Session:** ends at 6:00 AM every day.
- **Redirect address:** `https://grays-wms.example/broker/callback`

1. Open the Kite Connect developer site (https://developers.kite.trade/signup) and sign up / log in — a separate developer login; use your Zerodha client ID.
2. **My Apps › Create new app**. Choose the **Personal** plan. App name e.g. *Grays planner*; Zerodha client ID: yours.
3. **Redirect URL:** paste the address above exactly. Postback URL: leave empty.
4. Create the app, open it, copy the **API key** and **API secret** into the dialog.
5. **Save & sign in.** Log in with user ID, password and TOTP in the window that opens.

Orders: *Open in Kite* sends the plan's buy list or a rebalance as a Kite basket (limit orders on
NSE, delivery / CNC by default; market orders can be chosen). Nothing is placed until you place it.

### ICICI Direct (Breeze API)

- **Cost:** free. **Session:** until midnight (or 24 hours).
- **Redirect address:** `https://127.0.0.1:5089/broker/callback` (ICICI wants https; nothing has to run there).

1. Open https://api.icicidirect.com/apiuser/home and log in with your ICICI Direct user ID and password.
2. **Register an App** with an app name and the redirect address above.
3. ICICI asks for a **static IP**: give your internet connection's public IP. Orders must come from
   it (the planner only reads). If ICICI refuses the reads from this PC, check this first.
4. **View Apps:** copy the **App key** and the **Secret key** into the dialog.
5. **Save & sign in.** Log in (user ID, password, date of birth / OTP) in the window that opens.

ICICI names stocks with its own short codes (RELIND for Reliance). The planner matches them to NSE
symbols by ISIN (looked up once and kept on this PC).

### Upstox

- **Cost:** free. **Session:** ends at 3:30 AM every day.
- **Redirect address:** `https://grays-wms.example/broker/callback`

1. Log in to Upstox › Developer API › Apps (https://account.upstox.com/developer/apps).
2. **New app**: an app name and the redirect address above. Postback URL: leave empty.
3. Accept the terms, create it, copy the **API key** and **API secret** into the dialog.
4. **Save & sign in** (mobile, OTP, PIN).

### FYERS

- **Cost:** free. **Session:** ends early every morning.
- **Redirect address:** `https://trade.fyers.in/api-login/redirect-uri/index.html` (FYERS' own landing page — the app catches it before it loads).

1. Log in to the FYERS API dashboard (https://myapi.fyers.in/dashboard) › **Create App**.
2. App name of your choice, the redirect address above; tick the permissions Profile, Funds, Holdings and Positions.
3. Copy the **App ID** and **Secret ID** into the dialog.
4. **Save & sign in.**

### Angel One (SmartAPI)

- **Cost:** free. **Session:** about a day.
- **Redirect address:** `https://grays-wms.example/broker/callback` (Angel One wants https and no IP address).

1. Sign up / log in on SmartAPI (https://smartapi.angelbroking.com/signup) with your client code.
2. **Create an app** of type *Trading APIs* with the redirect address above. Postback URL: leave empty.
3. Copy the **API key** into the dialog (the secret is not needed).
4. **Save & sign in.**

### Dhan (DhanHQ)

- **Cost:** free. **Session:** an access token made on Dhan web lasts 24 hours.
- No redirect address — a token is pasted.

1. Log in to https://web.dhan.co.
2. **My Profile › Access DhanHQ APIs › Generate access token** (any app name).
3. Copy your **client ID** and the **access token** into the dialog and press **Save & test**.

Dhan's holdings carry no live price; the planner fills it from the last NSE close it has (marked `*`).

### Axis Direct — holdings file

Axis Securities has a RAPID API only on request (api@axissecurities.in), not self-service, so Axis
works by file:

1. Log in at https://simplehai.axisdirect.in and open **Holdings** (Portfolio).
2. Use the **Excel** icon above the holdings table (or Reports & Services › Holding Statement › Excel).
3. Drop the file into the dialog, or open it in Excel and paste the table.

### Any other broker — holdings file

Kotak Neo, Groww, HDFC Securities, Motilal Oswal, 5paisa, Paytm Money, SBI Securities … or your
CDSL / NSDL holding statement:

1. In the broker's website or app open **Holdings / Portfolio** and **Download** it as Excel (.xlsx) or CSV.
2. Drop it into the dialog or paste the table.

The planner finds the symbol (or ISIN, or name), quantity, average cost and price columns by itself;
each can be corrected in the dialog before **Import**. Totals rows and rows without a quantity are
left out. Old `.xls` files must be saved as `.xlsx` or CSV first. Import a fresh file whenever you
want the planner to see your latest holdings.

## Using it with plans

- **Link** an account to a plan from the card (*Link one*), the list's *Trading account* column, or
  the plan's tracker. The card then shows the broker's badge, the account name and whether it is
  connected.
- **My plans** has **Cards | List**, kind chips (Planned / Paper / Real money), a search box (plan
  name or a stock), an account filter, sort, and totals per kind.
- **Plan vs account** (in a linked plan's tracker): stock by stock, what the plan says and what the
  account holds. *Record the differences in the plan* adds the trades you made outside the planner
  (the price of shares bought since is worked out from the change in the average cost, or today's
  price).
- **A planned plan you bought for real**: *I bought them — fill in from my account* fills the
  confirm-buy dialog with the shares and prices from the account.
- **Make a plan** from an account's holdings: tick the stocks, give a goal; the plan starts with what
  they are worth today.
- **Holdings the planner does not follow** (no call, cannot be planned): *Follow* adds them to the
  Sectors tab as a theme *My holdings*, so they get prices and calls.

## Live prices — Refresh and Auto-refresh

My plans, an opened plan and the Trading accounts page have the same controls at the top:
**Refresh** (read the prices now), **Auto-refresh** (Off · every second · 5 s · 15 s · 30 s · 1 min ·
5 min · 15 min, remembered on this PC), a status pill (LIVE · source · time, and Nifty now) and a
sources button. The worth, profit, *vs Nifty*, *today* and the holdings' prices change in place, with
a short green / red flash — the page is not redrawn, so the scroll, the search box and the row order
stay as they are.

Where the prices come from (sources button → *Automatic* picks the first that works):

| Source | Prices | Every second | Cost |
|---|---|---|---|
| Upstox | quotes (`/v3/market-quote/ltp`) | stream (market-data feed v3) | free with the API |
| FYERS | quotes (`/data/quotes`) | quote calls every second | free with the API |
| Angel One | quotes (`/market/v1/quote`) | SmartStream | free with SmartAPI — sign in once more so the app gets the feed token |
| Dhan | quotes (`/v2/marketfeed/ohlc`) | live market feed | the Data API add-on |
| Zerodha | quotes (`/quote/ohlc`) | Kite ticker | the Kite Connect plan (₹500 a month) — the free Personal plan has no prices |
| ICICI Direct | — | — | Breeze answers one stock per call, so Yahoo is used |
| Yahoo (no account) | spark / chart | every 5 seconds at most | free; may lag the exchange by a few minutes |

How every-second prices work: the **app** (never the page) asks the broker for the last traded price
of every stock on screen and Nifty in one call — at most one call a second per account (Kite and
Dhan allow one). With *every second* and a broker that streams, the app opens the broker's
market-data stream once and keeps the last price of each stock as trades happen; the page reads it
every second. If no price comes through in 15 seconds, or the broker refuses the stream, the page
switches to quote calls every second by itself (the pill's tooltip says why). Upstox, Angel One and
Dhan name stocks by their own keys: the app downloads each broker's list of instruments once a day
into `%APPDATA%\GraysWMS\Brokers\master_<broker>.json`.

Prices are read only while one of those pages is on screen, the window is visible and the market is
open (Mon–Fri 9:15–15:30 IST; NSE holidays are not known — prices simply do not change then), unless
*Keep refreshing when the market is closed* is ticked. **Refresh** always reads once. While prices
are live, amounts are shown in full rupees (₹10,17,145) so every tick shows, and paper trades
(buy, sell, rebalance) use the live price — the dialog says which price and when.

## Troubleshooting

| You see | Do this |
|---|---|
| *Session ended* / red card | Press **Sign in** — brokers end sessions daily. |
| The login window says the redirect address is wrong | The address registered with the broker must match the one in the dialog exactly (Copy it again). *Advanced* in the dialog lets you use another registered address. |
| The window cannot catch the address | Sign in in the browser and paste the final address into the waiting dialog. |
| ICICI: reads refused | The static IP registered with the app must be this PC's internet IP. |
| *Saved, but … refused the key / token* | The key or token was mistyped or has expired; edit the account and paste it again. |
| *Update the app to sign in to a broker* | The WMS app is older than this page; files still work. |
| A stock shows *not followed* | Use **Follow** in the holdings banner. |
| The pill says *Yahoo* although an account is connected | Hover the pill: the account said no (e.g. Zerodha's Personal plan has no prices, Dhan's Data API is off) or its session ended. |
| *LIVE* but the stream failed | The tooltip names the reason; quote calls every second carry on. Angel One: sign in once more. |
| Nothing refreshes | The market is closed or the window is hidden — see the pill; tick *Keep refreshing when the market is closed*, or press **Refresh**. |

**API log** (on the accounts page) lists every call made to a broker — time, account, what, status,
duration, size, error — never the answers or the keys.
