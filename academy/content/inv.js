/* Fusion Academy · Course 2 — Inventory Management (field reference in content/pdh.js). */
ACADEMY.course({
    id: 'inv', order: 2, code: 'INV', tone: 'inv', short: 'Inventory',
    title: 'Inventory Management',
    blurb: 'Inventory organizations, subinventories and on-hand; receipts, transfers, miscellaneous transactions, cycle counts and physical inventory; integration with Hub2U, IIP, 3PL / WMS and downstream systems.',
    intro: 'Inventory is where the physical world meets the books. Every receipt, move and adjustment is a transaction that Costing values and Finance reports, and every external warehouse or hub that feeds Fusion is one more source of truth to reconcile. This line teaches the structure, the transactions, the counting, and the integration discipline that keeps Fusion on-hand equal to the shelf.',
    audience: ['Inventory controllers, warehouse supervisors and stock accountants', 'Integration analysts connecting Hub2U, IIP, 3PL and WMS systems', 'Implementation consultants configuring Inventory'],
    outcomes: ['Configure inventory organizations, subinventories, locators, units of measure and interorganization parameters', 'Read on-hand, reservations, lots and availability — and explain why available is less than on-hand', 'Perform and trace receipts, transfers and miscellaneous transactions, and fix pending transactions', 'Design cycle counts with ABC classes, tolerances and approvals, and run a physical inventory', 'Integrate external hubs and warehouses safely: idempotent messages, owned error queues, daily reconciliation'],
    prereq: 'Product Data Hub — the item data model.',
    lessons: [
        {
            id: 'inv-structure', title: 'Inventory organizations, subinventories and locators', short: 'Orgs, subinventories, locators', level: 1, mins: 30,
            goal: 'Configure where stock lives — inventory organizations and their parameters, subinventories, locators, units of measure and the shipping network between organizations.',
            story: 'A new cross-dock opens in Plaine Magnien. It needs to receive from suppliers, transfer to two stores and never hold stock for more than a day. Every one of those needs is a setup decision: organization type, subinventories, locator control, and an interorganization parameter to each store.',
            body: `## Where inventory sits in the enterprise
**Legal entity** (owns the goods and the books) → **business unit** → **inventory organization** (a warehouse, store, plant or cross-dock). Each inventory organization also belongs to a **cost organization**, which decides how its stock is valued (Cost Management line).

An organization's usage decides what it can do: an *item organization* only defines items (an item master often is one), an *inventory organization* also holds stock and transactions.

## Organization parameters
{{task:Manage Inventory Organization Parameters}} holds the rules every transaction in the organization follows. The ones that cause most surprises:
- **Item master organization** — which master its items come from.
- **Schedule** — the workday calendar used for lead times and planning.
- **Locator control** — none, predefined, dynamic entry, or decided at subinventory level.
- **Lot and serial** — uniqueness and default generation (prefix, starting number).
- **Negative balances** — whether on-hand may go below zero (see the average cost simulator for what that does to costs).
- Picking and shipping options — pick confirmation, default pick subinventories, packing.

## Subinventories
A {{g:Subinventory|subinventory}} is a physical or logical part of an organization: main stores, finished goods, staging, quarantine, returns. On each you decide:

| Setting | Why it matters |
|---|---|
| Quantity tracked | Whether on-hand is kept at all |
| Asset subinventory | Stock is valued (asset) or expensed on receipt (expense subinventory) |
| Reservable / include in available to promise / nettable | Whether sales orders and planning can count on this stock |
| Locator control | Bins required, and how they are entered |
| Material status | Which transactions are allowed — e.g. quarantine allows transfers but no picking |
| Picking order | The order pick release suggests subinventories in |

> [!WARN] Receiving an asset item into an **expense** subinventory expenses it: the quantity may be tracked, but it never reaches the inventory valuation.

## Locators
{{g:Locator|Locators}} are bins (aisle-rack-shelf) inside a subinventory, defined by the stock locators flexfield structure. *Predefined* locators must exist before use; *dynamic* lets users create one by typing it.

## Units of measure
UOMs belong to classes (Quantity, Weight, Volume …), each with a base unit. Conversions are **standard** (whole class), **item-specific** (one item: 1 box = 24 each) or **interclass** (between classes for one item: 1 each = 0.4 kg). A transaction in a UOM with no path to the item's primary UOM is rejected.

## Moving stock between organizations
{{task:Manage Interorganization Parameters}} defines the shipping network from one organization to another: **direct** (one transaction, stock moves at once) or **in transit** (ship, then receive later), the FOB point (who owns in-transit stock), the receipt routing at the destination, and whether a transfer order is required. No parameter between two organizations means no transfer between them.`,
            setup: [['Manage Inventory Organizations', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'Organization, location, business unit, legal entity, usage.'], ['Manage Inventory Organization Parameters', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'Master, schedule, locator, lot / serial, negative balances, picking.'], ['Manage Subinventories and Locators', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'Subinventories, their flags and material status; locators.'], ['Manage Units of Measure', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Units of Measure', 'UOM classes, base units, UOMs.'], ['Manage Unit of Measure Conversions', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Units of Measure', 'Standard, item-specific and interclass conversions.'], ['Manage Interorganization Parameters', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'Shipping networks: direct or in transit, FOB, routing, transfer order required.']],
            tables: [['INV_ORG_PARAMETERS', 'Organization parameters (code, master organization, locator control …)'], ['INV_ORGANIZATION_DEFINITIONS_V', 'Organizations with names, business unit and legal entity'], ['INV_SECONDARY_INVENTORIES', 'Subinventories and their settings'], ['INV_ITEM_LOCATIONS', 'Locators'], ['INV_UNITS_OF_MEASURE_B', 'Units of measure'], ['INV_UOM_CONVERSIONS', 'UOM conversions (standard and item-specific)'], ['INV_INTERORG_PARAMETERS', 'Shipping networks between organizations (verify on your pod)']],
            rest: ['inventoryOrganizations', 'unitsOfMeasure'],
            labs: [
                { title: 'Organizations and their names', why: 'Every inventory organization with its name and item master.', sql: "SELECT p.organization_code, d.organization_name, p.organization_id, p.master_organization_id\nFROM   fusion.inv_org_parameters p\nLEFT JOIN fusion.inv_organization_definitions_v d ON d.organization_id = p.organization_id\nORDER BY p.organization_code" },
                { title: 'Subinventories and how they behave', why: 'The settings that decide valuation, tracking and bins per subinventory.', sql: "SELECT p.organization_code, s.secondary_inventory_name AS subinventory, s.description,\n       s.asset_inventory, s.quantity_tracked, s.locator_type, s.disable_date\nFROM   fusion.inv_secondary_inventories s\nJOIN   fusion.inv_org_parameters p ON p.organization_id = s.organization_id\nORDER BY p.organization_code, s.secondary_inventory_name", read: 'Flags are usually 1 = yes, 2 = no. An asset_inventory of 2 is an expense subinventory. A disable_date in the past means the subinventory cannot be used.' },
                { title: 'Locators per subinventory', why: 'Where bins are used and how many.', sql: "SELECT p.organization_code, l.subinventory_code, COUNT(*) AS locators\nFROM   fusion.inv_item_locations l\nJOIN   fusion.inv_org_parameters p ON p.organization_id = l.organization_id\nGROUP BY p.organization_code, l.subinventory_code\nORDER BY p.organization_code, locators DESC" },
                { title: 'Shipping networks', why: 'Which organizations may transfer to which, and how.', kind: 'discover', sql: 'SELECT * FROM fusion.inv_interorg_parameters WHERE ROWNUM <= 200', read: 'Describe the table: look for the from / to organization, the transfer type (direct or in transit) and the FOB point.' }
            ],
            pitfalls: [
                { s: '"The subinventory is not valid for this item."', c: 'The item restricts subinventories (item subinventory list) and this one is not on it, or the subinventory is disabled.', f: 'Add the subinventory to the item\'s list or remove the restriction; check the disable date of the subinventory.' },
                { s: '"A locator is required."', c: 'Locator control is on for the organization, the subinventory or the item, and no locator was given.', f: 'Enter a locator; create it first if control is predefined. Decide locator control at the level the warehouse really works at.' },
                { s: 'A transaction is rejected for its unit of measure.', c: 'No conversion between the transaction UOM and the item\'s primary UOM.', f: 'Add a standard or item-specific conversion (Manage Unit of Measure Conversions), or send the transaction in the primary UOM.', sql: "SELECT * FROM fusion.inv_uom_conversions WHERE ROWNUM <= 200" },
                { s: 'A transfer between two organizations is not allowed.', c: 'No interorganization parameters (shipping network) from the source to the destination.', f: 'Define the shipping network in Manage Interorganization Parameters — direct or in transit, FOB point, routing.' },
                { s: 'Received stock does not appear in the inventory valuation.', c: 'It was received into an expense subinventory, or the item is not an inventory asset / not costed.', f: 'Move future receipts to an asset subinventory; review the item\'s Costing attributes; correct past receipts with Cost Management.' }
            ],
            quiz: [
                { q: 'Goods received into an expense subinventory are…', o: ['valued in inventory', 'expensed on receipt', 'rejected', 'held in transit'], a: 1, why: 'An expense subinventory expenses the receipt; the stock is not part of the inventory valuation.' },
                { q: 'Which setup makes a transfer between two inventory organizations possible?', o: ['Manage Subinventories and Locators', 'Manage Interorganization Parameters', 'Manage Units of Measure', 'Manage Item Classes'], a: 1, why: 'The interorganization parameters define the shipping network between the two organizations.' },
                { q: 'A transfer type of "in transit" means…', o: ['the stock moves in one transaction', 'the source ships and the destination receives later', 'the transfer needs no receipt', 'only subinventory transfers are allowed'], a: 1, why: 'In-transit transfers are shipped and received in two steps; the FOB point decides ownership in between.' },
                { q: '1 box = 24 each for one item only is a…', o: ['standard conversion', 'item-specific conversion', 'interclass conversion', 'UOM class'], a: 1, why: 'Item-specific conversions apply to one item.' },
                { q: 'Which subinventory setting stops picking but still allows transfers (e.g. quarantine)?', o: ['Locator control', 'Material status', 'Picking order', 'Asset subinventory'], a: 1, why: 'Material status disallows chosen transaction types for a subinventory, locator, lot or serial.' }
            ],
            cards: [['Inventory organization', 'A place that holds stock and transactions; belongs to a business unit, a legal entity and a cost organization.'], ['Asset vs expense subinventory', 'Asset: stock is valued. Expense: stock is expensed on receipt.'], ['Material status', 'Allows or disallows transaction types for a subinventory, locator, lot or serial.'], ['Interorganization parameters', 'The shipping network between two organizations: direct or in transit, FOB point, routing.'], ['Three kinds of UOM conversion', 'Standard · item-specific · interclass.']],
            links: ['pdh-nir', 'cst-foundations', 'sco-transfers']
        },
        {
            id: 'inv-onhand', title: 'On-hand balances, reservations and availability', short: 'On-hand & availability', level: 1, mins: 25,
            goal: 'Read on-hand at every level (organization, subinventory, locator, lot, serial), and explain the gap between on-hand, reserved and available.',
            story: 'The screen shows 240 cases of cooking oil, yet the picker is told "insufficient quantity available". Both are right: 180 are reserved for a key account and 40 sit in a quarantine subinventory. Availability is a calculation, not a column.',
            body: `## How on-hand is stored
{{t:INV_ONHAND_QUANTITIES_DETAIL}} keeps on-hand in **layers**: one row per item, organization, subinventory, locator, lot (and other dimensions such as owning party or LPN) and receipt date. A receipt adds a row; issues consume rows. The total on-hand is the sum, and DATE_RECEIVED gives the age of each layer — which is how stock ageing reports work.

## On-hand is not available
| Quantity | Meaning |
|---|---|
| On-hand | Physically recorded in Fusion |
| Reserved | Promised to a demand (a sales order line, an account issue, a transfer) |
| Available to reserve | On-hand that is not reserved and sits where reservations are allowed |
| Available to transact | What a transaction may take now: on-hand minus reservations and stock whose material status, lot status or expiry blocks the transaction |

> [!KEY] When on-hand and "available" disagree, look in this order: reservations, material status (subinventory, locator, lot, serial), lot expiry, and pending transactions not yet processed.

## Reservations
A reservation ties supply (usually on-hand, sometimes a purchase order or a transfer) to a demand. Sales orders reserve during scheduling or pick release; people can reserve manually in {{task:Manage Reservations}}; integrations use {{rest:inventoryReservations}}. Reservations live in {{t:INV_RESERVATIONS}}.

## Lots, serials and shelf life
- A {{g:Lot|lot}} has an expiration date (from the item's shelf life days when generated), a lot status and optionally grade and origination dates. Expired lots are not available.
- A serial number has a **status** (in stores, issued out, in transit …) that says where it is now.
- {{t:INV_LOT_NUMBERS}} and {{t:INV_SERIAL_NUMBERS}} hold them.

## Owned by someone else
Consigned stock belongs to a supplier until it is consumed (ownership transfer), and the owning party is another on-hand dimension — so the same item can show two balances in one bin, one of them not yours.`,
            work: [['Manage Item Quantities', 'Navigator › Supply Chain Execution › Inventory Management', 'On-hand by organization, subinventory, locator, lot, serial.'], ['Manage Reservations', 'Inventory Management › Tasks', 'See and create reservations.'], ['Manage Lots and Serials', 'Inventory Management › Tasks', 'Lot expiry and status, serial status and history.']],
            setup: [['Manage Inventory Material Statuses', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Inventory Transactions', 'Statuses that allow or block transaction types (search "material status").']],
            tables: [['INV_ONHAND_QUANTITIES_DETAIL', 'On-hand layers per item, organization, subinventory, locator, lot and receipt date'], ['INV_RESERVATIONS', 'Reservations of supply against demand'], ['INV_LOT_NUMBERS', 'Lots with expiration date and status'], ['INV_SERIAL_NUMBERS', 'Serial numbers and their current status']],
            rest: ['availableQuantityDetails', 'inventoryReservations'], fbdi: ['InventoryReservationImportTemplate'],
            labs: [
                { title: 'On-hand of one item, layer by layer', why: 'Where the item sits, in which lots, and how old each layer is.', params: [{ n: 'P_ITEM', l: 'Item number', d: '', ph: 'e.g. AS54888' }], sql: "SELECT p.organization_code, q.subinventory_code, q.locator_id, q.lot_number,\n       SUM(q.transaction_quantity) AS onhand, MIN(q.date_received) AS oldest_receipt\nFROM   fusion.inv_onhand_quantities_detail q\nJOIN   fusion.inv_org_parameters p ON p.organization_id = q.organization_id\nJOIN   fusion.egp_system_items_b i ON i.inventory_item_id = q.inventory_item_id AND i.organization_id = q.organization_id\nWHERE  i.item_number = {{P_ITEM}}\nGROUP BY p.organization_code, q.subinventory_code, q.locator_id, q.lot_number\nORDER BY p.organization_code, q.subinventory_code", read: 'Compare with Manage Item Quantities. A subinventory with stock that pick release never uses usually has a material status or is not reservable.' },
                { title: 'Reservations of one item', why: 'Who has a claim on the stock.', params: [{ n: 'P_ITEM', l: 'Item number', d: '', ph: 'e.g. AS54888' }], sql: "SELECT r.*\nFROM   fusion.inv_reservations r\nWHERE  r.inventory_item_id IN (SELECT i.inventory_item_id FROM fusion.egp_system_items_b i WHERE i.item_number = {{P_ITEM}})\nAND    ROWNUM <= 100", read: 'Look at the demand source columns (sales order, account) and the reserved quantity: that is the gap between on-hand and available.' },
                { title: 'Stock age by organization', why: 'How much stock is old, from the receipt date of each layer.', sql: "SELECT p.organization_code,\n       CASE WHEN SYSDATE - q.date_received <= 30 THEN '0-30 days' WHEN SYSDATE - q.date_received <= 90 THEN '31-90 days'\n            WHEN SYSDATE - q.date_received <= 180 THEN '91-180 days' ELSE 'over 180 days' END AS age_band,\n       COUNT(DISTINCT q.inventory_item_id) AS items, SUM(q.transaction_quantity) AS quantity\nFROM   fusion.inv_onhand_quantities_detail q\nJOIN   fusion.inv_org_parameters p ON p.organization_id = q.organization_id\nGROUP BY p.organization_code,\n       CASE WHEN SYSDATE - q.date_received <= 30 THEN '0-30 days' WHEN SYSDATE - q.date_received <= 90 THEN '31-90 days'\n            WHEN SYSDATE - q.date_received <= 180 THEN '91-180 days' ELSE 'over 180 days' END\nORDER BY 1, 2" },
                { title: 'Lots expiring in the next 60 days', why: 'Lots with stock whose expiry date is near.', sql: "SELECT p.organization_code, i.item_number, l.lot_number, l.expiration_date, SUM(q.transaction_quantity) AS onhand\nFROM   fusion.inv_lot_numbers l\nJOIN   fusion.inv_onhand_quantities_detail q ON q.inventory_item_id = l.inventory_item_id AND q.organization_id = l.organization_id AND q.lot_number = l.lot_number\nJOIN   fusion.inv_org_parameters p ON p.organization_id = l.organization_id\nJOIN   fusion.egp_system_items_b i ON i.inventory_item_id = l.inventory_item_id AND i.organization_id = l.organization_id\nWHERE  l.expiration_date BETWEEN SYSDATE AND SYSDATE + 60\nGROUP BY p.organization_code, i.item_number, l.lot_number, l.expiration_date\nORDER BY l.expiration_date" }
            ],
            pitfalls: [
                { s: 'On-hand shows stock but the transaction says the quantity is not available.', c: 'The stock is reserved, in a subinventory / locator / lot whose material status blocks this transaction, or the lot has expired.', f: 'Check reservations, then material statuses, then lot expiry (labs above). Release or move the reservation, change the status, or pick another lot.' },
                { s: 'On-hand is negative.', c: 'Negative balances are allowed and an issue (or backflush) was processed before the receipt.', f: 'Process the missing receipt; review why the receipt was late. Expect a cost variance when the receipt arrives (average cost simulator).', sql: "SELECT p.organization_code, q.inventory_item_id, q.subinventory_code, SUM(q.transaction_quantity) AS onhand\nFROM   fusion.inv_onhand_quantities_detail q\nJOIN   fusion.inv_org_parameters p ON p.organization_id = q.organization_id\nGROUP BY p.organization_code, q.inventory_item_id, q.subinventory_code\nHAVING SUM(q.transaction_quantity) < 0" },
                { s: 'An expired lot cannot be shipped.', c: 'Lot expiry makes the lot unavailable.', f: 'If quality approves, extend the expiration date in Manage Lots and Serials; otherwise move the lot to a quarantine subinventory and dispose of it.' },
                { s: 'Fusion on-hand differs from the 3PL\'s stock report.', c: 'Usually timing (transactions not sent or still pending), then UOM or lot mapping, then real loss.', f: 'Reconcile by item and subinventory (Simulators › 3PL stock reconciliation), explain each difference, and adjust only what is explained.' }
            ],
            quiz: [
                { q: 'Why can available-to-transact be lower than on-hand?', o: ['Rounding', 'Reservations, material status, lot expiry and pending transactions', 'Because on-hand includes in-transit stock', 'It cannot be'], a: 1, why: 'Available is on-hand minus what is reserved or blocked for that transaction.' },
                { q: 'Why does INV_ONHAND_QUANTITIES_DETAIL hold several rows for one item in one bin?', o: ['Duplicates to clean up', 'Each receipt adds a layer with its own receipt date (and lot)', 'One row per user', 'One row per day'], a: 1, why: 'On-hand is kept in layers; the receipt date makes stock ageing possible.' },
                { q: 'Which table holds the promise of stock to a sales order line?', o: ['INV_MATERIAL_TXNS', 'INV_RESERVATIONS', 'INV_LOT_NUMBERS', 'INV_ONHAND_QUANTITIES_DETAIL'], a: 1, why: 'Reservations tie supply to a demand.' },
                { q: 'Consigned stock in your warehouse is…', o: ['yours from receipt', 'owned by the supplier until consumed', 'always in an expense subinventory', 'not tracked'], a: 1, why: 'Ownership transfers at consumption; the owning party is a dimension of on-hand.' }
            ],
            cards: [['Available to transact', 'On-hand minus reservations and stock blocked by material status, lot status or expiry.'], ['On-hand layers', 'One row per receipt (and lot, locator …) in INV_ONHAND_QUANTITIES_DETAIL; DATE_RECEIVED gives the age.'], ['Reservation', 'A claim of a demand (sales order, account, transfer) on supply (usually on-hand).'], ['Serial status', 'Where the serial is now: in stores, issued out, in transit …']],
            links: ['pdh-attributes', 'inv-txns']
        },
        {
            id: 'inv-txns', title: 'Receipts, transfers and miscellaneous transactions', short: 'Inventory transactions', level: 2, mins: 35,
            goal: 'Perform and trace every kind of inventory transaction — receipts to stock, subinventory and organization transfers, miscellaneous receipts and issues — and clear the pending transactions that integrations leave behind.',
            story: 'A supplier delivers 1,000 bottles; 12 arrive broken; 200 go to the store at once; the rest go to stores. That is a receipt, a return or a scrap issue, an interorganization transfer and a putaway — four transaction types, each one a row Costing will value tonight.',
            body: `## Anatomy of a transaction
Every inventory transaction is a row in {{t:INV_MATERIAL_TXNS}} with a **transaction type**, which combines a **source type** (purchase order, sales order, transfer order, inventory, account, account alias, cycle count, physical inventory, work order …) and an **action** (receive, issue, subinventory transfer, organization transfer, in-transit shipment, in-transit receipt …). The quantity is signed: positive into the subinventory, negative out of it. A transfer writes two rows linked by the transfer transaction id.

## Receipts
- **Purchase order receipts** come from Receiving: when a receipt line is *delivered* to an inventory destination, Receiving creates the inventory transaction (Procurement line, receiving station).
- **Miscellaneous receipts** add stock without a document: opening balances, found stock, returns from a project. They need an account or an {{g:Account alias|account alias}} and should carry a reason.

## Transfers
- **Subinventory transfer** — inside one organization (stores → finished goods, a bin to another).
- **Direct organization transfer** — stock moves to another organization at once.
- **In-transit transfer** — ship from the source, receive at the destination later; the stock sits in transit in between (owner by FOB point).
- **Transfer orders** — the controlled way to move stock between organizations, orchestrated by Supply Chain Orchestration and executed by Shipping and Receiving (SCO line).

## Miscellaneous transactions
Miscellaneous issue and receipt move stock against an account: scrap, samples, breakage, corrections. Use **account aliases** so users pick "SCRAP – BREAKAGE" instead of typing an account, and **transaction reasons** so the adjustments can be analysed.

> [!WARN] A miscellaneous transaction changes both the stock and the books (it is costed and accounted). It is the right tool for real gains and losses — never for "fixing" a difference you have not explained.

## Staged and pending transactions
Transactions created by integrations, FBDI or mobile devices first land in the interface {{t:INV_TRANSACTIONS_INTERFACE}} (with lots in {{t:INV_TRANSACTION_LOTS_INTERFACE}} and serials in {{t:INV_SERIAL_NUMBERS_INTERFACE}}). Fusion processes them; rows that fail stay there with an error code and explanation and show in **Manage Pending Transactions**, where you correct and resubmit them. The REST resource {{rest:inventoryStagedTransactions}} writes to the same interface.

## Dates and periods
A back-dated transaction must fall in a period that is still open for costing (Cost Management closes periods per cost organization and cost book). Agree a cut-off time for month-end with every integration.

\`\`\`sql
SELECT mt.transaction_id, mt.transaction_date, mt.transaction_type_id, mt.subinventory_code,
       mt.transaction_quantity, mt.transaction_uom, mt.transfer_subinventory, mt.transaction_reference
FROM   fusion.inv_material_txns mt
WHERE  mt.transaction_date >= SYSDATE - 1
AND    ROWNUM <= 100
\`\`\``,
            setup: [['Manage Transaction Types', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Inventory Transactions', 'Source types, actions and your own transaction types.'], ['Manage Account Aliases', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Inventory Transactions', 'Named accounts for miscellaneous transactions.'], ['Manage Inventory Transaction Reasons', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Inventory Transactions', 'Reasons for adjustments (search "transaction reasons").']],
            work: [['Create Miscellaneous Transaction', 'Inventory Management › Tasks', 'Miscellaneous receipt or issue with an account or alias.'], ['Create Subinventory Transfer', 'Inventory Management › Tasks', 'Move within an organization.'], ['Create Interorganization Transfer', 'Inventory Management › Tasks', 'Direct or in-transit transfer to another organization.'], ['Manage Pending Transactions', 'Inventory Management › Tasks', 'Interface rows in error: read, correct, resubmit.']],
            tables: [['INV_MATERIAL_TXNS', 'Every processed inventory transaction (signed quantity, type, source, subinventory, reference)'], ['INV_TRANSACTION_TYPES_B', 'Transaction types (source type + action)'], ['INV_TRANSACTION_TYPES_TL', 'Transaction type names per language'], ['INV_TRANSACTIONS_INTERFACE', 'Staged transactions from integrations, FBDI and mobile — with error code and explanation'], ['INV_TRANSACTION_LOTS_INTERFACE', 'Lot details of staged transactions'], ['INV_SERIAL_NUMBERS_INTERFACE', 'Serial details of staged transactions']],
            fbdi: ['InventoryTransactionImportTemplate'], rest: ['inventoryStagedTransactions'],
            labs: [
                { title: 'Last week\'s transactions by type', why: 'What kinds of transactions each organization processes.', sql: "SELECT p.organization_code, tt.transaction_type_name, COUNT(*) AS txns, SUM(mt.transaction_quantity) AS net_qty\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters p ON p.organization_id = mt.organization_id\nLEFT JOIN fusion.inv_transaction_types_tl tt ON tt.transaction_type_id = mt.transaction_type_id AND tt.language = USERENV('LANG')\nWHERE  mt.transaction_date >= SYSDATE - 7\nGROUP BY p.organization_code, tt.transaction_type_name\nORDER BY txns DESC" },
                { title: 'History of one item', why: 'Every transaction of the item in the last 30 days, newest first.', params: [{ n: 'P_ITEM', l: 'Item number', d: '', ph: 'e.g. AS54888' }], sql: "SELECT mt.transaction_id, mt.transaction_date, p.organization_code, tt.transaction_type_name,\n       mt.subinventory_code, mt.transfer_subinventory, mt.transaction_quantity, mt.transaction_uom,\n       mt.transaction_reference, mt.created_by\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters p ON p.organization_id = mt.organization_id\nJOIN   fusion.egp_system_items_b i ON i.inventory_item_id = mt.inventory_item_id AND i.organization_id = mt.organization_id\nLEFT JOIN fusion.inv_transaction_types_tl tt ON tt.transaction_type_id = mt.transaction_type_id AND tt.language = USERENV('LANG')\nWHERE  i.item_number = {{P_ITEM}}\nAND    mt.transaction_date >= SYSDATE - 30\nORDER BY mt.transaction_date DESC", read: 'A transfer appears twice: out of one subinventory (negative) and into the other (positive).' },
                { title: 'Pending transactions and their errors', why: 'What is stuck in the inventory interface, grouped by error.', sql: "SELECT p.organization_code, ti.process_flag, ti.error_code, SUBSTR(ti.error_explanation, 1, 200) AS error_explanation,\n       COUNT(*) AS row_count, MIN(ti.creation_date) AS oldest\nFROM   fusion.inv_transactions_interface ti\nLEFT JOIN fusion.inv_org_parameters p ON p.organization_id = ti.organization_id\nGROUP BY p.organization_code, ti.process_flag, ti.error_code, SUBSTR(ti.error_explanation, 1, 200)\nORDER BY row_count DESC", read: 'Each group is one cause. Fix the cause once (a missing conversion, a lot, a locator), then resubmit the group in Manage Pending Transactions.' },
                { title: 'The transaction types catalogue', why: 'Every transaction type with its source type and action ids.', sql: "SELECT b.transaction_type_id, tl.transaction_type_name, b.transaction_source_type_id, b.transaction_action_id\nFROM   fusion.inv_transaction_types_b b\nLEFT JOIN fusion.inv_transaction_types_tl tl ON tl.transaction_type_id = b.transaction_type_id AND tl.language = USERENV('LANG')\nORDER BY b.transaction_type_id" }
            ],
            pitfalls: [
                { s: 'Transactions sit in Manage Pending Transactions with an error.', c: 'Data problems in the staged row: a missing lot or serial, a locator, a UOM without conversion, a closed period, not enough available quantity.', f: 'Group them by error (lab), fix the cause, correct the rows and resubmit. Fix the source system or mapping so the next ones pass.', sql: "SELECT ti.transaction_interface_id, ti.creation_date, ti.error_code, SUBSTR(ti.error_explanation, 1, 300) AS error_explanation\nFROM   fusion.inv_transactions_interface ti\nWHERE  ti.error_code IS NOT NULL OR ti.error_explanation IS NOT NULL\nORDER BY ti.creation_date DESC" },
                { s: 'A miscellaneous issue fails asking for an account.', c: 'Miscellaneous transactions need a charge account or an account alias.', f: 'Choose an account alias (set them up for the common reasons) or enter the account.' },
                { s: '"The transaction date is in a closed period."', c: 'A back-dated transaction falls in a period already closed for costing.', f: 'Use a date in the open period, or ask Cost Management whether the period can be reopened. Agree month-end cut-offs with integrations.' },
                { s: 'The same adjustment from an integration was posted twice.', c: 'The message was resent after a timeout and nothing checks for duplicates.', f: 'Reverse the duplicate with the opposite transaction and a reason. Prevent it: every message carries a unique external reference, stored in the transaction reference, checked before posting.' }
            ],
            quiz: [
                { q: 'A subinventory transfer of 50 units writes in INV_MATERIAL_TXNS…', o: ['one row of 50', 'two rows: −50 from the source subinventory and +50 into the destination', 'no row — it only updates on-hand', 'one row per locator'], a: 1, why: 'Transfers are recorded on both sides, linked by the transfer transaction id.' },
                { q: 'Where do transactions created by an integration land first?', o: ['INV_MATERIAL_TXNS', 'INV_TRANSACTIONS_INTERFACE', 'INV_RESERVATIONS', 'RCV_TRANSACTIONS'], a: 1, why: 'Staged transactions are processed from the interface; failures stay there with their error.' },
                { q: 'A transaction type is the combination of…', o: ['a source type and an action', 'an organization and a subinventory', 'a lot and a serial', 'a reason and an account'], a: 0, why: 'Source type (where it comes from) plus action (what it does).' },
                { q: 'What is an account alias for?', o: ['Renaming a subinventory', 'Giving users a named account for miscellaneous transactions', 'Hiding GL accounts', 'Linking two organizations'], a: 1, why: 'An account alias is a friendly name for a charge account, used in miscellaneous transactions.' },
                { q: 'Where do you correct and resubmit failed staged transactions?', o: ['Manage Item Quantities', 'Manage Pending Transactions', 'Manage Transaction Types', 'Scheduled Processes'], a: 1, why: 'Manage Pending Transactions shows interface rows with their errors and lets you resubmit them.' }
            ],
            cards: [['INV_MATERIAL_TXNS', 'Every processed inventory transaction; signed quantity; transfers on both sides.'], ['Transaction type', 'Source type + action, e.g. Miscellaneous issue = Inventory source + Issue from stores.'], ['Manage Pending Transactions', 'Where failed staged transactions are corrected and resubmitted.'], ['Account alias', 'A named charge account for miscellaneous receipts and issues.'], ['Idempotent integration', 'Every message has a unique external reference that is checked before posting — resends do no harm.']],
            links: ['po-receiving', 'cst-flow', 'sco-transfers']
        },
        {
            id: 'inv-counting', title: 'Cycle counts and physical inventory', short: 'Cycle counts & physical', level: 2, mins: 30,
            goal: 'Design cycle counts — ABC classes, frequency, tolerances, recounts and approvals — run a physical inventory, and measure inventory accuracy.',
            story: 'The auditor wants proof the stock figure is right without closing the warehouse for two days. The answer is cycle counting: expensive and fast-moving items counted monthly, slow cheap ones once a year, with tolerances that send only the real differences to an approver.',
            body: `## Cycle counting
A **cycle count** counts a part of the warehouse continuously instead of everything at once.
1. **ABC classes** group items by value (or quantity, or hits): typically A = the items making 80 % of the value, B the next 15 %, C the rest. The lab below previews your classes from live data.
2. **Count frequency** per class, for example A 12 times a year, B 4, C 1.
3. **Tolerances** — quantity (percent) and value (amount), separately for gains and losses.
4. **Approval** — always, never, or only when the count is outside tolerance.
5. **Recounts** — an out-of-tolerance count can trigger an automatic recount before anyone approves.
6. **Hit / miss tolerance** — a separate, tighter band used only to measure accuracy.

The cycle count generates **count sequences** — the item, subinventory, locator and lot to count — on its schedule (or you create them manually). Counters enter counts on the device, the page or by import ({{fbdi:CycleCountImportTemplate}} → {{job:Import Count Sequences}}). Within tolerance, the adjustment posts as a cycle count transaction; outside, it waits for a recount or an approver.

> [!TIP] Try the rules in Simulators › Cycle count tolerances before you set them: both the quantity and the value tolerance must hold for an automatic adjustment.

## Physical inventory
A **physical inventory** counts everything in the chosen subinventories once:
1. Define the physical inventory and take a **snapshot** — Fusion freezes the on-hand it will compare against.
2. Generate **tags** — one per item, subinventory, locator and lot, plus blank tags for things found that the system does not know.
3. Count and enter the tags.
4. Review the differences; approve or reject adjustments (with tolerances like cycle counts).
5. Post the adjustments.

> [!WARN] Anything that moves between the snapshot and the count corrupts the result. Stop transactions in the counted areas, or count area by area with a clear cut-off.

## Accuracy
Inventory accuracy = counts within the hit / miss tolerance ÷ all counts. Track it per ABC class and per counter; it is the number auditors and operations both trust.`,
            setup: [['Manage ABC Classes', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Inventory Transactions', 'Classes and ABC assignment groups (search "ABC").'], ['Manage Cycle Counts', 'Inventory Management › Tasks', 'Items, classes, frequency, tolerances, recounts, approvals.'], ['Manage Physical Inventories', 'Inventory Management › Tasks', 'Define, snapshot, tags, counts, approvals, posting.']],
            work: [['Count sequences', 'Inventory Management › Manage Cycle Counts', 'Generate, count, recount and approve sequences.'], ['Physical inventory tags', 'Inventory Management › Manage Physical Inventories', 'Generate and record tags; approve adjustments.']],
            tables: [['INV_CC_ENTRIES_INTERFACE', 'Imported count entries (cycle count import)'], ['INV_MATERIAL_TXNS', 'Posted cycle count and physical inventory adjustments'], ['INV_ONHAND_QUANTITIES_DETAIL', 'What the counts are compared with']],
            jobs: [['Import Count Sequences', 'Imports count entries from the cycle count FBDI']],
            fbdi: ['CycleCountImportTemplate'],
            labs: [
                { title: 'Where are the count tables?', why: 'Find the cycle count and physical inventory tables on your pod.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    (object_name LIKE 'INV%CYCLE%' OR object_name LIKE 'INV_CC%' OR object_name LIKE 'INV%PHYS%' OR object_name LIKE 'INV%ABC%')\nORDER BY object_name" },
                { title: 'Count adjustments of the last 90 days', why: 'How much counting changed the stock, by organization and count type.', sql: "SELECT p.organization_code, tt.transaction_type_name, COUNT(*) AS adjustments,\n       SUM(mt.transaction_quantity) AS net_qty, SUM(ABS(mt.transaction_quantity)) AS gross_qty\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters p ON p.organization_id = mt.organization_id\nJOIN   fusion.inv_transaction_types_tl tt ON tt.transaction_type_id = mt.transaction_type_id AND tt.language = USERENV('LANG')\nWHERE  (UPPER(tt.transaction_type_name) LIKE '%CYCLE%' OR UPPER(tt.transaction_type_name) LIKE '%PHYSICAL%')\nAND    mt.transaction_date >= SYSDATE - 90\nGROUP BY p.organization_code, tt.transaction_type_name\nORDER BY gross_qty DESC", read: 'Gross much larger than net means gains and losses cancel out — often items in the wrong bin rather than lost stock.' },
                { title: 'ABC preview from live on-hand', why: 'A, B and C classes by value (on-hand × list price) per organization — a quick view before you define ABC groups.', sql: "WITH v AS (\n  SELECT q.organization_id, q.inventory_item_id,\n         SUM(q.transaction_quantity) * MAX(NVL(i.list_price_per_unit, 0)) AS stock_value\n  FROM   fusion.inv_onhand_quantities_detail q\n  JOIN   fusion.egp_system_items_b i ON i.inventory_item_id = q.inventory_item_id AND i.organization_id = q.organization_id\n  GROUP BY q.organization_id, q.inventory_item_id),\nr AS (\n  SELECT v.*, SUM(stock_value) OVER (PARTITION BY organization_id ORDER BY stock_value DESC ROWS UNBOUNDED PRECEDING)\n            / NULLIF(SUM(stock_value) OVER (PARTITION BY organization_id), 0) AS cum_share\n  FROM v)\nSELECT p.organization_code,\n       CASE WHEN r.cum_share <= 0.80 THEN 'A' WHEN r.cum_share <= 0.95 THEN 'B' ELSE 'C' END AS abc_class,\n       COUNT(*) AS items, ROUND(SUM(r.stock_value)) AS stock_value\nFROM   r JOIN fusion.inv_org_parameters p ON p.organization_id = r.organization_id\nGROUP BY p.organization_code, CASE WHEN r.cum_share <= 0.80 THEN 'A' WHEN r.cum_share <= 0.95 THEN 'B' ELSE 'C' END\nORDER BY 1, 2", read: 'Typically few A items carry most of the value. The list price is a stand-in here; ABC compiles in Fusion use cost.' }
            ],
            pitfalls: [
                { s: 'Count adjustments wait for approval for days.', c: 'Approval is required for every count, or the approver is not assigned / not working the queue.', f: 'Use "approve if out of tolerance" with sensible tolerances; name the approver and review the queue daily.' },
                { s: 'The count is right but the adjustment is wrong.', c: 'Stock moved between the count and the comparison (no cut-off), or a pending transaction was not processed yet.', f: 'Recount, process pending transactions first, and stop or log movements in the counted area during counts.' },
                { s: 'A new item never comes up for counting.', c: 'It is not in the cycle count\'s items (not in the ABC group or category the count includes).', f: 'Add new items to the ABC assignments or the count\'s item scope, then generate sequences again.' }
            ],
            quiz: [
                { q: 'When does a cycle count adjustment post automatically (approval "if out of tolerance")?', o: ['When the quantity tolerance holds', 'When the value tolerance holds', 'When both the quantity and the value tolerances hold', 'Always'], a: 2, why: 'Both tolerances must hold; otherwise it waits for a recount or an approver.' },
                { q: 'What does a physical inventory snapshot do?', o: ['Photographs the warehouse', 'Freezes the on-hand the counts are compared with', 'Locks all transactions', 'Generates ABC classes'], a: 1, why: 'The snapshot is the system quantity at that moment; movements after it distort the result.' },
                { q: 'Typical ABC classes by value are…', o: ['A = 50 %, B = 30 %, C = 20 % of the items', 'A = the items making about 80 % of the value, B the next 15 %, C the rest', 'A = new items', 'A = items with lots'], a: 1, why: 'ABC by value: a few A items hold most of the value and are counted most often.' },
                { q: 'Inventory accuracy is best measured with…', o: ['the adjustment value only', 'counts within the hit / miss tolerance ÷ all counts', 'the number of counters', 'the on-hand value'], a: 1, why: 'Hit / miss counts give an accuracy percentage independent of approval tolerances.' }
            ],
            cards: [['Count sequence', 'One thing to count: item + subinventory + locator (+ lot), generated by the cycle count.'], ['Tolerances', 'Quantity % and value amount, for gains and losses; both must hold to post without approval.'], ['Hit / miss tolerance', 'A tighter band used only to measure accuracy.'], ['Physical inventory steps', 'Snapshot → tags → counts → approve → post.']],
            links: ['inv-onhand', 'cst-valuation']
        },
        {
            id: 'inv-integration', title: 'Integration with Hub2U, IIP, 3PL / WMS and downstream applications', short: 'Integration & exceptions', level: 3, mins: 40,
            goal: 'Design and support inventory integrations with external hubs, 3PL warehouses and downstream systems: the right channel per flow, idempotent messages, owned error queues and daily reconciliation.',
            story: 'At 06:00 the 3PL confirms yesterday\'s 4,000 picks, the hub sends 300 adjustments and a downstream e-commerce site asks for availability every five minutes. One timeout, one resend, one wrong unit of measure — and by Friday nobody trusts the stock. Integration is mostly about what happens when things go wrong.',
            body: `## Your landscape
Hub2U, IIP, the 3PL / WMS and the downstream applications are this implementation's own systems. This lesson teaches the patterns that apply to all of them; **Your landscape** (left menu) records how each one really connects — direction, objects, channel, frequency, owner and where its errors land — so every trainee learns the same answers.

## Flows and channels
| Flow | Direction | Usual channel into or out of Fusion |
|---|---|---|
| Items, UOMs, organizations | Out to hubs / WMS | REST GET {{rest:itemsV2}} by last update date, BI Publisher or BICC extracts |
| Expected receipts (PO schedules, ASNs, transfer orders) | Out to the 3PL | Extract of open receiving lines; business events where available |
| Receipt confirmations | In from the 3PL | {{rest:receivingReceiptRequests}} or {{fbdi:ReceivingReceiptImportTemplate}} |
| Pick / ship instructions | Out to the 3PL | Released shipment lines (pick waves) |
| Ship confirmations | In from the 3PL | Shipping transactions REST (ship confirm) |
| Adjustments, transfers, status changes | In | {{rest:inventoryStagedTransactions}} or {{fbdi:InventoryTransactionImportTemplate}} |
| Reservations | In / out | {{rest:inventoryReservations}} |
| On-hand and availability | Out to downstream | {{rest:availableQuantityDetails}}, extracts of INV_ONHAND_QUANTITIES_DETAIL |
| Stock snapshot from the 3PL | In — for reconciliation only | A file compared with Fusion, never posted as transactions |

Middleware (Oracle Integration Cloud or the client's own platform) sits between them: it maps codes, enriches messages, retries, and keeps a dead-letter queue.

## Seven rules that prevent most incidents
1. **Unique reference on every message.** Fusion stores it (transaction reference, source header and line); the sender checks before resending. A timeout then never means a duplicate.
2. **Send movements, not balances.** Never compute "Fusion should have X" and post the difference blindly; the snapshot is for reconciliation.
3. **One mapping table** for UOMs, subinventories, lots and organization codes, validated before sending.
4. **Bulk through the interface, single documents through REST.** FBDI and staged transactions for volume; REST for near-real-time.
5. **Own the error queues.** Manage Pending Transactions, the receiving interface and the middleware dead-letter queue each have a named owner and a daily review.
6. **Reconcile daily.** Fusion on-hand against the external snapshot, by item and subinventory (Simulators › 3PL stock reconciliation).
7. **Agree the cut-off.** Transaction dates in the organization's time zone; a month-end cut-off every system respects.

## The exception loop
**Detect** (an interface error, a dead letter, a reconciliation difference) → **triage** (data, setup or timing?) → **fix** (correct at the source, or correct the interface row) → **resubmit** → **verify** (on-hand and reconciliation agree) → **prevent** (a mapping, a rule, a check in the sender). Most "integration bugs" are data or timing; most data errors repeat until the sender is fixed.`,
            work: [['Manage Pending Transactions', 'Inventory Management › Tasks', 'Inventory interface errors.'], ['Review Receipts Interface', 'Receipts › Tasks', 'Receiving interface errors (search "receipts interface").'], ['Scheduled Processes', 'Tools › Scheduled Processes', 'Import jobs and their logs.']],
            tables: [['INV_TRANSACTIONS_INTERFACE', 'Inbound inventory movements waiting or in error (SOURCE_CODE says who sent them)'], ['RCV_HEADERS_INTERFACE', 'Inbound receipt headers'], ['RCV_TRANSACTIONS_INTERFACE', 'Inbound receipt lines with processing and transaction status'], ['INV_MATERIAL_TXNS', 'What was posted — the source for outbound extracts and duplicate checks'], ['INV_ONHAND_QUANTITIES_DETAIL', 'Fusion on-hand for availability feeds and reconciliation']],
            fbdi: ['InventoryTransactionImportTemplate', 'ReceivingReceiptImportTemplate', 'InventoryReservationImportTemplate'], rest: ['inventoryStagedTransactions', 'receivingReceiptRequests', 'availableQuantityDetails', 'inventoryReservations', 'itemsV2'],
            labs: [
                { title: 'Integration health: the inventory interface by sender', why: 'Rows per source code and processing state in the last 7 days.', sql: "SELECT ti.source_code, ti.process_flag, COUNT(*) AS row_count, MIN(ti.creation_date) AS oldest, MAX(ti.creation_date) AS newest\nFROM   fusion.inv_transactions_interface ti\nWHERE  ti.creation_date >= SYSDATE - 7\nGROUP BY ti.source_code, ti.process_flag\nORDER BY oldest", read: 'Each source code is a sender (the hub, the 3PL, a mobile app). Rows still here are waiting or failed — the oldest one tells you how long nobody looked.' },
                { title: 'Who posts transactions?', why: 'Transactions per creating user and organization in the last 7 days — integration users stand out.', sql: "SELECT mt.created_by, p.organization_code, COUNT(*) AS txns, MIN(mt.creation_date) AS first_at, MAX(mt.creation_date) AS last_at\nFROM   fusion.inv_material_txns mt\nJOIN   fusion.inv_org_parameters p ON p.organization_id = mt.organization_id\nWHERE  mt.creation_date >= SYSDATE - 7\nGROUP BY mt.created_by, p.organization_code\nORDER BY txns DESC" },
                { title: 'Possible duplicate postings', why: 'Same item, organization, type, quantity and reference posted more than once in 7 days.', sql: "SELECT mt.inventory_item_id, mt.organization_id, mt.transaction_type_id, mt.transaction_quantity, mt.transaction_reference,\n       COUNT(*) AS copies, MIN(mt.transaction_date) AS first_at, MAX(mt.transaction_date) AS last_at\nFROM   fusion.inv_material_txns mt\nWHERE  mt.transaction_date >= SYSDATE - 7\nAND    mt.transaction_reference IS NOT NULL\nGROUP BY mt.inventory_item_id, mt.organization_id, mt.transaction_type_id, mt.transaction_quantity, mt.transaction_reference\nHAVING COUNT(*) > 1\nORDER BY copies DESC", read: 'An empty answer is good news — if references are filled in. If transaction_reference is always empty, rule 1 is not implemented.' },
                { title: 'Receiving interface backlog', why: 'Inbound receipts by processing and transaction status.', sql: "SELECT processing_status_code, transaction_status_code, COUNT(*) AS row_count, MIN(creation_date) AS oldest\nFROM   fusion.rcv_transactions_interface\nGROUP BY processing_status_code, transaction_status_code\nORDER BY oldest" }
            ],
            pitfalls: [
                { s: 'The middleware says "sent", but nothing arrived in Fusion.', c: 'The REST call was refused (HTTP 4xx with a validation message) and the message went to the dead-letter queue, or the job that processes the interface has not run.', f: 'Read the REST response or the dead-letter entry; fix the data; resend with the same reference. Check the interface (lab) to see whether the row arrived and failed.' },
                { s: 'Rows pile up in the inventory interface.', c: 'One recurring data error (a UOM, a lot, a locator, a closed period) that nobody owns.', f: 'Group by error (lab in Inventory transactions), fix the cause at the source, resubmit. Give the queue an owner and a daily slot.' },
                { s: 'Stock was adjusted twice by the hub.', c: 'A resend after a timeout without a duplicate check.', f: 'Reverse one with a reason. Store the hub\'s message id in the transaction reference and check it before posting.' },
                { s: 'Fusion and the 3PL disagree every morning.', c: 'Timing (sent but not processed, or not sent yet), mapping (UOM, lot, subinventory) or genuine loss.', f: 'Reconcile by item and subinventory, explain differences in that order, adjust only explained differences with a reason, and fix the mapping or timing behind repeat items.' },
                { s: 'A lot or UOM from the 3PL is rejected.', c: 'The 3PL uses its own codes or a pack size Fusion does not know.', f: 'Map 3PL codes to Fusion codes in one table; add UOM conversions for pack sizes; validate in middleware before sending.' }
            ],
            quiz: [
                { q: 'The 3PL sends a nightly stock snapshot. What should Fusion do with it?', o: ['Post the differences as adjustments automatically', 'Use it to reconcile; adjust only explained differences', 'Replace Fusion on-hand with it', 'Ignore it'], a: 1, why: 'Send movements, reconcile balances: blind differences hide timing and mapping errors.' },
                { q: 'What prevents duplicates when a message is resent after a timeout?', o: ['A faster network', 'A unique message reference stored in Fusion and checked before posting', 'Sending only at night', 'FBDI instead of REST'], a: 1, why: 'Idempotency: the same reference is never posted twice.' },
                { q: 'For 50,000 adjustments from a data migration you would use…', o: ['50,000 REST calls one by one', 'the inventory transaction FBDI or staged transactions in bulk', 'manual miscellaneous transactions', 'a direct insert into INV_MATERIAL_TXNS'], a: 1, why: 'Bulk goes through the interface; never write to base tables.' },
                { q: 'In what order do you explain a reconciliation difference?', o: ['Loss first', 'Timing, then mapping (UOM, lot, subinventory), then real loss', 'Mapping only', 'Adjust first, explain later'], a: 1, why: 'Most differences are timing or mapping; adjusting before explaining hides the real cause.' }
            ],
            cards: [['Rule 1 of integration', 'Every message carries a unique reference that Fusion stores and the sender checks — resends cannot duplicate.'], ['Movements, not balances', 'Integrations send transactions; snapshots are only for reconciliation.'], ['The exception loop', 'Detect → triage → fix → resubmit → verify → prevent.'], ['Error queues to own', 'Manage Pending Transactions, the receiving interface and the middleware dead-letter queue.']],
            links: ['sco-exceptions', 'inv-txns']
        }
    ],
    scenario: {
        title: 'Month-end at a 3PL-run warehouse',
        intro: 'Your finished goods are stored by a 3PL that integrates through the client\'s hub. It is the last working day of the month.',
        win: 'Clean month-end: every difference explained before anything was adjusted.',
        lose: 'Some moves would have hidden the real cause of a difference. Try again.',
        steps: [
            { text: 'At 08:00, 230 inventory interface rows from the hub are in error — all "UOM conversion not found" for one item.', choices: [{ t: 'Add the missing item-specific conversion, then resubmit the rows', ok: true, fb: 'One cause, fixed once; the rows go through on resubmit.' }, { t: 'Delete the rows and ask the hub to resend in the primary UOM', ok: false, fb: 'It works today but the same message fails tomorrow; the real gap is the conversion.' }] },
            { text: 'The 3PL snapshot shows 48 cases of item AS54889, Fusion shows 50.', choices: [{ t: 'Check timing first: is a pick or adjustment sent today but not yet processed?', ok: true, fb: 'Most differences are timing; check pending transactions and the hub\'s outbox first.' }, { t: 'Post a miscellaneous issue of 2 cases now', ok: false, fb: 'If a ship confirm is pending, you have now removed the stock twice.' }] },
            { text: 'You find the hub posted the same 120-unit adjustment twice yesterday after a timeout.', choices: [{ t: 'Reverse one with a reason, and have the hub store its message id in the transaction reference and check it', ok: true, fb: 'You fix the books and close the hole.' }, { t: 'Reverse it and ask the hub team to be careful', ok: false, fb: 'Without an idempotency check it will happen again.' }] },
            { text: 'At 22:00 the 3PL wants to send the last confirmations dated today; costing will close the period tomorrow morning.', choices: [{ t: 'Accept until the agreed cut-off, then date later messages next month', ok: true, fb: 'A shared cut-off keeps the inventory and the books in the same period.' }, { t: 'Let them back-date messages next week', ok: false, fb: 'They will fail on the closed period or reopen it.' }] }
        ]
    }
});
