/* Fusion Academy · the line map (home), the process maps (swimlanes) and the learning paths.
 * lineMap.stations: lesson id → [x, y, label side t | b | l | r | tl | tr | bl | br]
 * lineMap.lines:    course id → stations (and [x, y] waypoints) in order; a station on two lines is drawn as an interchange
 * lineMap.links:    interchange passages between stations of different lines
 * map steps: {id, lane, col, label, note, lesson, tables, jobs, errs}; edges [from, to, label] */
ACADEMY.lineMap = {
    w: 1320, h: 610,
    stations: {
        'pdh-model': [150, 46, 'r'], 'pdh-items': [150, 90, 'r'], 'pdh-catalogs': [150, 134, 'r'], 'pdh-attributes': [150, 178, 'r'], 'pdh-rules': [150, 222, 'r'], 'pdh-nir': [150, 264, 'r'],
        'inv-structure': [150, 320, 'b'], 'inv-onhand': [380, 320, 'b'], 'inv-txns': [600, 320, 'br'], 'inv-counting': [820, 320, 'b'], 'inv-integration': [1080, 320, 'b'],
        'po-suppliers': [190, 560, 'b'], 'po-requisitions': [330, 560, 'b'], 'po-orders': [430, 480, 'l'], 'po-receiving': [520, 400, 'l'], 'po-p2i': [710, 210, 'r'],
        'cst-foundations': [600, 176, 'l'], 'cst-flow': [600, 430, 'bl'], 'cst-distributions': [790, 510, 'b'], 'cst-valuation': [980, 510, 'b'],
        'sco-foundations': [1080, 70, 'r'], 'sco-transfers': [1080, 134, 'r'], 'sco-fulfillment': [1080, 198, 'r'], 'sco-exceptions': [1080, 262, 'r'],
        'scfo-concepts': [990, 134, 'tl'], 'scfo-setup': [990, 226, 'l'], 'scfo-accounting': [870, 430, 'r']
    },
    lines: {
        pdh: ['pdh-model', 'pdh-items', 'pdh-catalogs', 'pdh-attributes', 'pdh-rules', 'pdh-nir', 'inv-structure'],
        inv: ['inv-structure', 'inv-onhand', 'inv-txns', 'inv-counting', 'inv-integration'],
        po: ['po-suppliers', 'po-requisitions', 'po-orders', 'po-receiving', 'inv-txns', 'po-p2i'],
        cst: ['cst-foundations', 'inv-txns', 'cst-flow', 'cst-distributions', 'cst-valuation'],
        sco: ['sco-foundations', 'sco-transfers', 'sco-fulfillment', 'sco-exceptions', 'inv-integration'],
        scfo: ['scfo-concepts', 'scfo-setup', 'scfo-accounting']
    },
    links: [['sco-transfers', 'scfo-concepts'], ['scfo-accounting', 'cst-distributions']],
    badges: { pdh: [150, 18], inv: [72, 320], po: [112, 560], cst: [600, 140], sco: [1080, 36], scfo: [990, 84] },
    notes: []
};

