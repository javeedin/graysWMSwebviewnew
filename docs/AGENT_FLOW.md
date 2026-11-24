# Agent Flow — build, schedule and watch AI agents

Agent Flow (Home › AI › **Agent Flow**, `agentflow/index.html`) is a visual builder for automations ("agents"):
steps on a canvas, connected left to right, run by the app — by hand, on a schedule, or by another flow.

## The screens

| Tab | What it is for |
|---|---|
| **Studio** | Flows list · node palette · canvas · settings of the selected node · run console (run log, formatted output, variables, problems) |
| **Monitor** | Every run of every PC: KPIs, runs per day by status, health per flow, the runs list; a run opens with its steps, times, roads taken, variables and people steps — Retry, Run again, Stop, Show on the canvas |
| **Needs you** | People steps waiting for an answer (from any PC): approve / reject, fill the form, edit and approve a draft |
| **Schedules** | Which PC runs the schedules, this PC on / off, every scheduled flow with its next and last run |
| **Templates** | Nine starter flows (MRA watchdog, retry failed MRA orders, daily digest, triage, data analyst agent, Python analysis, for each, approval before a change, Fusion lookup with a guardrail) |

## Building

- **Drag** a node from the palette onto the canvas, or **click** it to add it after the selected node (already connected).
- **Connect**: drag from an output dot to another node. **Click** an output dot (or drop a connection on empty space) to pick the next step from a list — it is placed and connected for you.
- **Roads are labelled** on the connection and on the node: If / Else → **Yes** (green) / **No** (red); Switch and AI Router → one output per case + *default* / *other*; For each → **each** / **done**; Approval / Human review → **approved** / **rejected**; Check → **pass** / **fail**; a node set to *Go to the error output* gets an **error** road (orange, dashed).
- Hover a connection: **+** inserts a step in the middle, **×** deletes it.
- Shift + drag selects several nodes; Ctrl+C / Ctrl+V copy (also into another flow); Ctrl+D duplicate; Del delete; Ctrl+Z / Ctrl+Y undo / redo; F fits; Ctrl+S save; Ctrl+Enter run. **Tidy up** arranges the flow left to right.
- The panel button (left of the name) gives the canvas more room: no flows list, the palette as an icon rail.
- Unsaved changes are kept on this PC and offered back when you open the flow again.

### Variables

Every node saves its result in a variable (*Save … in*). Later nodes use it in any text: `{rows}`, `{rows.length}`, `{rows[0].ORDER_NUMBER}`, `{reply}`, `{data.amount}`. The **{ }** button next to a field lists every variable the node can use (and, after a run, the columns it saw).

Filters: `{name|sql}` (a quoted SQL literal — always use it for text in SQL), `{orders|csv}` (for `IN (…)`), `{rows|table}` (Markdown table for prompts), `{rows|htmltable}` (for e-mails), `{v|default:none}`, `{x|upper}`, `{rows|sum:AMOUNT}`, `{rows|pluck:NAME}`, `{x|json}`. Built in: `{$today}` `{$tomorrow}` `{$now}` `{$user}` `{$pod}` `{$runId}` `{$flow}`, `{$error}` (after an error road), `{$decision.by}` / `{$decision.comment}` (after a people step).

## The nodes

