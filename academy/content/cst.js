/* Fusion Academy · Course 4 — Cost Management / Cost Accounting (field reference in content/pdh.js). */
ACADEMY.course({
    id: 'cst', order: 4, code: 'CST', tone: 'cst', short: 'Cost Management',
    title: 'Cost Management & Cost Accounting',
    blurb: 'Cost organizations, books, valuation structures, cost profiles and methods; how inventory and Payables transactions reach costing; cost distributions, accounting, errors, valuation and period end.',
    intro: 'Cost Management turns movements into money. It values every inventory and receiving transaction, keeps item costs per valuation unit, and creates the accounting that Finance closes on. It runs as scheduled processes after the fact — so when something is wrong, it is wrong quietly until month-end. This line teaches the setup, the pipeline, the accounting and the close.',
    audience: ['Cost accountants and inventory accountants', 'Finance controllers closing the period', 'Implementation consultants configuring Cost Management'],
    outcomes: ['Configure cost organizations, cost books, valuation structures and cost profiles for standard, average or actual costing', 'Explain and schedule the processes that bring receiving, inventory and Payables transactions into costing', 'Read cost distributions and the accounting they produce, and fix cost processor and Create Accounting errors', 'Reconcile inventory valuation with the General Ledger and close the cost period with a checklist'],
    prereq: 'Inventory — transactions; Procurement — receiving. Basic debits and credits.',
    lessons: [
        {
            id: 'cst-foundations', title: 'Cost organizations, books, valuation and cost profiles', short: 'Cost orgs & profiles', level: 2, mins: 35,
            goal: 'Configure who is costed and how: cost organizations and their inventory organizations, cost books, valuation structures, cost profiles and cost methods.',
            story: 'Two warehouses carry the same detergent. Finance wants one cost for the company; operations wants to see that the coastal warehouse pays more freight. Whether that is one cost or two is a valuation structure decision — taken once, before the first receipt.',
            body: `## Cost organizations and cost books
A **cost organization** groups inventory organizations that are costed together and belongs to a legal entity. Every inventory organization whose stock must be valued has to be related to a cost organization — an organization with no relationship is simply never costed.

A **cost book** is one costing view of the cost organization, tied to a ledger. A cost organization can have several books (for example a primary book for statutory reporting and a second for management costing), and **cost periods are opened and closed per cost organization and cost book**.

## Valuation structures and valuation units
The **valuation structure** sets the level at which costs are kept:

| Valuation at | Effect |
|---|---|
| Cost organization | One cost for the item across all its inventory organizations |
| Inventory organization | A cost per warehouse (freight differences show) |
| Subinventory, or lot | A cost per subinventory or per lot — for very different stock in one warehouse |

A **valuation unit** is one combination at that level (e.g. cost organization + inventory organization). Item costs are kept, and shown by the itemCosts REST resource, per valuation unit.

## Cost methods
| Method | Unit cost | Where differences go |
|---|---|---|
| Standard | Published from a cost scenario; stock always at standard | Purchase price variance at receipt; revaluation when a new standard is published |
| Perpetual average | Re-averaged with every receipt | Invoice price differences adjust the average for stock still on hand; the rest is a variance |
| Actual | Each receipt is a cost layer; issues consume layers (for example first in, first out) | Layer-based adjustments |

Try both in **Simulators › Perpetual average cost** and **Standard cost variances**.

## Cost profiles
A **cost profile** combines the cost method, the valuation structure and the costing rules (how receipts are priced, how negative quantities are handled). Profiles are assigned:
- by **default cost profiles** — per cost organization and cost book, for all items or by item category of the Costing catalog;
- by **item cost profiles** — for one item, overriding the default, and deciding for example whether the item is an inventory asset and whether a default cost may be used when none is found.

> [!KEY] The item cost profile wins over the default cost profile. If neither exists for an item, its transactions cannot be costed.

## Cost elements and standard costs
**Cost elements** (material, freight, overhead …) split a unit cost; **cost component mappings** tell Cost Management which element receives each part of a receipt or invoice (item price, freight, other charges). Standard costs are entered in a **cost scenario**, reviewed and **published**; they can be loaded with {{fbdi:StandardCostImportTemplate}}.`,
            setup: [['Manage Cost Organizations', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Cost organizations and the inventory organizations related to them.'], ['Manage Cost Books', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Books and their ledgers, assigned to cost organizations.'], ['Manage Valuation Structures', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Cost organization, inventory organization, subinventory or lot level.'], ['Manage Cost Profiles', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Method + valuation structure + rules.'], ['Manage Default Cost Profiles', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Defaults per cost organization, book and costing category.'], ['Manage Item Cost Profiles', 'Cost Accounting work area › Tasks', 'Item-level overrides.'], ['Manage Cost Elements and Cost Component Mappings', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Cost Accounting', 'Elements and how receipt / invoice components map to them.'], ['Manage Cost Scenarios / Manage Standard Costs', 'Cost Accounting work area › Tasks', 'Enter, review and publish standard costs.']],
            work: [['Review Item Costs', 'Navigator › Cost Accounting › Cost Accounting', 'Unit costs per valuation unit and their history.']],
            tables: [['CST_INV_TRANSACTIONS', 'Inventory transactions brought into costing (EXTERNAL_SYSTEM_REF_ID = the inventory transaction id)'], ['CST_TRANSACTIONS', 'Cost transactions created by the cost processor per cost book'], ['CST_INTERFACE_STD_COST_HEADERS', 'Standard cost import headers'], ['CST_INTERFACE_STD_COST_DETAILS', 'Standard cost import details by cost element']],
            jobs: [['Interface Standard Costs', 'Brings imported standard costs into a cost scenario']],
            fbdi: ['StandardCostImportTemplate'], rest: ['itemCosts', 'standardCosts'],
            labs: [
                { title: 'Where is costing set up on this pod?', why: 'Find the cost organization, book, profile and valuation tables.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    object_name LIKE 'CST%'\nAND    (object_name LIKE '%COST_ORG%' OR object_name LIKE '%BOOK%' OR object_name LIKE '%PROFILE%' OR object_name LIKE '%VAL%STRUCT%' OR object_name LIKE '%VAL%UNIT%')\nORDER BY object_name", read: 'Describe and sample the hits to read cost organizations, books and profiles from the data.' },
                { title: 'What a transaction looks like in costing', why: 'A sample of inventory transactions as Cost Management holds them.', kind: 'discover', sql: 'SELECT cit.*\nFROM   fusion.cst_inv_transactions cit\nWHERE  ROWNUM <= 50', read: 'Find the cost organization, inventory organization and item columns, and EXTERNAL_SYSTEM_REF_ID — the id of the inventory transaction.' },
                { title: 'Standard cost imports', why: 'What was loaded into the standard cost interface.', kind: 'discover', sql: 'SELECT * FROM fusion.cst_interface_std_cost_headers WHERE ROWNUM <= 100' }
            ],
            pitfalls: [
                { s: 'The cost processor reports that no cost profile exists for an item.', c: 'No item cost profile and no default cost profile matches the item (often: no category in the Costing catalog).', f: 'Give the item a costing category covered by a default cost profile, or create an item cost profile; the next cost processor run costs the waiting transactions.' },
                { s: 'Transactions of a warehouse are never costed.', c: 'The inventory organization is not related to a cost organization (or not for this cost book).', f: 'Add the relationship in Manage Cost Organizations; then run the transfers and the cost processor.' },
                { s: 'Items are valued at zero.', c: 'No cost was available: no standard published, or a receipt priced at zero, or a default cost not allowed.', f: 'Publish the standard, correct the receipt price, or enter a cost adjustment; review the item cost profile options.' },
                { s: 'The same item has different average costs in two warehouses.', c: 'The valuation structure is at inventory organization level (by design).', f: 'Expected. If one company cost is wanted, the valuation structure must be at cost organization level — a design change best made before go-live.' }
            ],
            quiz: [
                { q: 'An inventory organization is not related to any cost organization. Its transactions are…', o: ['costed at zero', 'never costed', 'costed in the item master', 'costed at standard'], a: 1, why: 'Only inventory organizations related to a cost organization are costed.' },
                { q: 'Which assignment wins for one item?', o: ['The default cost profile', 'The item cost profile', 'The cost method of the ledger', 'The valuation structure'], a: 1, why: 'Item cost profiles override defaults.' },
                { q: 'With valuation at inventory organization level…', o: ['every warehouse can have its own unit cost for the item', 'all warehouses share one cost', 'only subinventories have costs', 'no average is kept'], a: 0, why: 'The valuation unit includes the inventory organization.' },
                { q: 'Cost periods are opened and closed per…', o: ['inventory organization', 'cost organization and cost book', 'ledger only', 'item'], a: 1, why: 'Each cost organization and cost book has its own periods.' },
                { q: 'Under standard costing, buying above standard creates…', o: ['a higher inventory value', 'a purchase price variance at receipt', 'an invoice hold', 'nothing'], a: 1, why: 'Stock stays at standard; the difference is a purchase price variance.' }
            ],
            cards: [['Cost organization', 'Groups inventory organizations costed together; belongs to a legal entity.'], ['Cost book', 'A costing view of a cost organization tied to a ledger; periods are per cost org × book.'], ['Valuation unit', 'One combination of the valuation structure (e.g. cost org + inventory org) holding an item cost.'], ['Cost profile', 'Cost method + valuation structure + rules; assigned by default (by category) or per item.'], ['Three cost methods', 'Standard · perpetual average · actual (layers).']],
            links: ['inv-structure', 'pdh-catalogs', 'cst-flow']
        },
        {
            id: 'cst-flow', title: 'Bringing inventory and Payables transactions into costing', short: 'Transfer to costing', level: 2, mins: 35,
            goal: 'Explain, schedule and monitor the processes that bring receiving, inventory and Payables transactions into Cost Management, and find transactions that are not transferred or not costed.',
            story: 'Finance says stock is under-valued by 2 million. Operations says every receipt is in. Both are right: the receipts are in Inventory, but the transfer to costing has not been scheduled since an upgrade three weeks ago.',
            body: `## The pipeline
| Step | Process | Result |
|---|---|---|
| 1 | {{job:Transfer Transactions from Receiving to Costing}} | Receiving transactions become receipt accounting events ({{t:CMR_RCV_EVENTS}}) |
| 2 | {{job:Create Receipt Accounting Distributions}} | Accrual and receiving distributions for receipts, deliveries, corrections, returns |
| 3 | {{job:Transfer Transactions from Inventory to Costing}} | Inventory transactions copied into {{t:CST_INV_TRANSACTIONS}} |
| 4 | {{job:Transfer Costs to Cost Management}} | Payables invoice price variances and invoice-based costs (freight, other charges) |
| 5 | {{job:Create Cost Accounting Distributions}} | The **cost processor**: values each transaction per cost book ({{t:CST_TRANSACTIONS}}) and creates cost distributions |
| 6 | {{job:Create Accounting}} | Subledger journal entries for Cost Management and Receipt Accounting (lesson 3) |

> [!KEY] Nothing here happens at transaction time. These are scheduled processes: during the day they usually run every hour or two, and at month-end you run them until nothing is waiting.

## How the cost processor thinks
- It processes each valuation unit's transactions **in date order**. A transaction can wait (pending) because an earlier one is not costed yet — typically a delivery waiting for its receipt cost.
- It needs a **cost profile** for the item and an **open cost period** for the transaction date.
- It prices receipts from the order (or invoice-based costs), issues at the current cost (average or standard, or layers), and transfers at the source cost (or the transfer price between legal entities — Supply Chain Financial Orchestration line).
- Errors and pending transactions are listed in the **Cost Accounting** work area (review cost accounting processes); fixing the cause and running the processor again costs them.

## Payables into costing
When an invoice is matched to a purchase order and validated, the difference to the order price (and charges such as freight) can reach Cost Management through {{job:Transfer Costs to Cost Management}}:
- **perpetual average** — the part for stock still on hand adjusts the average cost; the rest is expensed as a variance (Simulators › Perpetual average cost, event "Invoice price difference");
- **standard** — the difference stays a variance; stock remains at standard.

## Watching the pipeline
Three questions show its health — each is a lab below:
1. Are inventory transactions reaching costing?
2. Are transferred transactions being costed?
3. Did the costing jobs run, and did they succeed?`,
            work: [['Scheduled Processes', 'Tools › Scheduled Processes', 'Schedule and monitor the transfers and the cost processor.'], ['Review Cost Accounting Processes', 'Navigator › Cost Accounting › Cost Accounting', 'Processor runs, errors and pending transactions.']],
            tables: [['INV_MATERIAL_TXNS', 'The inventory side'], ['CST_INV_TRANSACTIONS', 'Inventory transactions transferred to costing (EXTERNAL_SYSTEM_REF_ID = inventory transaction id)'], ['CST_TRANSACTIONS', 'Cost transactions per cost book (CST_INV_TRANSACTION_ID links back)'], ['CMR_RCV_EVENTS', 'Receipt accounting events (RCV_TRANSACTION_ID links back)'], ['ESS_REQUEST_HISTORY', 'Scheduled process runs: definition, state, start and end']],
            jobs: [['Transfer Transactions from Receiving to Costing', 'Receiving → receipt accounting'], ['Create Receipt Accounting Distributions', 'Accrual distributions'], ['Transfer Transactions from Inventory to Costing', 'Inventory → costing'], ['Transfer Costs to Cost Management', 'Payables invoice price variances and charges → costing'], ['Create Cost Accounting Distributions', 'The cost processor']],
            labs: [
                { title: '1 · Inventory transactions not yet in costing', why: 'Transactions of the last 7 days with no row in CST_INV_TRANSACTIONS, per organization and day.', sql: "SELECT p.organization_code, TRUNC(mt.transaction_date) AS txn_day, COUNT(*) AS not_transferred\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters p ON p.organization_id = mt.organization_id\nWHERE  mt.transaction_date >= SYSDATE - 7\nAND    NOT EXISTS (SELECT 1 FROM fusion.cst_inv_transactions cit WHERE cit.external_system_ref_id = TO_CHAR(mt.transaction_id))\nGROUP BY p.organization_code, TRUNC(mt.transaction_date)\nORDER BY txn_day, p.organization_code", read: 'Today\'s rows are normal until the next transfer. Older days mean the transfer is not running — or the organization has no cost organization, or the items are not costed.' },
                { title: '2 · Transferred but not costed', why: 'Costing rows of the last 7 days that the cost processor has not costed yet.', sql: "SELECT TRUNC(cit.creation_date) AS transferred_on, COUNT(*) AS not_costed\nFROM   fusion.cst_inv_transactions cit\nWHERE  cit.creation_date >= SYSDATE - 7\nAND    NOT EXISTS (SELECT 1 FROM fusion.cst_transactions ct WHERE ct.cst_inv_transaction_id = cit.cst_inv_transaction_id)\nGROUP BY TRUNC(cit.creation_date)\nORDER BY transferred_on", read: 'A steady backlog means errors or pending transactions — look in the Cost Accounting work area.' },
                { title: '3 · Did the costing jobs run?', why: 'Runs of costing processes in the last 7 days by state.', sql: "SELECT SUBSTR(definition, INSTR(definition, '/', -1) + 1) AS job,\n       CASE state WHEN 12 THEN 'SUCCEEDED' WHEN 11 THEN 'WARNING' WHEN 10 THEN 'ERROR' WHEN 9 THEN 'CANCELLED' WHEN 3 THEN 'RUNNING' ELSE TO_CHAR(state) END AS state,\n       COUNT(*) AS runs, MAX(processend) AS last_end\nFROM   ess_request_history\nWHERE  processstart >= SYSDATE - 7\nAND    (UPPER(definition) LIKE '%COST%' OR UPPER(definition) LIKE '%CMR%' OR UPPER(definition) LIKE '%RECEIPTACCOUNTING%')\nGROUP BY SUBSTR(definition, INSTR(definition, '/', -1) + 1),\n       CASE state WHEN 12 THEN 'SUCCEEDED' WHEN 11 THEN 'WARNING' WHEN 10 THEN 'ERROR' WHEN 9 THEN 'CANCELLED' WHEN 3 THEN 'RUNNING' ELSE TO_CHAR(state) END\nORDER BY last_end DESC", read: 'Job definition names are technical (they differ from the display names). No runs at all for a job means it is not scheduled.' },
                { title: 'One inventory transaction to its cost', why: 'An inventory transaction, its costing row, its cost transaction and its distribution lines.', params: [{ n: 'P_TXN', l: 'Inventory transaction id', d: '', ph: 'from INV_MATERIAL_TXNS' }], sql: "SELECT cit.cst_inv_transaction_id, cit.external_system_ref_id AS inv_transaction_id, ct.transaction_id AS cost_transaction_id,\n       ccd.distribution_id, ccdl.line_type, ccdl.accounted_amount\nFROM   fusion.cst_inv_transactions cit\nLEFT JOIN fusion.cst_transactions ct ON ct.cst_inv_transaction_id = cit.cst_inv_transaction_id\nLEFT JOIN fusion.cst_cost_distributions ccd ON ccd.transaction_id = ct.transaction_id\nLEFT JOIN fusion.cst_cost_distribution_lines ccdl ON ccdl.distribution_id = ccd.distribution_id\nWHERE  cit.external_system_ref_id = {{P_TXN}}" }
            ],
            pitfalls: [
                { s: 'Stock value is far below the warehouse figures.', c: 'Transfers to costing or the cost processor are not scheduled (often after an upgrade or a cloned pod), so recent transactions are not valued.', f: 'Check lab 3; schedule the transfers and the cost processor; run them until the backlog (labs 1 and 2) is gone.' },
                { s: 'Many transactions stay pending in the cost processor.', c: 'They wait for an earlier transaction of the same valuation unit (usually a receipt not costed), for a cost, or for an open period.', f: 'Fix the first transaction in the chain (its error), open the period if appropriate, then run the processor again.' },
                { s: 'Invoice price differences never change the average cost.', c: 'Transfer Costs to Cost Management is not run, the invoices are not validated, or the cost profile is standard.', f: 'Validate the invoices, schedule the transfer, and confirm the cost method.' },
                { s: 'Month-end run order produces errors that disappear on a second run.', c: 'Processes ran out of order (deliveries costed before receipts transferred).', f: 'Run in order: receiving transfer → receipt accounting distributions → inventory transfer → costs from Payables → cost accounting distributions → create accounting; repeat until nothing is pending.' }
            ],
            quiz: [
                { q: 'Which process values inventory transactions and creates cost distributions?', o: ['Transfer Transactions from Inventory to Costing', 'Create Cost Accounting Distributions', 'Create Accounting', 'Collect Revenue Recognition Information'], a: 1, why: 'Create Cost Accounting Distributions is the cost processor.' },
                { q: 'How do you find an inventory transaction in CST_INV_TRANSACTIONS?', o: ['By the item number', 'By EXTERNAL_SYSTEM_REF_ID = the inventory transaction id', 'By the receipt number', 'It is not stored there'], a: 1, why: 'The costing row keeps the inventory transaction id as its external reference.' },
                { q: 'Why can a delivery stay pending in the cost processor?', o: ['It waits for an earlier transaction of the same valuation unit, such as its receipt', 'Deliveries are never costed', 'Because the item is lot controlled', 'Because the GL is open'], a: 0, why: 'The processor costs in date order per valuation unit.' },
                { q: 'Under perpetual average costing, an invoice price above the PO price for goods still on hand…', o: ['is ignored', 'adjusts the average cost for the share still on hand', 'creates a purchase price variance at receipt', 'puts the invoice on hold forever'], a: 1, why: 'The share on hand adjusts the average; the rest is expensed.' }
            ],
            cards: [['Costing pipeline', 'Receiving → costing · receipt accounting distributions · inventory → costing · costs from Payables · cost accounting distributions · create accounting.'], ['Cost processor', 'Create Cost Accounting Distributions: values transactions per cost book in date order.'], ['CST_INV_TRANSACTIONS.EXTERNAL_SYSTEM_REF_ID', 'The id of the inventory transaction that was transferred.'], ['Pending transaction', 'Waits for an earlier transaction, a cost or an open period.']],
            links: ['inv-txns', 'po-p2i', 'cst-distributions']
        },
        {
            id: 'cst-distributions', title: 'Cost accounting distributions, accounting entries and errors', short: 'Distributions & accounting', level: 3, mins: 35,
            goal: 'Read the cost distributions of each kind of transaction, know the accounting they produce, and fix cost processor and Create Accounting errors.',
            story: 'A scrap of 400 damaged bottles shows in the inventory, but the GL scrap account is empty and an "account not valid" error sits in the accounting log. The cost was right; the journal was not — because the account alias points to an account that was end-dated last month.',
            body: `## From cost to journal entry
1. The cost processor values a transaction and writes **cost distributions**: a header per transaction and cost book ({{t:CST_COST_DISTRIBUTIONS}}) with lines ({{t:CST_COST_DISTRIBUTION_LINES}}) — each line has a line type (inventory valuation, offset, cost of goods sold, variance …), an amount and an account.
2. {{job:Create Accounting}} for the Cost Management (and Receipt Accounting) subledger turns them into **subledger journal entries** ({{t:XLA_AE_HEADERS}} and {{t:XLA_AE_LINES}}) using the subledger accounting method: event classes and types, journal line rules and **account derivation rules**.
3. The entries are transferred to the General Ledger and posted.

## The entries you should recognise
| Event | Debit | Credit |
|---|---|---|
| Receipt (receive) | Receiving inspection | Accrual — uninvoiced receipts |
| Delivery to stock | Inventory valuation | Receiving inspection |
| Sales order issue | Deferred cost of goods sold | Inventory valuation |
| Cost of goods sold recognition | Cost of goods sold | Deferred cost of goods sold |
| Miscellaneous issue (scrap) | The alias or charge account | Inventory valuation |
| Cycle count gain | Inventory valuation | Inventory adjustment account |
| In-transit shipment to another organization | In-transit inventory (or intercompany receivable) | Inventory valuation (source) |
| Average cost adjustment / revaluation | Inventory valuation | Cost adjustment account |
| Invoice price variance on stock still held (average) | Inventory valuation | The accrual / variance clearing |

> [!KEY] Cost of goods sold is recognised **in step with revenue**: the issue first goes to deferred COGS, and COGS follows the revenue recognised in Receivables ({{job:Collect Revenue Recognition Information}} feeds the cost processor).

## Where accounts come from
Account derivation rules use sources such as the inventory organization, subinventory, item, item category, cost element, transaction type or account alias to build each account. A rule that returns an end-dated or invalid combination makes Create Accounting fail for that transaction — the cost is right, the journal is missing.

## Two kinds of errors
| Where | Typical causes | Where to look |
|---|---|---|
| Cost processor (costing) | No cost profile, no cost, period closed, waiting for an earlier transaction | Cost Accounting work area — review the processes and transactions in error |
| Create Accounting (journals) | Invalid or end-dated account, GL period not open, missing rule | The Create Accounting output and accounting errors ({{t:XLA_ACCOUNTING_ERRORS}}) |

Run **Create Accounting in draft** to see the entries without committing them, fix, then run it in final mode with transfer to GL.`,
            setup: [['Manage Subledger Accounting Methods', 'Setup and Maintenance › Financials › Subledger Accounting', 'The method used by Cost Management and Receipt Accounting.'], ['Manage Account Rules', 'Setup and Maintenance › Financials › Subledger Accounting', 'Account derivation rules and their sources.']],
            work: [['Review Cost Accounting Distributions', 'Navigator › Cost Accounting › Cost Accounting', 'Distributions per transaction, cost book and line type.'], ['Create Accounting', 'Cost Accounting › Tasks (or Scheduled Processes)', 'Draft or final; transfer and post to GL.']],
            tables: [['CST_COST_DISTRIBUTIONS', 'Distribution header per cost transaction and cost book'], ['CST_COST_DISTRIBUTION_LINES', 'Lines: line type, accounted amount, account'], ['XLA_AE_HEADERS', 'Subledger journal headers (entry status, GL transfer status)'], ['XLA_AE_LINES', 'Subledger journal lines (accounting class, debits, credits, account)'], ['XLA_ACCOUNTING_ERRORS', 'Why Create Accounting failed for an event']],
            jobs: [['Create Accounting', 'Creates subledger journal entries (draft or final) and transfers them to GL'], ['Collect Revenue Recognition Information', 'Brings revenue recognition from Receivables so COGS follows revenue']],
            labs: [
                { title: 'Cost distribution lines of the last 30 days', why: 'Which kinds of lines the cost processor creates, and their amounts.', sql: "SELECT ccdl.line_type, COUNT(*) AS lines, ROUND(SUM(ccdl.accounted_amount), 2) AS amount\nFROM   fusion.cst_cost_distribution_lines ccdl\nJOIN   fusion.cst_cost_distributions ccd ON ccd.distribution_id = ccdl.distribution_id\nWHERE  ccd.creation_date >= SYSDATE - 30\nGROUP BY ccdl.line_type\nORDER BY lines DESC" },
                { title: 'Which subledgers are the costing ones?', why: 'The application ids of Cost Management and Receipt Accounting in subledger accounting.', kind: 'discover', sql: "SELECT s.application_id, t.application_name\nFROM   fusion.xla_subledgers s\nJOIN   fusion.fnd_application_tl t ON t.application_id = s.application_id AND t.language = USERENV('LANG')\nWHERE  UPPER(t.application_name) LIKE '%COST%' OR UPPER(t.application_name) LIKE '%RECEIPT%'", read: 'Use these ids to filter the accounting labs below to costing.' },
                { title: 'Accounting errors of the last 7 days', why: 'Create Accounting errors by subledger and message.', sql: "SELECT e.application_id, SUBSTR(e.encoded_msg, 1, 200) AS message, COUNT(*) AS errors, MAX(e.creation_date) AS last_seen\nFROM   fusion.xla_accounting_errors e\nWHERE  e.creation_date >= SYSDATE - 7\nGROUP BY e.application_id, SUBSTR(e.encoded_msg, 1, 200)\nORDER BY errors DESC", read: 'One message with many errors is one rule or one account to fix.' },
                { title: 'Journal entries not final or not in GL', why: 'Subledger entries of the last two months by status.', sql: "SELECT xah.application_id, xah.accounting_entry_status_code AS entry_status, xah.gl_transfer_status_code AS gl_transfer, COUNT(*) AS entries\nFROM   fusion.xla_ae_headers xah\nWHERE  xah.accounting_date >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -1)\nGROUP BY xah.application_id, xah.accounting_entry_status_code, xah.gl_transfer_status_code\nORDER BY entries DESC", read: 'Draft or not-transferred entries of the costing subledgers at month-end are work still to do.' }
            ],
            pitfalls: [
                { s: 'Create Accounting fails with an invalid or end-dated account.', c: 'An account derivation rule (or an account alias, a subinventory default) builds a combination that is disabled or end-dated.', f: 'Correct the rule or the source value (alias, subinventory), or re-enable the combination; run Create Accounting again.' },
                { s: 'Create Accounting says the GL period is not open.', c: 'The accounting date falls in a GL period that is closed or not yet open.', f: 'Open the period in GL (or agree a date in the open period), then run Create Accounting.' },
                { s: 'COGS stays in deferred COGS.', c: 'Revenue is not recognised yet, or Collect Revenue Recognition Information is not run.', f: 'Check the invoice and revenue status in Receivables; schedule the collection process before the cost processor.' },
                { s: 'Distributions exist but no journal entry.', c: 'Create Accounting has not run in final mode for the costing subledger.', f: 'Run Create Accounting (final, transfer to GL) for Cost Management and Receipt Accounting.' }
            ],
            quiz: [
                { q: 'A sales order issue first debits…', o: ['Cost of goods sold', 'Deferred cost of goods sold', 'Accrual', 'Receiving inspection'], a: 1, why: 'COGS is recognised later, in step with revenue.' },
                { q: 'The cost is correct but no journal exists, and the log says the account is not valid. Where is the problem?', o: ['The cost processor', 'Account derivation (rule or source account)', 'The item cost profile', 'The inventory transaction'], a: 1, why: 'Create Accounting failed while building the account; the costing itself succeeded.' },
                { q: 'At receipt of goods, the credit goes to…', o: ['Inventory valuation', 'The accrual for uninvoiced receipts', 'COGS', 'Supplier liability'], a: 1, why: 'Receive: Dr receiving inspection, Cr accrual.' },
                { q: 'Which mode lets you review entries before committing them?', o: ['Final', 'Draft', 'Post', 'Transfer'], a: 1, why: 'Draft accounting shows the entries without finalising them.' }
            ],
            cards: [['Cost distribution line', 'Line type (valuation, offset, COGS, variance …), amount, account — created by the cost processor.'], ['Create Accounting', 'Turns distributions into subledger journals with the accounting method; draft or final; transfer to GL.'], ['Deferred COGS', 'Sales issues go here first; COGS follows recognised revenue.'], ['Two error places', 'Cost processor (costing) vs Create Accounting (journals).']],
            links: ['cst-flow', 'scfo-accounting', 'cst-valuation']
        },
        {
            id: 'cst-valuation', title: 'Inventory valuation and period end', short: 'Valuation & period close', level: 3, mins: 35,
            goal: 'Report and reconcile inventory valuation with the General Ledger, and close the cost accounting period with a checklist that leaves nothing pending.',
            story: 'Day 1 of the new month, 09:00: the CFO wants the inventory figure. The checklist below is what lets you give it at noon — with a reconciliation that explains every difference — instead of on day 5.',
            body: `## What valuation is
Inventory value = on-hand quantity × unit cost, summed per **valuation unit**, per cost organization and cost book, at a date. Read it in the inventory valuation report, in Review Item Costs, or through {{rest:itemCosts}}.

## Reconciling with the General Ledger
The valuation should equal the balance of the inventory valuation accounts in GL for the same cost organization, book and date. Differences come from:
- transactions **not yet costed** or **not yet accounted** (pipeline backlog);
- **manual GL journals** posted to inventory accounts;
- stock **in transit** valued in an in-transit account;
- receipts into **expense subinventories** or of non-asset items;
- accounting dated in a **different period** than the transaction.

> [!TIP] Reconcile monthly, by cost organization and cost book. A difference explained every month stays small; one ignored for a year is an audit finding.

## Cost accounting periods
Each cost organization and cost book has its own periods, managed in {{task:Manage Cost Accounting Periods}}. You open the new period before transactions arrive in it, and close the old one when nothing is left to cost or account. Back-dated transactions after the close are refused (or must use the open period).

## The period-end checklist
1. **Inventory** — no rows left in pending transactions; in-transit shipments reviewed.
2. **Receiving** — receipts entered; receiving interface clean.
3. **Payables** — invoices validated; holds reviewed.
4. **Transfers** — receiving, inventory and Payables costs transferred to costing.
5. **Cost processor** — create receipt and cost accounting distributions until nothing is pending.
6. **Errors** — every cost processor error fixed and re-run.
7. **Revenue / COGS** — collect revenue recognition information so COGS follows revenue.
8. **Create Accounting** — final, transferred and posted, for Cost Management and Receipt Accounting.
9. **Reconcile** — accrual balances and inventory valuation against GL.
10. **Close** the cost accounting period — then the GL period.

The lab **Month-end readiness** checks steps 1 to 5 on your pod in one query.`,
            setup: [['Manage Cost Accounting Periods', 'Cost Accounting work area › Tasks', 'Open and close periods per cost organization and book.']],
            work: [['Review Item Costs', 'Navigator › Cost Accounting › Cost Accounting', 'Unit costs per valuation unit.'], ['Inventory valuation report', 'Cost Accounting › Reports and Analytics', 'Valuation at a date by cost organization and book.']],
            tables: [['INV_ONHAND_QUANTITIES_DETAIL', 'Quantities being valued'], ['CST_INV_TRANSACTIONS', 'Transferred transactions'], ['CST_TRANSACTIONS', 'Costed transactions'], ['CMR_RCV_EVENTS', 'Receipt accounting events'], ['XLA_AE_HEADERS', 'Accounting status of the costing subledgers']],
            rest: ['itemCosts'],
            labs: [
                { title: 'Month-end readiness', why: 'Every pipeline backlog of the current month in one answer.', sql: "SELECT 'Inventory interface rows still waiting or in error' AS check_item, COUNT(*) AS row_count FROM fusion.inv_transactions_interface\nUNION ALL\nSELECT 'Receiving interface rows not completed', COUNT(*) FROM fusion.rcv_transactions_interface WHERE processing_status_code <> 'COMPLETED'\nUNION ALL\nSELECT 'Inventory transactions this month not transferred to costing', COUNT(*) FROM fusion.inv_material_txns mt\n WHERE mt.transaction_date >= TRUNC(SYSDATE, 'MM')\n AND NOT EXISTS (SELECT 1 FROM fusion.cst_inv_transactions cit WHERE cit.external_system_ref_id = TO_CHAR(mt.transaction_id))\nUNION ALL\nSELECT 'Transferred this month but not costed', COUNT(*) FROM fusion.cst_inv_transactions cit\n WHERE cit.creation_date >= TRUNC(SYSDATE, 'MM')\n AND NOT EXISTS (SELECT 1 FROM fusion.cst_transactions ct WHERE ct.cst_inv_transaction_id = cit.cst_inv_transaction_id)\nUNION ALL\nSELECT 'Receiving transactions this month without receipt accounting', COUNT(*) FROM fusion.rcv_transactions rt\n WHERE rt.transaction_date >= TRUNC(SYSDATE, 'MM')\n AND NOT EXISTS (SELECT 1 FROM fusion.cmr_rcv_events e WHERE e.rcv_transaction_id = rt.transaction_id)\nUNION ALL\nSELECT 'Unreleased invoice holds', COUNT(*) FROM fusion.ap_holds_all h WHERE h.release_lookup_code IS NULL", read: 'Ready to close when the first five are zero (or explained). The holds row is for Payables to review.' },
                { title: 'Which tables hold unit costs on this pod?', why: 'Costing tables that have both an item and a unit cost column.', kind: 'discover', sql: "SELECT table_name, COUNT(*) AS matching_columns\nFROM   all_tab_columns\nWHERE  table_name LIKE 'CST%'\nAND    column_name IN ('INVENTORY_ITEM_ID', 'UNIT_COST')\nGROUP BY table_name\nHAVING COUNT(*) = 2\nORDER BY table_name", read: 'Sample the hits to read item costs per valuation unit with SQL; the itemCosts REST resource gives the same with names.' },
                { title: 'Where are the cost periods?', why: 'Find the cost accounting period tables.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    object_name LIKE 'CST%PERIOD%'\nORDER BY object_name" }
            ],
            pitfalls: [
                { s: 'The cost accounting period cannot be closed.', c: 'Transactions of the period are still uncosted, pending or in error, or distributions are not accounted.', f: 'Run the checklist (lab Month-end readiness), fix errors, run the processes until nothing is pending, then close.' },
                { s: 'Valuation does not match the GL inventory account.', c: 'Uncosted or unaccounted transactions, manual journals, in-transit stock, expense subinventories or period differences.', f: 'Reconcile item by item cause: run the backlog, list manual journals on the account, add in-transit, and document the rest.' },
                { s: 'A back-dated transaction is refused after the close.', c: 'The period is closed for costing.', f: 'Date it in the open period with a note, or ask whether the period may be reopened (usually not after reporting).' }
            ],
            quiz: [
                { q: 'Inventory valuation is calculated per…', o: ['ledger', 'valuation unit, per cost organization and book', 'item only', 'subinventory only'], a: 1, why: 'Costs are kept per valuation unit within a cost organization and book.' },
                { q: 'Which is NOT a usual reason for valuation ≠ GL?', o: ['Manual journals on inventory accounts', 'Uncosted transactions', 'Stock in transit', 'The item description changed'], a: 3, why: 'Descriptions do not affect values.' },
                { q: 'What comes right before closing the cost period?', o: ['Opening the next GL year', 'Create Accounting final and the reconciliations', 'Item import', 'A new cost scenario'], a: 1, why: 'Close only after accounting is final and balances are reconciled.' },
                { q: 'Cost periods are closed…', o: ['once for the company', 'per cost organization and cost book', 'per inventory organization', 'automatically with GL'], a: 1, why: 'Each cost organization and book closes its own periods.' }
            ],
            cards: [['Valuation = ?', 'On-hand × unit cost per valuation unit, per cost organization and book, at a date.'], ['Valuation vs GL differences', 'Backlog · manual journals · in transit · expense subinventories · period mismatch.'], ['Period-end order', 'Clean interfaces → transfer → cost → fix errors → COGS → create accounting → reconcile → close.'], ['Manage Cost Accounting Periods', 'Open and close cost periods per cost organization and book.']],
            links: ['cst-distributions', 'inv-counting']
        }
    ],
    scenario: {
        title: 'Closing the month for a distributor',
        intro: 'It is the first working day of the month. The CFO wants the inventory figure by noon.',
        win: 'Closed with a reconciliation you could hand to the auditor.',
        lose: 'A few steps would leave a difference nobody could explain. Try again.',
        steps: [
            { text: 'Month-end readiness shows 1,240 inventory transactions of last month not transferred to costing.', choices: [{ t: 'Run the inventory transfer and the cost processor, then check again', ok: true, fb: 'The backlog is the pipeline, not lost value.' }, { t: 'Post a GL journal for the estimated difference', ok: false, fb: 'Manual journals on inventory accounts create a permanent reconciling item.' }] },
            { text: '60 transactions stay pending: they wait for receipts whose PO price was zero.', choices: [{ t: 'Correct the receipt pricing (or cost adjustment), then run the processor again', ok: true, fb: 'Fixing the first transaction in the chain releases the others.' }, { t: 'Close the period anyway', ok: false, fb: 'The period will not close with pending transactions — and the value would be wrong.' }] },
            { text: 'Create Accounting fails on 12 scrap issues: account not valid.', choices: [{ t: 'Fix the account alias (end-dated account) and re-run Create Accounting', ok: true, fb: 'The cost is right; the journal needs a valid account.' }, { t: 'Re-run the cost processor', ok: false, fb: 'Costing succeeded; the failure is in account derivation.' }] },
            { text: 'Valuation is 18,400 below GL. You find 18,400 of in-transit stock between two warehouses.', choices: [{ t: 'Document it as in-transit in the reconciliation', ok: true, fb: 'Explained difference: it clears when the receipt is made.' }, { t: 'Adjust the valuation up by 18,400', ok: false, fb: 'It is already valued — in the in-transit account.' }] },
            { text: 'Everything is costed, accounted and reconciled.', choices: [{ t: 'Close the cost accounting period, then the GL period', ok: true, fb: 'Cost first, then GL.' }, { t: 'Close GL first', ok: false, fb: 'Late costing journals would then have no open GL period.' }] }
        ]
    }
});