ACADEMY.map({
    id: 'p2c', title: 'Procure to stock to cost', trace: 'po',
    blurb: 'One purchase from the requisition to the journal entry — the physical steps on top, the costing and accounting steps underneath. Six modules, four scheduled processes, and most month-end questions.',
    lanes: ['Procurement', 'Receiving', 'Inventory', 'Payables', 'Cost Management', 'Subledger & GL'],
    steps: [
        { id: 'req', lane: 'Procurement', col: 0, label: 'Requisition', lesson: 'po-requisitions', tables: ['POR_REQUISITION_HEADERS_ALL', 'POR_REQUISITION_LINES_ALL'], note: 'Approved requisition lines go to a buyer or become orders automatically from an agreement.', errs: ['Stuck in approval (absent approver)', 'No buyer assigned — waits in Process Requisitions', 'Charge account cannot be built'] },
        { id: 'po', lane: 'Procurement', col: 1, label: 'Purchase order', lesson: 'po-orders', tables: ['PO_HEADERS_ALL', 'PO_LINES_ALL', 'PO_LINE_LOCATIONS_ALL', 'PO_DISTRIBUTIONS_ALL'], note: 'The schedule carries ship-to, need-by date, match level and destination; the distribution carries the accounts.', errs: ['Supplier site not assigned to the business unit', 'Pending approval', 'Closed for receiving'] },
        { id: 'asn', lane: 'Receiving', col: 2, label: 'ASN (optional)', lesson: 'po-receiving', tables: ['RCV_SHIPMENT_HEADERS', 'RCV_SHIPMENT_LINES'], note: 'The supplier\'s advance shipment notice creates expected shipment lines.' },
        { id: 'rcv', lane: 'Receiving', col: 3, label: 'Receive', lesson: 'po-receiving', tables: ['RCV_TRANSACTIONS', 'RCV_TRANSACTIONS_INTERFACE'], note: 'RECEIVE puts goods in receiving; with inspection routing they are accepted or rejected next.', errs: ['Over-receipt tolerance', 'Errors in Review Receipts Interface', 'Item not in the organization'] },
        { id: 'ra', lane: 'Cost Management', col: 3, label: 'Receipt accounting', lesson: 'po-p2i', tables: ['CMR_RCV_EVENTS'], jobs: ['Transfer Transactions from Receiving to Costing', 'Create Receipt Accounting Distributions'], note: 'Debit receiving inspection, credit the accrual for uninvoiced receipts.', errs: ['Transfer not scheduled — receipts never accounted'] },
        { id: 'dlv', lane: 'Receiving', col: 4, label: 'Deliver / put away', lesson: 'po-receiving', tables: ['RCV_TRANSACTIONS'], note: 'DELIVER moves goods into the destination subinventory (or to expense).', errs: ['Received but never delivered — not in on-hand'] },
        { id: 'ap', lane: 'Payables', col: 4, label: 'Invoice & match', lesson: 'po-p2i', tables: ['AP_INVOICE_LINES_ALL', 'AP_HOLDS_ALL'], note: 'Matched to the order or the receipt (2-, 3- or 4-way); validation places or releases holds.', errs: ['Quantity received hold', 'Price hold', 'Quantity ordered hold'] },
        { id: 'inv', lane: 'Inventory', col: 5, label: 'Inventory transaction', lesson: 'inv-txns', tables: ['INV_MATERIAL_TXNS'], note: 'The delivery creates the purchase order receipt transaction and the on-hand layer.' },
        { id: 'ipv', lane: 'Cost Management', col: 5, label: 'Invoice costs', lesson: 'cst-flow', jobs: ['Transfer Costs to Cost Management'], note: 'Invoice price variances and invoice charges reach costing; on average cost they adjust stock still held.' },
        { id: 'oh', lane: 'Inventory', col: 6, label: 'On-hand', lesson: 'inv-onhand', tables: ['INV_ONHAND_QUANTITIES_DETAIL'], note: 'Available to reserve and transact, minus reservations and blocked stock.' },
        { id: 'cp', lane: 'Cost Management', col: 6, label: 'Cost processor', lesson: 'cst-flow', tables: ['CST_INV_TRANSACTIONS', 'CST_TRANSACTIONS', 'CST_COST_DISTRIBUTION_LINES'], jobs: ['Transfer Transactions from Inventory to Costing', 'Create Cost Accounting Distributions'], note: 'Values the delivery per cost book and creates cost distributions.', errs: ['No cost profile', 'Pending: waiting for an earlier transaction', 'Cost period closed'] },
        { id: 'acct', lane: 'Subledger & GL', col: 7, label: 'Create Accounting', lesson: 'cst-distributions', tables: ['XLA_AE_HEADERS', 'XLA_AE_LINES'], jobs: ['Create Accounting'], note: 'Receipt accounting, cost accounting and Payables journals, transferred and posted to GL.', errs: ['Invalid or end-dated account', 'GL period not open'] }
    ],
    edges: [['req', 'po'], ['po', 'asn'], ['asn', 'rcv'], ['rcv', 'ra'], ['rcv', 'dlv'], ['dlv', 'inv'], ['inv', 'oh'], ['inv', 'cp'], ['po', 'ap', 'match'], ['ap', 'ipv'], ['ipv', 'cp'], ['cp', 'acct'], ['ra', 'acct']]
});

