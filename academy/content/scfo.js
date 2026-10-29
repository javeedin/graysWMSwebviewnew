/* Fusion Academy · Course 6 — Supply Chain Financial Orchestration, basic (field reference in content/pdh.js). */
ACADEMY.course({
    id: 'scfo', order: 6, code: 'SCFO', tone: 'scfo', short: 'Financial Orchestration',
    title: 'Supply Chain Financial Orchestration (Basic)',
    blurb: 'When goods cross legal entities: physical versus financial flows, transfer prices, internal customers and suppliers, intercompany invoices, and the accounting in Inventory and Cost Management.',
    intro: 'A warehouse can ship for another company of the group, a central procurement team can buy for every subsidiary, and a transfer can cross a border. The goods move once; the ownership and the money move between legal entities. Supply Chain Financial Orchestration creates those financial transactions automatically. This line covers the basic concepts, setup and accounting.',
    audience: ['Cost and intercompany accountants', 'Finance controllers of multi-entity groups', 'Implementation consultants for supply chain and finance'],
    outcomes: ['Tell the physical flow from the financial flow and recognise shipment, procurement and transfer flows', 'Set up the basics: parties, internal customers and suppliers, transfer pricing rules and financial flows', 'Explain the accounting in each legal entity and the group elimination, and how Inventory and Cost Management take part', 'Find and resolve the usual exceptions: no transfer price, missing assignments, rates, intercompany invoice errors'],
    prereq: 'Supply Chain Orchestration — transfer orders; Cost Management — cost distributions.',
    lessons: [
        {
            id: 'scfo-concepts', title: 'Physical flows and financial flows', short: 'Physical vs financial', level: 2, mins: 25,
            goal: 'Recognise when goods crossing organizations also cross legal entities or profit centres, and the three basic financial flows that follow — shipment, procurement and transfer.',
            story: 'The Mauritius sales company sells to a hotel; the goods ship from the group warehouse owned by the logistics company. One truck, one delivery note — but two sales: logistics sells to sales at a transfer price, sales sells to the hotel at the list price. Supply Chain Financial Orchestration books the first one for you.',
            body: `## One movement, two stories
The **physical flow** is where the goods go: from a warehouse to a customer, from a supplier to a warehouse, from one warehouse to another. The **financial flow** is who owns them and who owes whom on the way. When the organizations involved belong to **different legal entities** (or profit-centre business units), the physical movement needs financial transactions between them — an internal sale and an internal purchase at a **transfer price**.

## The three basic flows
| Flow | Physical | Financial |
|---|---|---|
| **Shipment flow** | A warehouse of legal entity B ships a sales order of business unit A to the customer | B sells to A at the transfer price; A sells to the customer |
| **Procurement flow** | A central procurement business unit of A orders from a supplier for a warehouse of B | The supplier invoices A; A sells to B at the transfer price |
| **Transfer flow** | A transfer order moves stock from a warehouse of A to a warehouse of B | A sells to B at the transfer price |

## The words you need
- **Financial route** — the parties (business units / legal entities) the flow passes, start to end, possibly with intermediate nodes.
- **Trade event** — the physical event that triggers financial processing: a shipment, a receipt, a drop-ship confirmation.
- **Ownership change** — the point where ownership passes between the entities (for example at shipment or at receipt).
- **{{g:Transfer price|Transfer price}}** — the internal price between the entities, from a transfer pricing rule (cost plus a markup, a price list, the purchase price plus a markup).
- **Internal customer and supplier** — each selling entity is set up as a supplier of the buying entity, and each buying entity as a customer of the selling entity, so normal Receivables and Payables invoices can be raised.

> [!KEY] Supply Chain Financial Orchestration is about **goods**. Intercompany transactions without goods — charges, allocations, loans — belong to Fusion Intercompany, a different module.

Try a transfer in **Simulators › Transfer pricing**: the margin, both sides\' entries and the elimination.`,
            setup: [['Manage Legal Entities', 'Setup and Maintenance › Financials › Legal Structures', 'The entities whose books the flows cross.'], ['Manage Business Unit / Assign Business Unit Business Function', 'Setup and Maintenance › Enterprise Profile', 'Which BUs sell, buy, ship, procure, invoice.']],
            tables: [['XLE_ENTITY_PROFILES', 'Legal entities'], ['FUN_ALL_BUSINESS_UNITS_V', 'Business units'], ['INV_ORGANIZATION_DEFINITIONS_V', 'Inventory organizations with their business unit and legal entity'], ['INV_MATERIAL_TXNS', 'Physical and logical transactions of the flows']],
            labs: [
                { title: 'Which organization belongs to which legal entity?', why: 'Inventory organizations with their legal entity — the map of where flows cross entities.', sql: "SELECT p.organization_code, d.organization_name, d.legal_entity, le.name AS legal_entity_name, d.business_unit_id\nFROM   fusion.inv_org_parameters p\nLEFT JOIN fusion.inv_organization_definitions_v d ON d.organization_id = p.organization_id\nLEFT JOIN fusion.xle_entity_profiles le ON le.legal_entity_id = d.legal_entity\nORDER BY le.name, p.organization_code", read: 'If the column names differ on your release, describe INV_ORGANIZATION_DEFINITIONS_V. Any transfer between organizations of two different legal entities is a financial flow.' },
                { title: 'Transfers that crossed legal entities (last 30 days)', why: 'Inventory transactions with a transfer organization in another legal entity.', sql: "SELECT ps.organization_code AS from_org, pd.organization_code AS to_org, ds.legal_entity AS from_le, dd.legal_entity AS to_le,\n       COUNT(*) AS transactions, SUM(ABS(mt.transaction_quantity)) AS quantity\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters ps ON ps.organization_id = mt.organization_id\nJOIN   fusion.inv_org_parameters pd ON pd.organization_id = mt.transfer_organization_id\nLEFT JOIN fusion.inv_organization_definitions_v ds ON ds.organization_id = mt.organization_id\nLEFT JOIN fusion.inv_organization_definitions_v dd ON dd.organization_id = mt.transfer_organization_id\nWHERE  mt.transaction_date >= SYSDATE - 30\nAND    mt.transfer_organization_id IS NOT NULL\nAND    NVL(ds.legal_entity, -1) <> NVL(dd.legal_entity, -2)\nGROUP BY ps.organization_code, pd.organization_code, ds.legal_entity, dd.legal_entity\nORDER BY transactions DESC", read: 'Every row is a route that needs a financial flow; without one, the transfer is not traded between the entities.' },
                { title: 'Supply chain financial orchestration objects', why: 'Find the tables behind trade events, transfer pricing and financial flows.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    (object_name LIKE '%TRADE%' OR object_name LIKE '%TRANSFER_PRIC%' OR object_name LIKE '%FIN_ORCH%' OR object_name LIKE '%FINANCIAL_FLOW%')\nORDER BY object_name" }
            ],
            pitfalls: [
                { s: 'A transfer between two companies of the group shows no intercompany invoice.', c: 'No financial flow covers that route (or its qualifiers exclude the item), so the movement stays a plain transfer at cost.', f: 'Define the supply chain financial flow for the route and its parties; for past transfers, agree a manual intercompany correction with finance.' },
                { s: 'Finance books the internal sale by hand every month.', c: 'The flow was never set up, or the team does not know Fusion can do it.', f: 'Set up the basic flows (this course); reconcile the manual history once, then stop the manual journals.' }
            ],
            quiz: [
                { q: 'When does a physical movement need a financial flow?', o: ['Always', 'When the organizations belong to different legal entities (or profit-centre BUs)', 'Only for drop ships', 'Never — Finance handles it'], a: 1, why: 'Crossing legal entities (or profit centres) means a change of owner, so an internal sale.' },
                { q: 'A central procurement BU buys for a warehouse of another legal entity. Which flow is it?', o: ['Shipment flow', 'Procurement flow', 'Transfer flow', 'Drop ship'], a: 1, why: 'Procurement flows cover central buying for other entities.' },
                { q: 'What triggers financial processing in a flow?', o: ['A trade event such as a shipment or receipt', 'The month-end', 'A journal entry', 'An approval'], a: 0, why: 'Trade events are the physical events that start the financial transactions.' },
                { q: 'Intercompany charges for shared services (no goods) belong to…', o: ['Supply Chain Financial Orchestration', 'Fusion Intercompany', 'Cost Management', 'Inventory'], a: 1, why: 'SCFO handles goods; Fusion Intercompany handles financial intercompany transactions.' }
            ],
            cards: [['Physical vs financial flow', 'Physical: where goods go. Financial: who owns them and who owes whom.'], ['Three basic flows', 'Shipment · procurement · transfer.'], ['Trade event', 'The physical event (shipment, receipt) that starts the financial processing.'], ['Internal customer / supplier', 'The selling entity as a supplier of the buyer, the buyer as a customer of the seller.']],
            links: ['sco-transfers', 'scfo-setup']
        },
        {
            id: 'scfo-setup', title: 'Setting up a basic financial flow', short: 'Financial flow setup', level: 3, mins: 30,
            goal: 'Set up a basic supply chain financial flow end to end: parties, internal customers and suppliers, transfer pricing rules, the flow and its route, invoicing options, and the costing of each node.',
            story: 'The group adds a logistics company that will own all stock. From go-live every sales order ships from its warehouses. The setup below is what lets Monday\'s first shipment create its internal sale with no one touching a spreadsheet.',
            body: `## The setup checklist
1. **Legal entities and business units** — with the right business functions (the shipping side has materials management; the selling side order fulfillment and billing; procurement where buying happens).
2. **Inventory and cost organizations** — every inventory organization in the flow belongs to a cost organization, so each node can be costed.
3. **Internal customers and suppliers** — create the selling entity as a supplier (with a site assigned to the buying BU) and the buying entity as a customer (with bill-to and ship-to sites), then assign them to the trading pair in the financial orchestration setup.
4. **Transfer pricing rules** — {{task:Manage Transfer Pricing Rules}}: how the internal price is calculated: cost plus a markup, a price list from Pricing, or the purchase price plus a markup for procurement flows.
5. **Supply chain financial flows** — {{task:Manage Supply Chain Financial Flows}}: the flow type, its start and end parties, qualifiers (for example item categories it applies to), priority and dates, the **financial route** with any intermediate nodes, where **ownership changes**, and for each pair of nodes the invoicing options — Receivables transaction type and source for the intercompany sale, Payables options for the intercompany purchase.
6. **Accounting** — the subledger accounting rules for intercompany cost of goods sold, revenue, accruals and payables, in Cost Management, Receivables and Payables.

## What runs afterwards
Trade events are picked up by scheduled processes, which create the financial transactions: logical inventory transactions in the nodes, the transfer price, and the intercompany invoices through the normal interfaces — {{job:Import AutoInvoice}} for the Receivables side and {{job:Import Payables Invoices}} for the Payables side. The exact process names on your release are listed by the first lab.

> [!TIP] Test each flow with one shipment end to end in a test pod: trade event → logical transactions → costs → both invoices → both journals. Then a change (a return, a canceled line). Then go live.`,
            setup: [['Manage Supply Chain Financial Flows', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Supply Chain Financial Orchestration', 'Flows, routes, ownership change, invoicing options.'], ['Manage Transfer Pricing Rules', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Supply Chain Financial Orchestration', 'Cost-plus markup, price list or purchase price based rules.'], ['Manage Customers / Manage Suppliers', 'Receivables and Suppliers work areas', 'Internal customer and supplier records for each trading pair.'], ['Manage Cost Organizations', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Every node\'s inventory organization in a cost organization.']],
            tables: [['RA_INTERFACE_LINES_ALL', 'Receivables interface — intercompany AR lines wait here for AutoInvoice'], ['RA_INTERFACE_ERRORS_ALL', 'AutoInvoice errors'], ['AP_INVOICES_INTERFACE', 'Payables interface — intercompany AP invoices'], ['AP_INTERFACE_REJECTIONS', 'Payables import rejections'], ['ESS_REQUEST_HISTORY', 'The scheduled processes that run the flows']],
            jobs: [['Import AutoInvoice', 'Creates the intercompany Receivables invoices from the interface'], ['Import Payables Invoices', 'Creates the intercompany Payables invoices from the interface']],
            labs: [
                { title: 'Which financial orchestration jobs run on this pod?', why: 'Scheduled processes of the last 30 days whose names mention trade, orchestration or intercompany.', sql: "SELECT SUBSTR(definition, INSTR(definition, '/', -1) + 1) AS job,\n       CASE state WHEN 12 THEN 'SUCCEEDED' WHEN 11 THEN 'WARNING' WHEN 10 THEN 'ERROR' WHEN 9 THEN 'CANCELLED' WHEN 3 THEN 'RUNNING' ELSE TO_CHAR(state) END AS state,\n       COUNT(*) AS runs, MAX(processend) AS last_end\nFROM   ess_request_history\nWHERE  processstart >= SYSDATE - 30\nAND    (UPPER(definition) LIKE '%TRADE%' OR UPPER(definition) LIKE '%FINANCIALORCH%' OR UPPER(definition) LIKE '%FINORCH%' OR UPPER(definition) LIKE '%INTERCOMPANY%' OR UPPER(definition) LIKE '%TRANSFERPRIC%')\nGROUP BY SUBSTR(definition, INSTR(definition, '/', -1) + 1),\n       CASE state WHEN 12 THEN 'SUCCEEDED' WHEN 11 THEN 'WARNING' WHEN 10 THEN 'ERROR' WHEN 9 THEN 'CANCELLED' WHEN 3 THEN 'RUNNING' ELSE TO_CHAR(state) END\nORDER BY last_end DESC", read: 'No rows: either no flows are live, or the job names on your release use other words — widen the filter.' },
                { title: 'AutoInvoice errors', why: 'Why Receivables interface lines (including intercompany ones) were not invoiced.', sql: "SELECT SUBSTR(e.message_text, 1, 200) AS message, COUNT(*) AS lines\nFROM   fusion.ra_interface_errors_all e\nGROUP BY SUBSTR(e.message_text, 1, 200)\nORDER BY lines DESC" },
                { title: 'Payables import rejections', why: 'Why Payables interface invoices (including intercompany ones) were rejected.', sql: "SELECT r.reject_lookup_code, r.parent_table, COUNT(*) AS rejections\nFROM   fusion.ap_interface_rejections r\nGROUP BY r.reject_lookup_code, r.parent_table\nORDER BY rejections DESC" }
            ],
            pitfalls: [
                { s: 'The trade event fails: no transfer price.', c: 'No transfer pricing rule (or price list entry) matches the item, flow and date.', f: 'Add the rule or the price list line; reprocess the trade event.' },
                { s: 'The intercompany invoice is not created: no customer or supplier for the pair.', c: 'The internal customer / supplier is missing, or not assigned to the trading pair or business unit.', f: 'Create the records, assign the supplier site to the buying BU and the customer sites, and link them to the pair.' },
                { s: 'Intercompany AR lines stay in the AutoInvoice interface.', c: 'Transaction type or source invalid, customer site inactive, period closed in Receivables.', f: 'Read RA_INTERFACE_ERRORS_ALL (lab), fix the setup or data, run Import AutoInvoice again.' },
                { s: 'Transfers to a new subsidiary are not traded at all.', c: 'The flow\'s qualifiers or dates exclude it, or a higher-priority flow matches first.', f: 'Review the flows for the route: dates, qualifiers, priorities.' }
            ],
            quiz: [
                { q: 'Which setup decides the internal price?', o: ['Manage Supply Chain Financial Flows', 'Manage Transfer Pricing Rules', 'Manage Cost Books', 'Manage Price Lists only'], a: 1, why: 'Transfer pricing rules define the internal price (cost plus, price list, purchase price plus).' },
                { q: 'For a buying entity to receive an intercompany AP invoice, the selling entity must exist as…', o: ['a customer', 'a supplier with a site assigned to the buying BU', 'an employee', 'a bank'], a: 1, why: 'The seller is the buyer\'s supplier.' },
                { q: 'Where do intercompany Receivables invoices come from?', o: ['Typed by AR clerks', 'The Receivables interface, imported by AutoInvoice', 'Directly from Inventory', 'Fusion Intercompany batches'], a: 1, why: 'The flow fills the interface; AutoInvoice creates the invoices.' },
                { q: 'Every inventory organization in a flow must also…', o: ['have a locator', 'belong to a cost organization', 'use standard cost', 'be an item master'], a: 1, why: 'Each node must be costed.' }
            ],
            cards: [['Manage Supply Chain Financial Flows', 'Flow type, parties, qualifiers, route, ownership change, invoicing options.'], ['Manage Transfer Pricing Rules', 'Cost plus markup, price list, or purchase price plus markup.'], ['Intercompany invoices', 'AR through Import AutoInvoice; AP through Import Payables Invoices.'], ['Test before go-live', 'One shipment end to end, then a return and a cancellation.']],
            links: ['scfo-concepts', 'scfo-accounting']
        },
        {
            id: 'scfo-accounting', title: 'Accounting impact and integration with Inventory and Cost Management', short: 'Accounting impact', level: 3, mins: 30,
            goal: 'Explain the entries of a financial flow in each legal entity and for the group, how Inventory and Cost Management take part through logical transactions, and how to reconcile intercompany balances.',
            story: 'The auditor asks why the logistics company shows a profit of 20 on goods that never left the group. It is right — for that company. On consolidation the 20 is eliminated until the hotel buys the goods. Knowing which entry sits where is what makes that conversation short.',
            body: `## A worked example
The logistics company (seller) ships goods costing **80** for the sales company (buyer); the transfer price is cost plus 25 % = **100**.

| Entity | Entry | Debit | Credit | Created by |
|---|---|---|---|---|
| Seller | Goods leave at cost | Intercompany COGS 80 | Inventory 80 | Cost Management (logical issue) |
| Seller | Internal sale | Intercompany receivable 100 | Intercompany revenue 100 | Receivables (AutoInvoice) |
| Buyer | Goods arrive at transfer price | Inventory 100 (or in transit / COGS for a shipment flow) | Intercompany accrual 100 | Cost Management (logical receipt) |
| Buyer | Internal purchase | Intercompany accrual 100 | Intercompany payable 100 | Payables |
| Group | Elimination | Intercompany revenue 100; intercompany payable 100 | Intercompany COGS 80; inventory 20 (unrealised profit); intercompany receivable 100 | Consolidation |

Change the numbers in **Simulators › Transfer pricing** (including a currency rate between the entities).

## How Inventory and Cost Management take part
- The physical transaction happens once (the shipment, the receipt).
- The flow creates **logical transactions** in the organizations of the route — a logical issue on the selling side and a logical receipt on the buying side — so each entity's inventory and costs are right.
- Cost Management **costs each node**: the seller's issue at its cost, the buyer's receipt at the transfer price (converted to the buyer's currency). Distributions and Create Accounting then work exactly as in Course 4.
- A cost processor transaction can wait for the transfer price of its trade event — one more reason a delivery stays pending.

## Reconciling
Per trading pair, the seller's intercompany receivable must equal the buyer's intercompany payable (in a common currency), and intercompany revenue must equal intercompany COGS plus margin. Differences come from invoices not yet imported, rates, periods closed on one side only, or manual journals. In this app, **Finance Lens › Inter company** matches the two sides month by month.`,
            work: [['Review Cost Accounting Distributions', 'Navigator › Cost Accounting › Cost Accounting', 'The intercompany cost distributions of each node.'], ['Finance Lens › Inter company', 'Gray\'s WMS › Finance Lens', 'Intercompany balances and matching between entities.']],
            tables: [['INV_MATERIAL_TXNS', 'Physical and logical transactions (transaction types for logical intercompany flows)'], ['CST_COST_DISTRIBUTION_LINES', 'Intercompany COGS, inventory and accrual distributions'], ['RA_CUSTOMER_TRX_ALL', 'Intercompany Receivables invoices'], ['RA_BATCH_SOURCES_ALL', 'Receivables transaction sources (the intercompany one)'], ['AP_INVOICES_ALL', 'Intercompany Payables invoices'], ['XLA_AE_LINES', 'The subledger journal lines in each entity']],
            labs: [
                { title: 'Logical transactions of the last 30 days', why: 'Inventory transactions whose type is logical or intercompany — the inventory side of financial flows and drop ship.', sql: "SELECT p.organization_code, tt.transaction_type_name, COUNT(*) AS transactions, SUM(mt.transaction_quantity) AS net_qty\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters p ON p.organization_id = mt.organization_id\nJOIN   fusion.inv_transaction_types_tl tt ON tt.transaction_type_id = mt.transaction_type_id AND tt.language = USERENV('LANG')\nWHERE  mt.transaction_date >= SYSDATE - 30\nAND    (UPPER(tt.transaction_type_name) LIKE '%LOGICAL%' OR UPPER(tt.transaction_type_name) LIKE '%INTERCOMPANY%')\nGROUP BY p.organization_code, tt.transaction_type_name\nORDER BY transactions DESC" },
                { title: 'Intercompany Receivables invoices by source', why: 'Invoices created from transaction sources that look intercompany or financial orchestration.', sql: "SELECT bs.name AS transaction_source, COUNT(*) AS invoices, MIN(t.trx_date) AS first_date, MAX(t.trx_date) AS last_date\nFROM   fusion.ra_customer_trx_all t\nJOIN   fusion.ra_batch_sources_all bs ON bs.batch_source_id = t.batch_source_id\nWHERE  UPPER(bs.name) LIKE '%INTERCOMPANY%' OR UPPER(bs.name) LIKE '%ORCHESTRATION%' OR UPPER(bs.name) LIKE '%SCFO%'\nGROUP BY bs.name\nORDER BY invoices DESC", read: 'Use the source named in your flows\' invoicing options if it is called differently.' },
                { title: 'Intercompany cost distribution lines', why: 'Cost distribution line types that mention intercompany, last 30 days.', sql: "SELECT ccdl.line_type, COUNT(*) AS lines, ROUND(SUM(ccdl.accounted_amount), 2) AS amount\nFROM   fusion.cst_cost_distribution_lines ccdl\nJOIN   fusion.cst_cost_distributions ccd ON ccd.distribution_id = ccdl.distribution_id\nWHERE  ccd.creation_date >= SYSDATE - 30\nAND    UPPER(ccdl.line_type) LIKE '%INTERCOMPANY%'\nGROUP BY ccdl.line_type\nORDER BY lines DESC" }
            ],
            pitfalls: [
                { s: 'The buyer\'s receipt is valued at cost, not at the transfer price.', c: 'The flow did not apply (route, qualifier, dates), so the movement was a plain transfer.', f: 'Fix the flow; for past movements agree an adjustment with finance.' },
                { s: 'Intercompany receivable and payable do not agree.', c: 'An invoice on one side is still in an interface, a currency rate differs, or one side\'s period is closed.', f: 'Clear the interfaces (AutoInvoice / Payables import errors), check rates and dates, then reconcile by pair and month.' },
                { s: 'Deliveries in the buying organization stay pending in the cost processor.', c: 'Waiting for the transfer price of the trade event (rule missing or trade event in error).', f: 'Fix the transfer price or the trade event; run the cost processor again.' },
                { s: 'A currency conversion rate is missing.', c: 'The entities have different currencies and no daily rate exists for the date and type.', f: 'Load the daily rate (General Ledger), then reprocess.' }
            ],
            quiz: [
                { q: 'In the worked example (cost 80, transfer price 100), what is eliminated on consolidation while the goods are unsold?', o: ['Nothing', 'Intercompany revenue and COGS, and 20 of unrealised profit in inventory', 'Only the 80', 'The customer invoice'], a: 1, why: 'Internal sales and the margin in stock are eliminated until sold outside the group.' },
                { q: 'At what value does the buying entity hold the goods?', o: ['The seller\'s cost', 'The transfer price (in its currency)', 'Zero', 'The customer price'], a: 1, why: 'The logical receipt is costed at the transfer price.' },
                { q: 'Which transactions let each entity\'s inventory and costs be right when the goods move once?', o: ['Manual journals', 'Logical inventory transactions in the route\'s organizations', 'Cycle counts', 'Reservations'], a: 1, why: 'Logical transactions record each entity\'s side.' },
                { q: 'Intercompany receivable ≠ payable. What is the most usual cause?', o: ['A bug', 'An invoice still in an interface, a rate or a period difference', 'The item class', 'The valuation structure'], a: 1, why: 'Timing and setup differences between the two sides.' }
            ],
            cards: [['Seller entries', 'Intercompany COGS / inventory at cost; intercompany receivable / revenue at transfer price.'], ['Buyer entries', 'Inventory / accrual at transfer price; accrual / payable on the AP invoice.'], ['Elimination', 'Internal revenue and COGS, and unrealised profit in stock, removed on consolidation.'], ['Pending for a transfer price', 'Cost processor waits until the trade event has its transfer price.']],
            links: ['cst-distributions', 'scfo-setup']
        }
    ],
    scenario: {
        title: 'A logistics company that owns the stock',
        intro: 'The group creates a logistics company that will own all warehouse stock. Sales companies sell to customers; every shipment crosses entities.',
        win: 'Both companies\' books are right, automatically, and the group view eliminates what it should.',
        lose: 'Some choices would bring the manual spreadsheets back. Try again.',
        steps: [
            { text: 'Which flow covers "sales company sells, logistics warehouse ships"?', choices: [{ t: 'A shipment flow from the logistics company to the sales company', ok: true, fb: 'The shipping entity sells to the selling entity, which sells to the customer.' }, { t: 'A procurement flow', ok: false, fb: 'Procurement flows are for central buying.' }] },
            { text: 'Transfer price policy: cost plus 6 %. Where do you set it?', choices: [{ t: 'A transfer pricing rule (cost plus markup) used by the flow', ok: true, fb: 'Transfer pricing rules hold the internal pricing policy.' }, { t: 'On every sales order line', ok: false, fb: 'Customer prices are a different thing; the internal price is a rule.' }] },
            { text: 'First test shipment: the trade event fails — no supplier for the pair.', choices: [{ t: 'Create the logistics company as a supplier with a site assigned to the sales BU, link it to the pair', ok: true, fb: 'Now the Payables side has a supplier to invoice from.' }, { t: 'Book the AP invoice by hand', ok: false, fb: 'That defeats the automation and will be forgotten next month.' }] },
            { text: 'Month-end: receivable in logistics is 4,200 higher than the payable in sales.', choices: [{ t: 'Look for intercompany AP invoices still in the Payables interface, then rates and periods', ok: true, fb: 'Timing first — the import rejection lab shows them.' }, { t: 'Post a 4,200 adjustment in sales', ok: false, fb: 'An unexplained adjustment hides the real gap.' }] }
        ]
    }
});
