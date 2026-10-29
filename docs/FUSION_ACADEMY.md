# Fusion Academy

Oracle Fusion Cloud SCM training inside the Gray's WMS app — page `academy/` (Home tile in the Oracle Fusion group,
access code `academy`). Six courses, drawn as lines on a transit-style map: each lesson is a station, and the white
interchanges are the hand-offs between modules (an item reaching an organization, a receipt becoming on-hand, a
transaction reaching costing, a transfer crossing legal entities) — where most real problems sit.

| Line | Course | Covers |
|---|---|---|
| PDH | Product Data Hub & PIM | Item data model, creation and maintenance, item classes, catalogs and categories, operational attributes, attribute groups, value sets, item rule sets, new item requests, approvals, import maps, organization assignment |
| INV | Inventory Management | Inventory organizations, subinventories, locators, UOMs, on-hand and availability, receipts, transfers, miscellaneous transactions, cycle counts, physical inventory, integration with Hub2U, IIP, 3PL / WMS and downstream applications |
| PO | Procurement & Purchasing | Suppliers and site assignments, requisitions, purchase orders and agreements, receiving and returns, procure-to-inventory end to end and its exceptions |
| CST | Cost Management & Cost Accounting | Cost organizations, books, valuation structures, cost profiles and methods, transfer of inventory and Payables transactions to costing, cost distributions, accounting, errors, valuation and period end |
| SCO | Supply Chain Orchestration | Supply requests, supply orders and lines, transfer orders, back-to-back, drop ship, exceptions across Inventory, Procurement, Order Management and Planning |
| SCFO | Supply Chain Financial Orchestration (Basic) | Physical vs financial flows, transfer pricing, internal customers and suppliers, financial flow setup, intercompany invoices, accounting impact in Inventory and Cost Management |

## What a lesson (station) has

1. **After this station** — the goal, and **On the floor** — a real situation the lesson resolves.
2. The lesson text (tables of concepts, callouts, glossary terms that explain themselves on hover, table names that
   describe themselves on your pod, runnable SQL blocks).
3. **In Fusion: where you do it** — the setup tasks (search them in Setup and Maintenance) and the work areas.
4. **Under the hood** — the tables, scheduled processes, FBDI templates and REST resources.
5. **Live labs on your pod** — read-only SQL on PROD or TEST through the app's Fusion SQL runner (host action
   `fusionSqlExecute`; credentials stay in C#). Parameters are bound as quoted literals; anything but a single
   SELECT / WITH is refused before it reaches the host. A lab can be edited, copied, or opened in Fusion SQL.
   **Discovery labs** teach learners to find tables themselves (ALL_OBJECTS / ALL_TAB_COLUMNS) — releases differ.
6. **When it goes wrong** — symptom, cause, fix, prevention, and often a query that checks the cause on your pod.
7. **Check yourself** — a quiz (80 % marks the station done).

Every table chip opens **Describe** (ALL_TAB_COLUMNS of the pod + 20 sample rows), so a starter query that does not
fit a pod is a two-click fix, not a dead end.

## Practise

- **Process maps** — swimlanes for procure-to-stock-to-cost, item from request to warehouse, transfer between two
  legal entities, back-to-back, the hub / 3PL integration loop and the cost period close; every step opens its
  tables, processes, known stoppers and lesson.
- **Follow a document** — type a purchase order, an item or an in-transit shipment number: read-only steps hand
  their keys to the next step and show exactly where the document stopped (example data outside the app).
- **Simulators** (no pod needed) — perpetual average cost (incl. negative on-hand and invoice price variances),
  standard cost variances, cycle count tolerances, item attributes → what the item can do, transfer pricing with
  both legal entities' entries and the group elimination, and a 3PL stock reconciliation (paste the 3PL file;
  inside the app the Fusion side is read live).
- **Flashcards** — spaced repetition (Leitner boxes 1, 2, 4, 8, 16 days), keyboard 1 / 2 / space.
- **Exam** — questions drawn evenly from the chosen courses, options shuffled, optional time limit, review of
  mistakes, certificate at 70 % (distinction at 90 %).
- **Scenario** per course — a branching story with feedback on every choice.
- **Present as slides** — any lesson becomes a full-screen deck (← →) for classroom sessions; **Print** a station or
  a whole course as a handout (inside the app).

## Reference and team

- **Exception clinic** — every exception of every lesson, ranked against the error text you paste.
- **Glossary** — the terms used in the lessons, with links to where they are used.
- **Your landscape** — the systems around Fusion in this implementation (Hub2U, IIP, the 3PL / WMS, downstream
  applications): direction, objects, channel, frequency, owner and where errors land. The academy teaches the
  integration patterns; this page records the client-specific answers so every trainee learns the same thing.
  Starter rows are marked *To confirm*.
- **Team progress** — stations, quiz averages and exams per login, from APEX.
- **AI tutor** — the AI Agent embedded with `module=academy` (the Fusion Analyst specialist, read-only data
  dictionary tools). "Ask the AI tutor" on a lesson sends the lesson's context and asks it to explain and quiz.
- **Learning paths** — routes for the product data steward, inventory controller, buyer, cost accountant,
  integration analyst and a one-week SCM implementer path.

## Where progress is kept

This PC (localStorage `academy.p.<LOGIN>`) and, best effort, APEX (`apex_sql/103_fusion_academy.sql`, created by
the page on first use): `WMS_ACADEMY_PROGRESS` (login × item: LESSON, QUIZ, SCENARIO, EXAM) and
`WMS_ACADEMY_LANDSCAPE`. Progress pulled from APEX is merged (done wins, best score wins).