ACADEMY.map({
    id: 'item', title: 'Item from request to warehouse', trace: 'item',
    blurb: 'How a new item becomes usable: requested, defined, validated, approved, assigned to organizations and given the categories that Procurement and Costing need.',
    lanes: ['Requester', 'Product data', 'Approval', 'Organizations', 'Downstream'],
    steps: [
        { id: 'ask', lane: 'Requester', col: 0, label: 'Request or file', lesson: 'pdh-nir', note: 'A new item request, or a brand owner\'s file loaded through an item batch with an import map.' },
        { id: 'batch', lane: 'Product data', col: 1, label: 'Item batch / import', lesson: 'pdh-items', tables: ['EGP_SYSTEM_ITEMS_INTERFACE'], jobs: ['Item Import'], note: 'Matching and cross-references stop duplicates; rows that fail stay in the interface.', errs: ['UOM or class name mismatch', 'Child row before master row'] },
        { id: 'def', lane: 'Product data', col: 2, label: 'Definition', lesson: 'pdh-attributes', tables: ['EGP_SYSTEM_ITEMS_B', 'EGO_ITEM_EFF_B'], note: 'Assignees fill in their attribute groups (marketing, logistics, quality).' },
        { id: 'rules', lane: 'Product data', col: 3, label: 'Rules run', lesson: 'pdh-rules', note: 'Assignment rules build values, validation rules check them — on every save.', errs: ['Rule rejects existing data'] },
        { id: 'appr', lane: 'Approval', col: 4, label: 'Approval', lesson: 'pdh-nir', note: 'Approvers approve or reject; the item\'s approval status changes.', errs: ['Stuck with an absent approver'] },
        { id: 'master', lane: 'Product data', col: 5, label: 'Approved in master', lesson: 'pdh-model', tables: ['EGP_SYSTEM_ITEMS_B'], note: 'Usable — but only in the item master organization.' },
        { id: 'assign', lane: 'Organizations', col: 6, label: 'Assign to orgs', lesson: 'pdh-nir', tables: ['EGP_SYSTEM_ITEMS_B'], note: 'One row per inventory organization; organization-controlled attributes can differ.', errs: ['Never assigned — "the warehouse cannot find it"'] },
        { id: 'cats', lane: 'Downstream', col: 6, label: 'Categories', lesson: 'pdh-catalogs', tables: ['EGP_ITEM_CATEGORIES'], note: 'Purchasing category for PO lines, Costing category for default cost profiles.', errs: ['No purchasing category', 'No cost profile for the category'] },
        { id: 'use', lane: 'Organizations', col: 7, label: 'Buy, stock, sell', lesson: 'inv-structure', note: 'Status and attributes in the organization decide which transactions are allowed.' }
    ],
    edges: [['ask', 'batch'], ['batch', 'def'], ['def', 'rules'], ['rules', 'appr'], ['appr', 'master'], ['master', 'assign'], ['master', 'cats'], ['assign', 'use'], ['cats', 'use']]
});