| Group | Nodes |
|---|---|
| Trigger | **Start** (inputs asked at Run, given by the schedule or a parent flow) |
| AI & agents | **AI Agent** (text or JSON; with tools — read APEX SQL, read Fusion SQL, web GET, memory, other flows — it works step by step as an agent), **AI Router** (picks one category → one road each), **AI Extract** (free text → typed fields) |
| Data | **APEX SQL (read)**, **Fusion SQL (read)**, **APEX SQL (write)** (asks a person first unless switched off), **HTTP / REST**, **Fusion REST** (GET / POST / PATCH with the app's Fusion user), **Memory** (kept between runs) |
| Code & transform | **Python** (pandas, matplotlib …; `vars` in, `result` out, `output.csv` → rows, the first `.png` → image; AI admins only), **JavaScript** (sealed sandbox), **Set variables**, **Transform list** (filter, sort, keep columns, first N, unique, group & total, map, join — no code) |
| Logic & flow | **If / Else** (rules, or a JS expression), **Switch**, **For each** (collects a value per round), **Parallel**, **Wait**, **Run workflow** (another flow as one step), **Check (guardrail)** |
| People | **Approval**, **Ask a person** (a form), **Human review** (edit a draft, then approve) |
| Warehouse & MRA | **MRA interface** — sends orders to the Mauritius Revenue Authority through the app's own MRA processor (see below) |
| Send & finish | **Send e-mail** (the mail setup of this PC: Outlook / Microsoft 365 / SMTP), **Teams / alert**, **Log**, **End** (output + success / failed) |
| Canvas | **Sticky note** |

**Run settings** (every node): retries with a growing wait, a time limit, and what happens when it still fails — stop the run, carry on with an empty output, or take the **error** road. *Skip this node* passes straight through.

## MRA interface node

The **MRA interface** node (Warehouse & MRA) is the only way a flow sends orders to MRA — there is no MRA REST address to call. It runs the same processor as the WMS (`MRAProcessor`, through the host action `afMra`):

- **Orders**: a list of rows (`{rows}`, the order number read from the column you name — ORDER_NUMBER by default), one row, or numbers separated by commas / new lines. One node over the whole list is quicker than one per order (4 orders at a time).
- The Fusion user stays in the app; an order MRA already has (SUCCESS / ALREADY_DONE in WMS_MRA_INTERFACE_STATUS) is **never sent again**; every try writes its own row there with source **AGENTFLOW**; after two MRA gateway problems in a row the rest are *not sent* (safe to retry).
- **A person approves the list first** (on by default); **follows the WMS › MRA Interface switch** (sends nothing while it is OFF); a safety limit refuses more orders than you set (default 50, at most 200); the AI pause switch stops it; every order is audited (AGENTFLOW / mra_interface).
- The run log shows one line per order as it finishes (green: interfaced with the IRN / already in MRA / not required; red: failed with the reason). The result `{mra}` holds the counts, `results` (order, status, IRN, message) and `failedOrders`.
- Roads: **all done** and **some failed** — when *some failed* is not connected the node fails with the orders and reasons.
- Template **Retry failed MRA orders** = orders whose latest try failed in the last N days on this pod → approval → MRA → Teams for what still fails.
- An HTTP node with a made-up address (REPLACE-ME, example.com …) is flagged in **Problems**; one for MRA gets **Replace with the MRA interface node**, which turns it into the real node in place (order number taken from the body, e.g. `{ord.ORDER_NUMBER}`; no second approval per order when an Approval before the loop already covers the list). Steps that wrote their own MRA log row are no longer needed.

## Build with AI

**Build with AI** (flows list, empty canvas, Templates) — describe the flow in plain words; Claude returns a whole flow (nodes, roads, variables, optional schedule) with notes on what to check. It is drawn on a preview canvas; refine it in more messages, then open it in the studio — nothing is saved until you press Save.
**Change with AI** sends the open flow along ("add an approval before the e-mail"). **Explain this flow** (⋯ menu) writes a plain-words explanation. **Write** on a SQL / Python / JavaScript / prompt / e-mail field lets Claude write just that field, using the variables before it and the values of the last run.

All AI calls go through the host action `afAi` (the Fusion SQL Claude key, never sent to the page; the AI pause switch of AI Control; every call audited in `WMS_AI_AUDIT` with source `AGENTFLOW`, model, tokens and cost).

## Running

- **Run** asks for the Start inputs (remembered per flow on this PC) and runs in the background — the page stays usable; the canvas shows each node's status (running / ✓ time / ✗ / ✋ waiting / skipped), the roads taken are highlighted and the rest fade; the console shows every step, tool call and decision.
- **Run options**: try-out (not recorded), *Run from the selected node* (with the last run's variables), *Test only this node*.
- A run of an unsaved flow is not recorded; save to keep its history.
- Stop works here at once, and from another PC within a minute.
- **Hide / show the run log**: the *Hide* / *Show* button on the console bar, a click on the empty part of the bar, the *Run log* button in the toolbar, or Ctrl+`. The choice is kept on this PC, and a run never opens a log you hid — the canvas shows the progress and the bar keeps one line with how the last run went. Drag the top edge to make it taller.

### Formatted output

When a run ends well the console switches to **Output**: the End node's output as a document — Markdown headings, bold, lists, tables, quotes and code blocks; a list of rows as a table (numbers right-aligned); the Python node's chart as a picture with its `output.csv` table, result and printed output; other values as key / value tables. Below it, **each step's result** in the order the steps ran (opened on a click). *Raw* shows the text exactly as written.

- **Output** in the toolbar, on the finished run bar, or Ctrl+Shift+O opens the large reader: the final output and every step on the left; *Copy* (with formatting — pastes as tables and headings in Outlook, Teams or Word), *Copy text*, *.html* (a self-contained page), *.md / .json*, *Print*. Files are saved through the app's Save dialog.
- A node's **Output** tab (inspector) shows its own result formatted, with the raw value under a fold and *Open* for the reader.
- **Monitor** › a run opens on **Output** when it has one (the full output is kept with the run's state), with the variables at the end below it.
- The output is cleaned before it is shown: no scripts, event handlers, frames or forms; links open in your browser, never inside the app.

## People in the loop

Approval, Ask a person and Human review write a row to `WMS_AI_FLOW_TASKS` and save the run's state (variables + where it is inside loops). A run started by you opens the dialog at once; any PC can answer in **Needs you**. *Who may answer* limits it to logins; *Alert when it waits* sends a Teams / e-mail alert; a step not answered in time is rejected ("No answer in time"). If the window that ran it was closed, whoever answers takes the run over and carries on (also inside a For each).

## Schedules

**Schedule** (toolbar or Schedules tab): every N minutes (optionally between two times and on chosen days), hourly at a minute, daily / weekdays at a time, monthly (a day or the last day), or cron; inputs for scheduled runs; *skip when the last run is still going*; *alert when it fails*. The next runs are previewed.

Scheduled flows run in an open Agent Flow window: one PC at a time holds the scheduler (a 3-minute lease in `WMS_AI_FLOW_LEASE`, renewed every 30 s); if that window closes, another open one takes over. Each due run is claimed first (next_run moved forward with a conditional update), so two PCs never start the same run. Keep Agent Flow open on one PC (e.g. the warehouse office PC) for unattended schedules; the chip in the top bar says which PC runs them.

## Storage

APEX, created and upgraded by the page (or run `apex_sql/104_agent_flow.sql` once by hand): `WMS_AI_FLOWS`, `WMS_AI_FLOW_RUNS`, `WMS_AI_FLOW_TASKS`, `WMS_AI_FLOW_MEMORY`, `WMS_AI_FLOW_LEASE`. Flows saved by the old Agent Flow (`53_ai_flows.sql`) open in the new studio (old If expressions become JavaScript mode, old approvals get approved / rejected roads).

## Tests

- `node agentflow/tests/af-engine.test.js` (CI): text literals cut to the column size in bytes (no ORA-12899), the MRA node (orders from rows / text, switch, approval, all done / some failed roads, safety limit, placeholder addresses), templates, filters, rules, schedules / cron, layout, validation, normalisation of old and AI flows, and runs with If / Switch / AI Router / For each / Parallel / fan-out, retries, error roads, time limits, cancel, sub-flows, agent tool loop, write approval and resume after a person answered inside a loop.
- The page was tested in headless Chromium with a fake host (the APEX gateway on SQLite): tables created, template → save → schedule → run → monitor → drawer, form + approval dialogs, a run taken over from Needs you, Build with AI, quick add / drag-to-connect / undo, Python test, the scheduler starting a due flow; hide / show of the run log (kept after a reload, not reopened by a run), the formatted output of the Python template (Markdown, tables, chart, step results, raw view), the reader with .html / .md through the Save dialog, the inspector Output tab, the monitor drawer reading the output back from APEX, and the cleaning of unsafe HTML.