## Syllabus

### PDH — Product Data Hub & PIM

| # | Station | Level | Min | Labs | Exceptions | Questions |
|---|---|---|---|---|---|---|
| 1 | The item data model | Foundation | 25 | 3 | 4 | 5 |
| 2 | Create and maintain items | Foundation | 30 | 3 | 3 | 4 |
| 3 | Catalogs and categories | Practitioner | 25 | 3 | 4 | 4 |
| 4 | Operational attributes, attribute groups and value sets | Practitioner | 35 | 3 | 4 | 5 |
| 5 | Item rule sets | Expert | 30 | 3 | 3 | 4 |
| 6 | New item requests, import maps and organization assignment | Practitioner | 35 | 3 | 5 | 4 |

Scenario: *Launching 120 new SKUs for a supermarket chain*

### INV — Inventory Management

| # | Station | Level | Min | Labs | Exceptions | Questions |
|---|---|---|---|---|---|---|
| 1 | Inventory organizations, subinventories and locators | Foundation | 30 | 4 | 5 | 5 |
| 2 | On-hand balances, reservations and availability | Foundation | 25 | 4 | 4 | 4 |
| 3 | Receipts, transfers and miscellaneous transactions | Practitioner | 35 | 4 | 4 | 5 |
| 4 | Cycle counts and physical inventory | Practitioner | 30 | 3 | 3 | 4 |
| 5 | Integration with Hub2U, IIP, 3PL / WMS and downstream applications | Expert | 40 | 4 | 5 | 4 |

Scenario: *Month-end at a 3PL-run warehouse*

### PO — Procurement & Purchasing

| # | Station | Level | Min | Labs | Exceptions | Questions |
|---|---|---|---|---|---|---|
| 1 | Suppliers, sites and site assignments | Foundation | 25 | 3 | 3 | 4 |
| 2 | Requisitions and their path to an order | Foundation | 25 | 3 | 4 | 4 |
| 3 | Purchase orders and agreements | Practitioner | 35 | 4 | 4 | 5 |
| 4 | Receiving, inspection and returns | Practitioner | 35 | 4 | 5 | 5 |
| 5 | Procure-to-inventory: end-to-end and its exceptions | Expert | 40 | 3 | 4 | 4 |

Scenario: *A rush order for a hospital*

### CST — Cost Management & Cost Accounting

| # | Station | Level | Min | Labs | Exceptions | Questions |
|---|---|---|---|---|---|---|
| 1 | Cost organizations, books, valuation and cost profiles | Practitioner | 35 | 3 | 4 | 5 |
| 2 | Bringing inventory and Payables transactions into costing | Practitioner | 35 | 4 | 4 | 4 |
| 3 | Cost accounting distributions, accounting entries and errors | Expert | 35 | 4 | 4 | 4 |
| 4 | Inventory valuation and period end | Expert | 35 | 3 | 3 | 4 |

Scenario: *Closing the month for a distributor*

### SCO — Supply Chain Orchestration

| # | Station | Level | Min | Labs | Exceptions | Questions |
|---|---|---|---|---|---|---|
| 1 | Supply requests and orchestration | Practitioner | 30 | 3 | 3 | 4 |
| 2 | Transfer orders | Practitioner | 35 | 3 | 4 | 4 |
| 3 | Back-to-back, drop ship and fulfillment scenarios | Expert | 35 | 3 | 3 | 4 |
| 4 | Integration and exceptions across Inventory, Procurement, Order Management and Planning | Expert | 35 | 3 | 4 | 4 |

Scenario: *Replenishing a store from the central warehouse*

### SCFO — Supply Chain Financial Orchestration (Basic)

| # | Station | Level | Min | Labs | Exceptions | Questions |
|---|---|---|---|---|---|---|
| 1 | Physical flows and financial flows | Practitioner | 25 | 3 | 2 | 4 |
| 2 | Setting up a basic financial flow | Expert | 30 | 3 | 4 | 4 |
| 3 | Accounting impact and integration with Inventory and Cost Management | Expert | 30 | 3 | 4 | 4 |

Scenario: *A logistics company that owns the stock*

## Adding or changing content

Courses are plain data in `academy/content/*.js` (`ACADEMY.course({...})`; field reference at the top of
`content/pdh.js`). Lesson text is Markdown with chips: `{{t:TABLE}}` (describable table), `{{g:Term}}` (glossary),
`{{task:…}}`, `{{job:…}}`, `{{nav:A › B}}`, `{{fbdi:…}}`, `{{rest:…}}`, `[[lesson-id|text]]`, and fenced `sql` blocks
that run on the pod. Process maps, the line-map layout and the learning paths are in `content/maps.js`; document
traces in `content/traces.js`; terms in `content/glossary.js`.

`node academy/tests/academy-engine.test.js` (in CI) checks the content: unique ids, links to existing lessons,
every quiz answer valid, every scenario step with one right choice, every glossary term used is defined, every lab /
check / trace query read-only and fully parameterised, every lesson on the map — plus the engine and simulators.

## Accuracy note

Task names, processes and tables follow Oracle Fusion Cloud SCM as of the 25x/26x releases. Starter SQL uses the
standard data model; columns differ between releases and licensed options, which is why every query offers Describe,
Edit and the discovery labs. Hub2U and IIP are this implementation's own systems: their specifics belong on
**Your landscape**, confirmed by the integration owners.