ACADEMY.map({
    id: 'xfer', title: 'Transfer between two legal entities', trace: 'xfer',
    blurb: 'A transfer order from a warehouse of one legal entity to a store of another: orchestration, shipping, in transit, receiving — and the financial flow that turns it into an internal sale.',
    lanes: ['Demand', 'Supply Orchestration', 'Source warehouse', 'In transit', 'Destination', 'Financial orchestration', 'Cost & accounting'],
    steps: [
        { id: 'dem', lane: 'Demand', col: 0, label: 'Replenishment', lesson: 'sco-transfers', note: 'Min-max, planning or an internal requisition asks for stock from the warehouse.' },
        { id: 'sup', lane: 'Supply Orchestration', col: 1, label: 'Transfer supply', lesson: 'sco-foundations', tables: ['DOS_SUPPLY_HEADERS', 'DOS_SUPPLY_LINES'], note: 'SCO creates the supply line of type transfer.', errs: ['No shipping network', 'Item not in source or destination'] },
        { id: 'to', lane: 'Supply Orchestration', col: 2, label: 'Transfer order', lesson: 'sco-transfers', tables: ['INV_TRANSFER_ORDER_HEADERS', 'INV_TRANSFER_ORDER_LINES'], note: 'Header and lines; each line becomes a shipment line at the source.' },
        { id: 'pick', lane: 'Source warehouse', col: 3, label: 'Pick release & pick', lesson: 'sco-transfers', tables: ['WSH_DELIVERY_DETAILS'], note: 'Same pick waves as sales orders.', errs: ['Backordered — no available stock'] },
        { id: 'ship', lane: 'Source warehouse', col: 4, label: 'Ship confirm', lesson: 'sco-transfers', tables: ['INV_MATERIAL_TXNS'], note: 'Stock leaves the source on-hand (in-transit network).' },
        { id: 'te', lane: 'Financial orchestration', col: 4, label: 'Trade event', lesson: 'scfo-concepts', note: 'Ownership changes; the financial flow for the route starts.', errs: ['No financial flow for the route'] },
        { id: 'it', lane: 'In transit', col: 5, label: 'In transit', lesson: 'sco-transfers', tables: ['RCV_SHIPMENT_LINES'], note: 'Owned by the side the FOB point says; visible as an expected shipment.' },
        { id: 'tp', lane: 'Financial orchestration', col: 5, label: 'Transfer price', lesson: 'scfo-setup', note: 'From the transfer pricing rule: cost plus, price list or purchase price plus.', errs: ['No transfer price found'] },
        { id: 'rcv', lane: 'Destination', col: 6, label: 'Receive & deliver', lesson: 'po-receiving', tables: ['RCV_TRANSACTIONS'], note: 'Normal receiving at the destination.', errs: ['Never received — in transit grows'] },
        { id: 'ic', lane: 'Financial orchestration', col: 6, label: 'Intercompany AR / AP', lesson: 'scfo-setup', jobs: ['Import AutoInvoice', 'Import Payables Invoices'], note: 'The seller invoices the buyer; the buyer\'s payable is created.', errs: ['No internal customer / supplier', 'AutoInvoice errors'] },
        { id: 'cost', lane: 'Cost & accounting', col: 6, label: 'Costed in both orgs', lesson: 'scfo-accounting', tables: ['CST_COST_DISTRIBUTION_LINES'], note: 'Seller at cost (intercompany COGS), buyer at the transfer price.', errs: ['Pending until the transfer price exists'] },
        { id: 'acct', lane: 'Cost & accounting', col: 7, label: 'Journals in both LEs', lesson: 'scfo-accounting', jobs: ['Create Accounting'], note: 'Each legal entity books its side; consolidation eliminates the margin while unsold.' }
    ],
    edges: [['dem', 'sup'], ['sup', 'to'], ['to', 'pick'], ['pick', 'ship'], ['ship', 'it'], ['it', 'rcv'], ['ship', 'te'], ['te', 'tp'], ['tp', 'ic'], ['tp', 'cost'], ['rcv', 'cost'], ['ic', 'acct'], ['cost', 'acct']]
});

ACADEMY.map({
    id: 'b2b', title: 'Back-to-back sales order',
    blurb: 'Supply bought for one customer order line: the order asks, orchestration buys, receiving reserves, shipping delivers — and a change on the order travels back to the purchase order.',
    lanes: ['Order Management', 'Supply Orchestration', 'Procurement', 'Receiving & Inventory', 'Shipping', 'Receivables'],
    steps: [
        { id: 'so', lane: 'Order Management', col: 0, label: 'Sales order line', lesson: 'sco-fulfillment', tables: ['DOO_FULFILL_LINES_ALL'], note: 'Back-to-back enabled: no reservation of stock, a supply request instead.' },
        { id: 'buy', lane: 'Supply Orchestration', col: 1, label: 'Buy supply', lesson: 'sco-foundations', tables: ['DOS_SUPPLY_LINES'], note: 'Linked to the order line for its whole life.', errs: ['Supply line in exception'] },
        { id: 'req', lane: 'Procurement', col: 2, label: 'Requisition', lesson: 'po-requisitions', tables: ['POR_REQUISITION_LINES_ALL'], note: 'Created by orchestration in the requisitioning BU.', errs: ['No buyer / no agreement'] },
        { id: 'po', lane: 'Procurement', col: 3, label: 'Purchase order', lesson: 'po-orders', tables: ['PO_HEADERS_ALL'], note: 'Change the sales order, not this PO — orchestration propagates changes.' },
        { id: 'rcv', lane: 'Receiving & Inventory', col: 4, label: 'Receipt', lesson: 'po-receiving', tables: ['RCV_TRANSACTIONS'], note: 'Received and delivered like any purchase order.' },
        { id: 'res', lane: 'Receiving & Inventory', col: 5, label: 'Reserved to the line', lesson: 'inv-onhand', tables: ['INV_RESERVATIONS'], note: 'The receipt is reserved to the sales order line — nobody else can take it.', errs: ['Reservation lost after a direct PO change'] },
        { id: 'ship', lane: 'Shipping', col: 6, label: 'Pick & ship', lesson: 'sco-fulfillment', tables: ['WSH_DELIVERY_DETAILS'], note: 'The line moves from awaiting supply to awaiting shipping.' },
        { id: 'ar', lane: 'Receivables', col: 7, label: 'Customer invoice', lesson: 'sco-fulfillment', jobs: ['Import AutoInvoice'], note: 'Invoiced as usual.' }
    ],
    edges: [['so', 'buy'], ['buy', 'req'], ['req', 'po'], ['po', 'rcv'], ['rcv', 'res'], ['res', 'ship'], ['ship', 'ar']]
});

