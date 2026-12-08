# Cancel Lines hotfix (no new release needed)

**Problem.** In WMS › Order Transactions › Sales Order Lines › *Cancel Lines in Oracle Fusion*, older
releases send

```
PATCH …/salesOrdersForOrderHub/OPS:<order number>
```

`OPS:<number>` is the key of orders that were created from the OPS source system only. An order from
another source (e.g. `IPOP-300000377`) has no such key, so Fusion answers **404 – HTTP Error: NotFound**
and nothing is cancelled.

**Fix.** The current `wms/app.js` (commit 5a7b549) looks the order up in Fusion first
(`salesOrdersForOrderHub?q=OrderNumber='…'`) and sends the PATCH to the key Fusion returns (`OrderKey`,
else `HeaderId`). It also checks that the ticked lines are on the order, reads them again afterwards, and
shows the full API call behind the **API** button. This folder brings that same code to PCs that still run
an older release, **without a new installer and without changing the exe**.

## Install on a PC

1. Copy this folder to the PC (or open it from a shared drive).
2. Double-click **`install-hotfix.bat`**.
3. Close and reopen the WMS page (or the app).

The script:

- finds the installed WMS (`C:\fusion\fusionclientweb\graysWMSwebviewnew\wms`, else
  `C:\fusion\fusionclientweb\wms`; another folder: `install-hotfix.bat -Path "D:\…\graysWMSwebviewnew"`);
- copies `cancel-lines-hotfix.js` into `wms\`;
- adds one line before `</body>` of `wms\index.html`, `wms\picker-view.html` and `wms2\index.html`, after a
  backup (`*.bak-clhotfix-<time>`).

Running it again changes nothing. To undo it, double-click **`uninstall-hotfix.bat`**.

The next full release replaces those pages, so the line goes away by itself. If a page still loads
the hotfix while its own `app.js` already has the fix, the hotfix does nothing (the console says
*hotfix not applied*).

## How it works

`app.js` creates its Cancel Lines functions when the page has loaded (`DOMContentLoaded`). The
hotfix runs after that, replaces `showCancelLinesPopup` / `cancelLinesInFusion`, and adds the new
helpers. If code loaded later sets the old functions again (for example, the WMS 2.0 copies that the
Picker Monitor loads on a click), a capture-phase click listener puts the fix back before the
button's `onclick` runs. The old exe does not send the HTTP status to the page, so the status is read
from Fusion's `ErrorCode` (`HTTP_404` …) instead.

To check it is active: in DevTools, `window.__clHotfix` is `"applied"`.

## Rebuild

`cancel-lines-hotfix.js` is generated from the Cancel Lines block of `wms/app.js`:

```
node tools/hotfix/cancel-lines/build-hotfix.js           # write it
node tools/hotfix/cancel-lines/build-hotfix.js --check   # is it current?
```

Tested in headless Chromium on the real old pages (git `5a7b549~1`) with a fake desktop host and a
fake Fusion. Without the hotfix the old page sends `OPS:IPOP-300000377` and shows NotFound. With it,
the PATCH goes to the order's real key and the line reads Cancelled. Also tested:

- an order that is not in Fusion: nothing is sent;
- WMS 2.0, and the Picker Monitor loading the old copies later;
- the new release: the hotfix stays out of the way.
