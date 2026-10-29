/* Fusion Academy · Course 5 — Supply Chain Orchestration (field reference in content/pdh.js). */
ACADEMY.course({
    id: 'sco', order: 5, code: 'SCO', tone: 'sco', short: 'Supply Orchestration',
    title: 'Supply Chain Orchestration',
    blurb: 'Supply requests and the orchestration that turns them into purchase orders, transfer orders and work orders — transfers, back-to-back, drop ship — and the exceptions across Inventory, Procurement, Order Management and Planning.',
    intro: 'Supply Chain Orchestration sits between the modules that need supply (Order Management, Planning, Inventory replenishment, requisitions) and the modules that create it (Procurement, Inventory transfers, Manufacturing). It is mostly invisible when it works — and the first place to look when an order is "awaiting supply" for no clear reason.',
    audience: ['Supply planners and inventory controllers', 'Order management and procurement key users who chase supply', 'Implementation consultants and support analysts'],
    outcomes: ['Explain supply requests, supply orders, supply lines and supply types (buy, make, transfer)', 'Set up and run transfer orders — requisition-based and inventory-based — through shipping and receiving', 'Follow back-to-back and drop-ship supply from the sales order to the supplier and back', 'Find and resolve supply exceptions across Inventory, Procurement, Order Management and Planning'],
    prereq: 'Inventory — organizations and transactions; Procurement — requisitions and orders.',
    lessons: [
        {
            id: 'sco-foundations', title: 'Supply requests and orchestration', short: 'Supply requests', level: 2, mins: 30,
            goal: 'Explain how Supply Chain Orchestration receives supply requests, decides buy, make or transfer, creates the execution document and tracks it to completion.',
            story: 'A planner releases 40 planned orders in the morning: 25 are buys, 10 transfers between warehouses and 5 work orders. She never opens Procurement or Inventory — yet by noon there are requisitions, transfer orders and work orders. That is Supply Chain Orchestration doing its job.',
            body: `## The idea
Many modules need supply; a few create it. Supply Chain Orchestration (SCO) is the broker between them:

| Asks for supply | Supply type | Creates |
|---|---|---|
| Order Management (back-to-back, drop ship, configure-to-order) | Buy, make or transfer | Requisition → purchase order, work order, transfer order |
| Supply Planning (released planned orders) | Buy, make or transfer | as above |
| Inventory replenishment (min-max, replenishment requests) | Buy or transfer | Requisition / purchase order or transfer order |
| Self Service Procurement (internal material transfer) | Transfer | Transfer order |
| External systems (REST {{rest:supplyRequests}}) | Any | as above |

## The objects
1. A **supply request** arrives from the source, with its reference (the sales order line, the planned order, the requisition line).
2. SCO creates a **supply order** ({{t:DOS_SUPPLY_HEADERS}}) with **supply lines** ({{t:DOS_SUPPLY_LINES}}) — one per item and supply type.
3. Each line runs a predefined **supply execution process** for its type: buy creates a requisition (and the purchase order follows), transfer creates a transfer order, make creates a work order.
4. SCO **tracks** the execution document — approved, shipped, received, completed — and reports progress and completion back to the source (for example to the sales order line, which then moves from awaiting supply to ready to ship).

> [!KEY] SCO does not plan and does not execute: planning decides what supply is needed, Procurement / Inventory / Manufacturing do the work, SCO creates the documents and keeps the link between demand and supply.

## What decides buy, make or transfer
The source of the request often says it (a planned order has a type; an internal requisition names the source organization). Otherwise sourcing rules and assignment sets, and the item's attributes (make or buy, back-to-back enabled, drop ship) decide.

## Where you work
The **Supply Orchestration** work area: search supply lines by source, item, organization, status; open a line to see its execution document, its tracking and any **exception**. Most of the time you only go there when a line is in exception.`,
            setup: [['Manage Sourcing Rules / Manage Assignment Sets', 'Setup and Maintenance › Supply Chain Planning', 'Where supply comes from: buy from a supplier, transfer from an organization, make.'], ['Manage Interorganization Parameters', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'Needed for every transfer supply.'], ['Configure Requisitioning Business Function', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Buy supply creates requisitions in a requisitioning BU.']],
            work: [['Manage Supply Lines', 'Navigator › Supply Chain Execution › Supply Orchestration', 'Search supply lines, open their tracking and exceptions.']],
            tables: [['DOS_SUPPLY_HEADERS', 'Supply orders created from supply requests'], ['DOS_SUPPLY_LINES', 'Supply lines: item, supply type, quantity, status, link to the execution document'], ['POR_REQUISITION_LINES_ALL', 'Requisitions created by buy supply'], ['INV_TRANSFER_ORDER_LINES', 'Transfer orders created by transfer supply']],
            rest: ['supplyRequests'],
            labs: [
                { title: 'Supply Chain Orchestration tables on this pod', why: 'Find every supply orchestration table and view.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    object_name LIKE 'DOS%'\nORDER BY object_name", read: 'DOS is the prefix of supply orchestration. Describe the headers, lines and any tracking or exception tables.' },
                { title: 'Supply orders created per day', why: 'How busy orchestration is — supply orders of the last 30 days.', sql: "SELECT TRUNC(h.creation_date) AS created_on, COUNT(*) AS supply_orders\nFROM   fusion.dos_supply_headers h\nWHERE  h.creation_date >= SYSDATE - 30\nGROUP BY TRUNC(h.creation_date)\nORDER BY created_on DESC" },
                { title: 'A look at recent supply lines', why: 'The latest supply lines with every column — find the type, status and document columns.', kind: 'discover', sql: "SELECT *\nFROM   (SELECT l.* FROM fusion.dos_supply_lines l ORDER BY l.creation_date DESC)\nWHERE  ROWNUM <= 50" }
            ],
            pitfalls: [
                { s: 'A sales order line stays "awaiting supply".', c: 'Its supply line is in exception, or the execution document (purchase order, transfer order) is not progressing.', f: 'Open the supply line in Manage Supply Lines, read the exception or the tracking, and fix it in the module that owns the document.' },
                { s: 'Supply was created as a buy when it should have been a transfer.', c: 'Sourcing rules or the assignment set point to a supplier, or the item is set as buy.', f: 'Correct the sourcing rules / assignment set or the item; cancel and re-create the supply if needed.' },
                { s: 'Released planned orders produce nothing.', c: 'The release failed at the planning side or the supply request was rejected (missing setup, item not in organization).', f: 'Check the release results in planning, then the supply lines for exceptions; fix the setup and release again.' }
            ],
            quiz: [
                { q: 'What does Supply Chain Orchestration do?', o: ['Plans supply', 'Creates and tracks the supply documents that requests need', 'Ships goods', 'Values inventory'], a: 1, why: 'It brokers supply requests into execution documents and tracks them.' },
                { q: 'Which three supply types does SCO handle?', o: ['Buy, make, transfer', 'Ship, receive, invoice', 'Plan, source, deliver', 'Order, reserve, pick'], a: 0, why: 'Buy (requisition / PO), make (work order), transfer (transfer order).' },
                { q: 'Supply lines are stored in…', o: ['DOO_FULFILL_LINES_ALL', 'DOS_SUPPLY_LINES', 'PO_LINES_ALL', 'INV_MATERIAL_TXNS'], a: 1, why: 'DOS is the supply orchestration prefix.' },
                { q: 'What decides whether a replenishment becomes a buy or a transfer when the request does not say?', o: ['The cost method', 'Sourcing rules / assignment sets and item attributes', 'The receiving routing', 'The item status'], a: 1, why: 'Sourcing rules define where supply comes from.' }
            ],
            cards: [['Supply request', 'A request for supply from OM, Planning, Inventory, requisitions or an external system.'], ['Supply order / supply line', 'What SCO creates for a request (DOS_SUPPLY_HEADERS / DOS_SUPPLY_LINES).'], ['Supply types', 'Buy → requisition/PO · Make → work order · Transfer → transfer order.'], ['Manage Supply Lines', 'The Supply Orchestration page to follow lines and their exceptions.']],
            links: ['po-requisitions', 'sco-transfers']
        },
        {
            id: 'sco-transfers', title: 'Transfer orders', short: 'Transfer orders', level: 2, mins: 35,
            goal: 'Run stock transfers between organizations with transfer orders — requisition-based and inventory-based — through shipping, in transit and receiving, and know what happens to cost.',
            story: 'A store runs low on rice every Friday. A min-max rule creates a transfer from the central warehouse; the warehouse picks and ships Thursday night; the store receives Friday at 7. If any one of the three steps stalls, the shelf is empty at 10.',
            body: `## Two kinds of transfer order
| Kind | Starts from | Typical use |
|---|---|---|
| Requisition-based | An internal material transfer requisition (Procurement) | People ask for stock from another organization; may go to an expense destination |
| Inventory-based | Inventory replenishment (min-max), planning, an integration, or created in Inventory | Routine replenishment between warehouses and stores |

Both are created by Supply Chain Orchestration and both execute the same way.

## The life of a transfer order
1. **Created** — header (source and destination organization) and lines (item, quantity, requested date) in {{t:INV_TRANSFER_ORDER_HEADERS}} and {{t:INV_TRANSFER_ORDER_LINES}}.
2. **Shipping at the source** — each line becomes a shipment line; it is pick released, picked, packed and **ship confirmed** like a sales order line.
3. **In transit** — with an in-transit shipping network, the stock leaves the source on ship confirm and is in transit; the destination sees an **expected shipment**.
4. **Receiving at the destination** — received and delivered with the same receiving flow as purchase orders (routing, inspection if needed).
5. **Closed** — fully received (or canceled).

With a **direct** shipping network the stock moves in one step and there is nothing to receive.

> [!KEY] Shipping and Receiving are shared: transfer order lines appear next to sales order lines in pick waves, and next to purchase orders in expected receipts. Most transfer problems are ordinary shipping or receiving problems.

## Returns
A **return transfer order** sends stock back from the destination to the source (wrong item, overstock, recall) — the same steps in reverse.

## Cost of a transfer
- Within one legal entity, stock moves at the source cost; freight or transfer charges can be added.
- Between organizations of **different legal entities** (or profit centres), the transfer is a sale: Supply Chain Financial Orchestration applies a transfer price and creates intercompany invoices — next line on the map.

## Setup checklist
- Interorganization parameters between source and destination (direct or in transit, FOB point, receipt routing).
- The item assigned to both organizations, stockable and transactable in both.
- Shipping set up at the source (pick release rules, shipping methods) and receiving at the destination.`,
            setup: [['Manage Interorganization Parameters', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'Shipping network between the organizations.'], ['Manage Sourcing Rules / Manage Assignment Sets', 'Setup and Maintenance › Supply Chain Planning', 'Replenishment from a source organization.']],
            work: [['Manage Transfer Orders', 'Navigator › Supply Chain Execution › Inventory Management', 'Create, follow and cancel transfer orders.'], ['Shipment lines / pick release / ship confirm', 'Navigator › Supply Chain Execution › Inventory Management (Shipments)', 'Ship the transfer at the source.'], ['Receive Expected Shipments', 'Navigator › Supply Chain Execution › Receipts', 'Receive the transfer at the destination.']],
            tables: [['INV_TRANSFER_ORDER_HEADERS', 'Transfer order headers (source and destination organization)'], ['INV_TRANSFER_ORDER_LINES', 'Transfer order lines (item, quantity, status)'], ['WSH_DELIVERY_DETAILS', 'Shipment lines at the source'], ['RCV_SHIPMENT_LINES', 'Expected and received shipment lines at the destination'], ['INV_MATERIAL_TXNS', 'The shipment and receipt inventory transactions']],
            labs: [
                { title: 'Recent transfer orders', why: 'The latest transfer order headers with all their columns.', kind: 'discover', sql: "SELECT *\nFROM   (SELECT h.* FROM fusion.inv_transfer_order_headers h ORDER BY h.creation_date DESC)\nWHERE  ROWNUM <= 50", read: 'Find the source and destination organization columns, the status and the interface source (requisition, replenishment, planning …).' },
                { title: 'Stock in transit between organizations', why: 'Shipments from another organization not fully received, by route.', sql: "SELECT fo.organization_code AS from_org, tp.organization_code AS to_org, rsl.source_document_code, rsl.shipment_line_status_code,\n       COUNT(*) AS lines, SUM(rsl.quantity_shipped - NVL(rsl.quantity_received, 0)) AS open_qty, MIN(rsl.creation_date) AS oldest\nFROM   fusion.rcv_shipment_lines rsl\nLEFT JOIN fusion.inv_org_parameters fo ON fo.organization_id = rsl.from_organization_id\nLEFT JOIN fusion.inv_org_parameters tp ON tp.organization_id = rsl.to_organization_id\nWHERE  rsl.from_organization_id IS NOT NULL\nAND    rsl.shipment_line_status_code <> 'FULLY RECEIVED'\nGROUP BY fo.organization_code, tp.organization_code, rsl.source_document_code, rsl.shipment_line_status_code\nORDER BY oldest", read: 'Old in-transit lines are stock the source no longer has and the destination never received — check the truck, then receive.' },
                { title: 'Transfer order lines', why: 'Lines of the most recent transfer orders.', kind: 'discover', sql: "SELECT *\nFROM   (SELECT l.* FROM fusion.inv_transfer_order_lines l ORDER BY l.creation_date DESC)\nWHERE  ROWNUM <= 100" }
            ],
            pitfalls: [
                { s: 'The transfer order is not created.', c: 'No shipping network between the organizations, the item is not in the source or destination organization, or the supply line is in exception.', f: 'Add the interorganization parameters, assign the item, and check the supply line in Supply Orchestration.' },
                { s: 'The transfer line is backordered at the source.', c: 'No available stock at pick release (reserved, wrong subinventory, material status).', f: 'Check availability at the source (On-hand station); replenish or pick from another subinventory; release again.' },
                { s: 'Stock has left the source but the store cannot receive it.', c: 'Ship confirm not completed, or the store looks for it under the wrong document; with a direct network there is nothing to receive.', f: 'Confirm the shipment; receive against the expected shipment (transfer order) at the destination.' },
                { s: 'In-transit stock grows month after month.', c: 'Receipts not entered at destinations, or shipments confirmed that never left.', f: 'Review in-transit by route (lab), receive what arrived, correct what did not ship; reconcile in-transit at month-end.' }
            ],
            quiz: [
                { q: 'An inventory-based transfer order typically starts from…', o: ['a supplier ASN', 'min-max replenishment, planning or an integration', 'a customer return', 'a cost update'], a: 1, why: 'Inventory-based transfers come from replenishment and planning, not from a requisition.' },
                { q: 'With an in-transit shipping network, when does the stock leave the source on-hand?', o: ['When the transfer order is created', 'At ship confirm', 'At receipt at the destination', 'At invoice'], a: 1, why: 'Ship confirm issues the stock into in-transit.' },
                { q: 'A transfer between organizations of two legal entities also involves…', o: ['nothing more', 'Supply Chain Financial Orchestration (transfer price, intercompany invoices)', 'a new supplier site', 'a cost scenario'], a: 1, why: 'Crossing legal entities makes the transfer an internal sale.' },
                { q: 'The destination receives a transfer order with…', o: ['Receive Expected Shipments in Receiving', 'Manage Pending Transactions', 'Create Miscellaneous Transaction', 'Item Import'], a: 0, why: 'Transfers are received through the normal receiving flow.' }
            ],
            cards: [['Requisition-based vs inventory-based transfer', 'From an internal material transfer requisition vs from replenishment / planning / integration.'], ['Transfer order steps', 'Created → ship (pick, confirm) → in transit → receive → closed.'], ['Direct vs in-transit network', 'Direct: moves at once, nothing to receive. In transit: ship, then receive.'], ['Return transfer order', 'Sends stock back from the destination to the source.']],
            links: ['inv-structure', 'inv-txns', 'scfo-concepts']
        },
        {
            id: 'sco-fulfillment', title: 'Back-to-back, drop ship and fulfillment scenarios', short: 'Back-to-back & drop ship', level: 3, mins: 35,
            goal: 'Follow supply created for a customer order — back-to-back, drop ship, configure-to-order — from the sales order to the supplier and back, including changes and cancellations.',
            story: 'A hotel orders 60 custom-printed towels. You do not stock them: the order creates a purchase order to the printer, the towels are received and reserved for the hotel, and only then ship. If the hotel changes the quantity on day 3, the purchase order must change too.',
            body: `## Back-to-back
Back-to-back supply is bought (or made) **for one sales order line**:
1. The sales order line is set up for back-to-back (item attribute or sourcing), so Order Management sends a supply request to SCO instead of reserving stock.
2. SCO creates a **buy** supply line → requisition → purchase order to the supplier.
3. The supplier ships; your warehouse **receives** the goods; the receipt is **reserved** to the sales order line automatically.
4. The sales order line moves to awaiting shipping; it is picked and shipped to the customer as usual.

The reservation is what makes it back-to-back: the goods cannot be used for anyone else.

## Drop ship
In a drop ship the supplier ships **straight to the customer**:
1. The sales order line is drop-ship sourced; SCO creates a buy supply line → purchase order with the customer's ship-to address.
2. The supplier ships to the customer and confirms (ASN or shipment confirmation).
3. Fusion records **logical** transactions: a logical receipt into the receiving organization and a logical sales order issue out of it — the stock never touches your shelf, but costing and accounting still see it.
4. Receivables invoices the customer; Payables pays the supplier.

## Configure-to-order and contract manufacturing
A configured item ordered by a customer creates **make** supply (a work order for the configuration) or, for contract manufacturing, a buy from the manufacturing partner — the same orchestration pattern.

## When the order changes
A change on the sales order (quantity, date, ship-to) or a cancellation sends a **change request** to SCO, which tries to change the supply document (a purchase order change order, a transfer order change). If the supply can no longer change — the goods are already received or shipped — SCO raises an **exception** for a person to decide (keep the stock, return it, re-plan).

> [!WARN] Do not change or cancel the purchase order behind a back-to-back line directly in Procurement: the sales order and the reservation lose their link. Change the sales order and let orchestration propagate it.`,
            work: [['Order Management', 'Navigator › Order Management', 'The sales order line shows its supply status.'], ['Manage Supply Lines', 'Navigator › Supply Chain Execution › Supply Orchestration', 'The supply line behind the order line, its document and tracking.']],
            tables: [['DOO_FULFILL_LINES_ALL', 'Sales order fulfillment lines (the demand)'], ['DOS_SUPPLY_HEADERS', 'Supply orders created for the lines'], ['DOS_SUPPLY_LINES', 'Supply lines and their execution document'], ['PO_HEADERS_ALL', 'The purchase order created for the supply'], ['INV_RESERVATIONS', 'The reservation of received supply to the order line'], ['INV_MATERIAL_TXNS', 'Receipts, issues and the logical transactions of drop ship']],
            labs: [
                { title: 'Fulfillment lines of the last 30 days by status', why: 'Where order lines are in fulfillment — supply-related statuses are lines waiting on orchestration.', sql: "SELECT fl.status_code, COUNT(*) AS lines, MIN(fl.creation_date) AS oldest\nFROM   fusion.doo_fulfill_lines_all fl\nWHERE  fl.creation_date >= SYSDATE - 30\nGROUP BY fl.status_code\nORDER BY lines DESC" },
                { title: 'How supply and demand are linked', why: 'Columns of the supply orchestration tables that point to the order (fulfillment) line or the source.', kind: 'discover', sql: "SELECT table_name, column_name, data_type\nFROM   all_tab_columns\nWHERE  table_name LIKE 'DOS%'\nAND    (column_name LIKE '%FULFILL%' OR column_name LIKE '%DOO%' OR column_name LIKE '%SOURCE%' OR column_name LIKE '%DOCUMENT%')\nORDER BY table_name, column_name", read: 'Use the columns you find to join a supply line to its sales order line — then build your own trace.' },
                { title: 'Reservations by supply source', why: 'How many reservations sit on on-hand versus incoming supply such as purchase orders.', sql: "SELECT r.supply_source_type_id, r.demand_source_type_id, COUNT(*) AS reservations\nFROM   fusion.inv_reservations r\nGROUP BY r.supply_source_type_id, r.demand_source_type_id\nORDER BY reservations DESC", read: 'Reservations against a purchase order supply are back-to-back lines still waiting for the receipt.' }
            ],
            pitfalls: [
                { s: 'The back-to-back goods were received but the order does not ship.', c: 'The receipt is not delivered to the reserving subinventory, or the reservation was lost because someone changed the purchase order directly.', f: 'Deliver the receipt; check the reservation on the order line; if the link is lost, reserve the stock to the line manually.' },
                { s: 'A customer reduced the quantity after the supplier shipped.', c: 'The supply can no longer change, so orchestration raises an exception.', f: 'Decide with the business: keep the extra as stock, return it to the supplier, or re-sell. Close the exception.' },
                { s: 'A drop-ship order is invoiced to the customer but the supplier side never closes.', c: 'The supplier\'s shipment confirmation (ASN) never arrived, so no logical receipt was recorded.', f: 'Record the drop-ship receipt from the supplier\'s confirmation; then the purchase order can be matched and closed.' }
            ],
            quiz: [
                { q: 'What makes a supply back-to-back?', o: ['It is cheaper', 'The supply is bought for one sales order line and reserved to it on receipt', 'The supplier ships to the customer', 'It uses a transfer order'], a: 1, why: 'Back-to-back = supply created for a line and reserved to it.' },
                { q: 'In a drop ship, which transactions does Fusion record in inventory?', o: ['None', 'Logical receipt and logical sales order issue', 'A miscellaneous issue', 'A subinventory transfer'], a: 1, why: 'Logical transactions keep costing and accounting complete without physical stock.' },
                { q: 'A customer changes the quantity of a back-to-back line. Where should the change be made?', o: ['On the purchase order directly', 'On the sales order — orchestration propagates it', 'In Inventory', 'In the cost scenario'], a: 1, why: 'Changing the PO directly breaks the link; change the order.' },
                { q: 'What happens when the supply can no longer follow a change?', o: ['The order is cancelled automatically', 'Orchestration raises an exception for a person to decide', 'Nothing', 'The PO is deleted'], a: 1, why: 'Exceptions surface changes that cannot be applied.' }
            ],
            cards: [['Back-to-back', 'Supply bought or made for one sales order line, reserved to it on receipt.'], ['Drop ship', 'Supplier ships to the customer; logical receipt and issue keep the books right.'], ['Change request', 'A demand change orchestration tries to apply to the supply document.'], ['Rule for back-to-back changes', 'Change the sales order, not the purchase order.']],
            links: ['sco-foundations', 'po-orders', 'sco-exceptions']
        },
        {
            id: 'sco-exceptions', title: 'Integration and exceptions across Inventory, Procurement, Order Management and Planning', short: 'Supply exceptions', level: 3, mins: 35,
            goal: 'Find, triage and resolve supply exceptions wherever they surface, and support orchestration flows that pass through external systems.',
            story: 'Monday stand-up: 14 orders are late. Order Management says "awaiting supply", Procurement says "no requisition reached us", Inventory says "no transfer was created". All three are right — the supply lines are in exception and nobody owns the Supply Orchestration queue.',
            body: `## Where exceptions come from
| Hand-off | Typical exception | Fix in |
|---|---|---|
| Request → supply line | Item not in the organization, no sourcing, invalid quantity or date | Item / sourcing setup, then resubmit or recreate |
| Buy → requisition / PO | Requisition not created (requisitioning BU, deliver-to location, charge account), or not converted (no buyer, no agreement, approval) | Procurement setup and buyer queue |
| Transfer → transfer order | No shipping network, item not in source or destination, not transactable | Interorganization parameters, item assignment |
| Transfer → shipment | Backordered at the source (no available stock) | Inventory at the source |
| Shipment → receipt | In transit and never received | Receiving at the destination |
| Make → work order | Work order not created (work definition, item make attributes) | Manufacturing setup |
| Demand change → supply | Change no longer possible (received, shipped) | Business decision, then close the exception |
| Planning release → request | Release failed (planning data, collections out of date) | Planning — release again |

## Working the queue
1. Search supply lines **in exception** every day, by organization or source.
2. Read the exception message and the **tracking** of the line (which stage it reached).
3. Fix the cause in the module that owns it (the table above).
4. **Resubmit / retry** the supply line, or cancel it and let the source request supply again.
5. Check that the source (the sales order line, the planned order) moved on.

## External systems in the loop
Transfers and back-to-back receipts are often executed by a 3PL or hub (Hub2U, IIP, the 3PL / WMS — see Your landscape): the shipment request goes out, the ship confirmation and receipt come back. A missing confirmation leaves the supply line waiting at "shipped" or "received" for ever. Monitor the age of supply lines per stage, not only the exceptions.

> [!TIP] Give the Supply Orchestration queue an owner, exactly like Manage Pending Transactions and the receiving interface. An unowned exception queue is where "awaiting supply" comes from.`,
            work: [['Manage Supply Lines (in exception)', 'Navigator › Supply Chain Execution › Supply Orchestration', 'Daily exception queue.'], ['Process Requisitions', 'Purchase Orders › Tasks', 'Buy supply waiting for a buyer.'], ['Manage Transfer Orders', 'Inventory Management › Tasks', 'Transfer supply.'], ['Scheduled Processes', 'Tools › Scheduled Processes', 'Orchestration and planning release jobs.']],
            tables: [['DOS_SUPPLY_LINES', 'Supply lines with status and exception information'], ['POR_REQUISITION_HEADERS_ALL', 'Requisitions created by orchestration (interface source)'], ['RCV_SHIPMENT_LINES', 'In-transit and expected shipments'], ['ESS_REQUEST_HISTORY', 'Runs of the orchestration and release processes']],
            labs: [
                { title: 'Orchestration and release jobs of the last 7 days', why: 'Which supply-related scheduled processes ran, and how they ended.', sql: "SELECT SUBSTR(definition, INSTR(definition, '/', -1) + 1) AS job,\n       CASE state WHEN 12 THEN 'SUCCEEDED' WHEN 11 THEN 'WARNING' WHEN 10 THEN 'ERROR' WHEN 9 THEN 'CANCELLED' WHEN 3 THEN 'RUNNING' ELSE TO_CHAR(state) END AS state,\n       COUNT(*) AS runs, MAX(processend) AS last_end\nFROM   ess_request_history\nWHERE  processstart >= SYSDATE - 7\nAND    (UPPER(definition) LIKE '%SUPPLY%' OR UPPER(definition) LIKE '%ORCHESTR%' OR UPPER(definition) LIKE '%DOS%' OR UPPER(definition) LIKE '%RELEASE%')\nGROUP BY SUBSTR(definition, INSTR(definition, '/', -1) + 1),\n       CASE state WHEN 12 THEN 'SUCCEEDED' WHEN 11 THEN 'WARNING' WHEN 10 THEN 'ERROR' WHEN 9 THEN 'CANCELLED' WHEN 3 THEN 'RUNNING' ELSE TO_CHAR(state) END\nORDER BY last_end DESC" },
                { title: 'Requisitions by interface source', why: 'Which requisitions were created by orchestration, planning or replenishment — and their status.', sql: "SELECT h.interface_source_code, h.document_status, COUNT(*) AS requisitions, MIN(h.creation_date) AS oldest\nFROM   fusion.por_requisition_headers_all h\nWHERE  h.creation_date >= SYSDATE - 30\nGROUP BY h.interface_source_code, h.document_status\nORDER BY requisitions DESC", read: 'System-created requisitions still incomplete or pending approval are buy supply that will not become purchase orders on their own.' },
                { title: 'In transit for more than 7 days', why: 'Transfers shipped over a week ago and still not received.', sql: "SELECT fo.organization_code AS from_org, tp.organization_code AS to_org, rsl.shipment_header_id, rsl.line_num, rsl.item_id,\n       rsl.quantity_shipped, NVL(rsl.quantity_received, 0) AS quantity_received, rsl.creation_date\nFROM   fusion.rcv_shipment_lines rsl\nLEFT JOIN fusion.inv_org_parameters fo ON fo.organization_id = rsl.from_organization_id\nLEFT JOIN fusion.inv_org_parameters tp ON tp.organization_id = rsl.to_organization_id\nWHERE  rsl.from_organization_id IS NOT NULL\nAND    rsl.shipment_line_status_code <> 'FULLY RECEIVED'\nAND    rsl.creation_date < SYSDATE - 7\nAND    ROWNUM <= 500\nORDER BY rsl.creation_date" }
            ],
            pitfalls: [
                { s: 'Many sales orders are "awaiting supply" with no visible reason.', c: 'Their supply lines are in exception and nobody works the Supply Orchestration queue.', f: 'Work the exception queue daily: read each exception, fix the owning module, resubmit; give the queue an owner.' },
                { s: 'Buy supply creates requisitions that never become purchase orders.', c: 'No buyer assignment or agreement for the category, or the requisition fails approval / account derivation.', f: 'Fix buyer assignment, agreements or the account rules; process the waiting lines.' },
                { s: 'Supply lines wait at "shipped" for weeks.', c: 'The receipt at the destination (often by a 3PL) was never recorded or its message failed.', f: 'Check the receiving interface and the 3PL\'s confirmations; receive; fix the integration error behind it.' },
                { s: 'After a planning run, transfers point to the wrong source warehouse.', c: 'Sourcing rules / assignment sets in planning are out of date.', f: 'Correct the sourcing, run planning again; cancel wrong supply before it ships.' }
            ],
            quiz: [
                { q: 'A transfer supply fails with "no shipping network". Where do you fix it?', o: ['Supply Planning', 'Manage Interorganization Parameters', 'Payables', 'Manage Item Classes'], a: 1, why: 'Transfers need interorganization parameters between the organizations.' },
                { q: 'What is the first step when a sales order line is awaiting supply?', o: ['Cancel the order', 'Open its supply line and read the exception or tracking', 'Create a purchase order by hand', 'Run Create Accounting'], a: 1, why: 'The supply line shows where the chain stopped.' },
                { q: 'Why monitor the age of supply lines per stage, not only exceptions?', o: ['For reporting only', 'Because a missing external confirmation leaves a line waiting without an exception', 'Because exceptions are rare', 'It is not needed'], a: 1, why: 'Silent waits (e.g. no receipt from a 3PL) do not raise exceptions.' },
                { q: 'Who should own the Supply Orchestration exception queue?', o: ['Nobody — it clears itself', 'A named team, reviewed daily', 'Only IT', 'The supplier'], a: 1, why: 'Unowned queues are where late orders come from.' }
            ],
            cards: [['Supply exception workflow', 'Read the exception → fix in the owning module → resubmit or recreate → check the source moved on.'], ['Silent waits', 'Supply lines stuck at a stage because an external confirmation never came.'], ['Common transfer exception', 'No interorganization parameters (shipping network).'], ['Common buy exception', 'No buyer / agreement, or the requisition failed approval or account derivation.']],
            links: ['inv-integration', 'sco-fulfillment']
        }
    ],
    scenario: {
        title: 'Replenishing a store from the central warehouse',
        intro: 'A supermarket store is replenished by transfer orders from the central warehouse, which is run by a 3PL. On Friday at 10 the rice shelf is empty.',
        win: 'Shelf filled, and the reason fixed so it does not happen next Friday.',
        lose: 'Some fixes would move the problem rather than solve it. Try again.',
        steps: [
            { text: 'Min-max created the replenishment on Wednesday. Where do you look first?', choices: [{ t: 'The supply line and its transfer order: which stage it reached', ok: true, fb: 'The tracking tells you whether it was created, shipped or received.' }, { t: 'Create a new purchase order for rice', ok: false, fb: 'The stock exists in the central warehouse; buying more hides the real issue.' }] },
            { text: 'The transfer order was created and released, but the line is backordered at the warehouse.', choices: [{ t: 'Check availability at the source: reservations, material status, subinventory', ok: true, fb: 'Backorder means pick release found no available stock.' }, { t: 'Cancel the transfer order', ok: false, fb: 'The store still needs the rice.' }] },
            { text: 'The rice is in a quarantine subinventory after a pest inspection that passed yesterday.', choices: [{ t: 'Move it to stores (or change the material status), release again', ok: true, fb: 'Available stock lets pick release allocate it.' }, { t: 'Post a miscellaneous receipt of rice in stores', ok: false, fb: 'That creates stock that does not exist.' }] },
            { text: 'The 3PL ships Friday at 08:00, but the store receipt fails in the receiving interface: lot missing.', choices: [{ t: 'Add the lot from the 3PL confirmation, resubmit, and fix the 3PL mapping', ok: true, fb: 'Today\'s receipt and next week\'s are both fixed.' }, { t: 'Receive the rice without a lot by changing the item', ok: false, fb: 'Changing lot control to get one receipt through breaks traceability.' }] }
        ]
    }
});