ACADEMY.map({
    id: 'integ', title: 'Hub / 3PL integration loop',
    blurb: 'The loop every external warehouse or hub runs with Fusion: instructions out, confirmations in, errors owned, stock reconciled. Record your own systems (Hub2U, IIP, 3PL) on Your landscape.',
    lanes: ['Fusion', 'Middleware (hub)', '3PL / WMS', 'Control'],
    steps: [
        { id: 'out', lane: 'Fusion', col: 0, label: 'Instructions out', lesson: 'inv-integration', tables: ['RCV_SHIPMENT_LINES', 'WSH_DELIVERY_DETAILS'], note: 'Expected receipts (PO schedules, ASNs, transfers) and released shipment lines.' },
        { id: 'map1', lane: 'Middleware (hub)', col: 1, label: 'Map & send', lesson: 'inv-integration', note: 'Codes mapped once (UOM, subinventory, lot, organization).' },
        { id: 'exec', lane: '3PL / WMS', col: 2, label: 'Receive, pick, ship', lesson: 'inv-integration', note: 'Physical work in the external warehouse.' },
        { id: 'conf', lane: '3PL / WMS', col: 3, label: 'Confirmations', lesson: 'inv-integration', note: 'Receipts, ship confirmations, adjustments, status changes.' },
        { id: 'map2', lane: 'Middleware (hub)', col: 4, label: 'Unique reference', lesson: 'inv-txns', note: 'Every message carries an id Fusion stores — resends never duplicate.', errs: ['Duplicate after a timeout'] },
        { id: 'in', lane: 'Fusion', col: 5, label: 'REST / interface', lesson: 'inv-txns', tables: ['INV_TRANSACTIONS_INTERFACE', 'RCV_TRANSACTIONS_INTERFACE'], note: 'Staged transactions and receipts; bulk through FBDI.', errs: ['Rejected by REST (4xx)', 'Interface rows in error'] },
        { id: 'err', lane: 'Control', col: 5, label: 'Owned error queues', lesson: 'inv-integration', note: 'Manage Pending Transactions, Review Receipts Interface, the dead-letter queue — each with an owner.' },
        { id: 'snap', lane: '3PL / WMS', col: 6, label: 'Stock snapshot', lesson: 'inv-integration', note: 'For reconciliation only — never posted as transactions.' },
        { id: 'recon', lane: 'Control', col: 7, label: 'Daily reconciliation', lesson: 'inv-onhand', tables: ['INV_ONHAND_QUANTITIES_DETAIL'], note: 'Fusion on-hand vs the snapshot by item and subinventory; explain timing, then mapping, then loss.' }
    ],
    edges: [['out', 'map1'], ['map1', 'exec'], ['exec', 'conf'], ['conf', 'map2'], ['map2', 'in'], ['in', 'err'], ['in', 'recon'], ['snap', 'recon'], ['err', 'recon']]
});

ACADEMY.map({
    id: 'close', title: 'Cost period close',
    blurb: 'The order of month-end in Cost Management: clean the interfaces, transfer, cost until nothing is pending, account, reconcile, then close cost and GL.',
    lanes: ['Inventory', 'Receiving', 'Payables', 'Cost Management', 'Subledger & GL'],
    steps: [
        { id: 'i', lane: 'Inventory', col: 0, label: 'Pending transactions', lesson: 'inv-txns', tables: ['INV_TRANSACTIONS_INTERFACE'], note: 'Nothing left waiting or in error.' },
        { id: 'r', lane: 'Receiving', col: 0, label: 'Receipts interface', lesson: 'po-receiving', tables: ['RCV_TRANSACTIONS_INTERFACE'], note: 'All receipts in; interface clean.' },
        { id: 'a', lane: 'Payables', col: 0, label: 'Validate invoices', lesson: 'po-p2i', tables: ['AP_HOLDS_ALL'], note: 'Invoices validated; holds reviewed.' },
        { id: 't', lane: 'Cost Management', col: 1, label: 'Transfers to costing', lesson: 'cst-flow', jobs: ['Transfer Transactions from Receiving to Costing', 'Transfer Transactions from Inventory to Costing', 'Transfer Costs to Cost Management'], note: 'Bring everything of the period into costing.' },
        { id: 'p', lane: 'Cost Management', col: 2, label: 'Cost until done', lesson: 'cst-flow', jobs: ['Create Receipt Accounting Distributions', 'Create Cost Accounting Distributions'], note: 'Run until nothing is pending.' },
        { id: 'e', lane: 'Cost Management', col: 3, label: 'Fix errors', lesson: 'cst-distributions', note: 'No cost profile, no cost, closed period — fix and run again.' },
        { id: 'g', lane: 'Cost Management', col: 4, label: 'COGS recognition', lesson: 'cst-distributions', jobs: ['Collect Revenue Recognition Information'], note: 'COGS follows the revenue recognised in Receivables.' },
        { id: 'c', lane: 'Subledger & GL', col: 5, label: 'Create Accounting', lesson: 'cst-distributions', jobs: ['Create Accounting'], note: 'Final, transferred and posted.' },
        { id: 'k', lane: 'Subledger & GL', col: 6, label: 'Reconcile', lesson: 'cst-valuation', note: 'Accrual balances and inventory valuation against GL.' },
        { id: 'x', lane: 'Cost Management', col: 7, label: 'Close cost period', lesson: 'cst-valuation', note: 'Per cost organization and cost book.' },
        { id: 'l', lane: 'Subledger & GL', col: 8, label: 'Close GL period', lesson: 'cst-valuation', note: 'Last — after costing is closed.' }
    ],
    edges: [['i', 't'], ['r', 't'], ['a', 't'], ['t', 'p'], ['p', 'e'], ['e', 'g'], ['g', 'c'], ['c', 'k'], ['k', 'x'], ['x', 'l']]
});

// ── learning paths by role ──
ACADEMY.path({ id: 'steward', role: 'Product data', title: 'Product data steward', blurb: 'Govern the item master: model, creation, catalogs, attributes, rules and requests.', lessons: ['pdh-model', 'pdh-items', 'pdh-catalogs', 'pdh-attributes', 'pdh-rules', 'pdh-nir', 'inv-structure'] });
ACADEMY.path({ id: 'invctl', role: 'Warehouse', title: 'Inventory controller', blurb: 'Structure, stock, transactions, counting and the transfers that move stock between sites.', lessons: ['pdh-model', 'inv-structure', 'inv-onhand', 'inv-txns', 'inv-counting', 'sco-transfers', 'inv-integration'] });
ACADEMY.path({ id: 'buyer', role: 'Procurement', title: 'Buyer and receiving lead', blurb: 'From supplier to stock: suppliers, requisitions, orders, receiving and the invoice match.', lessons: ['po-suppliers', 'po-requisitions', 'pdh-catalogs', 'po-orders', 'po-receiving', 'po-p2i', 'sco-fulfillment'] });
ACADEMY.path({ id: 'cost', role: 'Finance', title: 'Cost accountant', blurb: 'Cost setup, the costing pipeline, distributions, valuation, close — and intercompany.', lessons: ['inv-txns', 'cst-foundations', 'cst-flow', 'po-p2i', 'cst-distributions', 'cst-valuation', 'scfo-accounting'] });
ACADEMY.path({ id: 'integ', role: 'Integration', title: 'Integration analyst', blurb: 'Hub2U, IIP, 3PL and downstream flows: channels, idempotency, error queues and reconciliation.', lessons: ['pdh-items', 'inv-txns', 'po-receiving', 'inv-integration', 'cst-flow', 'sco-exceptions'] });
ACADEMY.path({ id: 'impl', role: 'Implementation', title: 'SCM implementer — the essentials', blurb: 'The one-week route through the six lines for a new consultant.', lessons: ['pdh-model', 'inv-structure', 'po-orders', 'po-receiving', 'cst-foundations', 'cst-flow', 'sco-foundations', 'sco-transfers', 'scfo-concepts', 'scfo-setup'] });
