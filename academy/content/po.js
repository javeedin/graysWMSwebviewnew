/* Fusion Academy · Course 3 — Procurement / Purchasing (field reference in content/pdh.js). */
ACADEMY.course({
    id: 'po', order: 3, code: 'PO', tone: 'po', short: 'Procurement',
    title: 'Procurement & Purchasing',
    blurb: 'Suppliers, requisitions, purchase orders and agreements, receiving and returns — and the procure-to-inventory flow with its exceptions, from ASN to invoice match.',
    intro: 'Procurement starts the physical flow: what you order, from whom, at what price, delivered where. Its documents carry the data that Receiving, Inventory, Costing and Payables reuse — a wrong site assignment, match level or destination on the purchase order becomes a blocked receipt or an invoice on hold weeks later. This line follows the document from supplier to stock.',
    audience: ['Buyers, procurement managers and receiving clerks', 'Accounts payable and accrual accountants', 'Implementation consultants and integration analysts'],
    outcomes: ['Set up suppliers with sites and site assignments that every business unit can use', 'Run requisitions through approval to purchase orders, including internal material transfers', 'Choose document types, line types, match approval levels and destinations correctly', 'Receive, inspect, deliver, correct and return — and clear the receiving interface', 'Trace a purchase order to stock, cost and invoice, and resolve the exceptions on the way'],
    prereq: 'Product Data Hub — items and catalogs; Inventory — organizations and subinventories.',
    lessons: [
        {
            id: 'po-suppliers', title: 'Suppliers, sites and site assignments', short: 'Suppliers', level: 1, mins: 25,
            goal: 'Set up a supplier that every business unit can order from and pay — profile, addresses, sites, site assignments, contacts and bank accounts — and load suppliers in bulk.',
            story: 'A new packaging supplier is "set up" by Friday, yet on Monday the buyer in another business unit cannot select it, and on month-end Payables cannot pay it. The supplier exists; its site was never assigned to the business units that use it.',
            body: `## The supplier model
| Level | Holds | Table |
|---|---|---|
| Supplier | Name, number, type, tax registration, classifications | {{t:POZ_SUPPLIERS}} (party in {{t:HZ_PARTIES}}) |
| Address | Physical addresses and their purposes (ordering, remit-to, RFQ) | supplier addresses |
| Site | A supplier address used by **one procurement business unit**, with purposes: purchasing, pay, procurement card | {{t:POZ_SUPPLIER_SITES_ALL_M}} |
| Site assignment | Which **client business units** may use the site — to order for and to invoice and pay | {{t:POZ_SITE_ASSIGNMENTS_ALL_M}} |
| Contacts | People at the supplier, with portal user accounts if needed | supplier contacts |
| Bank accounts | Where payments go, owned by the supplier (or a site) | {{t:IBY_EXT_BANK_ACCOUNTS}} |

> [!KEY] A site belongs to a **procurement** business unit; a **site assignment** lets a **client** (requisitioning / invoicing) business unit use it. Missing assignments are the most common reason a supplier "cannot be selected".

## Business units in procurement
- The **procurement business unit** negotiates and places orders; supplier sites belong to it.
- The **requisitioning business unit** raises requisitions and receives the goods.
- The **sold-to legal entity** is legally responsible for the order; the **bill-to business unit** processes and pays the invoice.
One procurement business unit can serve several requisitioning business units (a shared-service model), set up with the procurement business function and its service providers.

## Getting suppliers in
- Manually in the Suppliers work area, or through **supplier registration** (prospects fill in their own data in the portal, then approval).
- In bulk with the supplier FBDI templates, in this order: {{fbdi:SupplierImportTemplate}} → {{fbdi:SupplierAddressImportTemplate}} → {{fbdi:SupplierSiteImportTemplate}} → {{fbdi:SupplierSiteAssignmentImportTemplate}} → {{fbdi:SupplierContactImportTemplate}} → {{fbdi:SupplierBankAccountImportTemplate}}. Each has its own import process ({{job:Import Suppliers}}, {{job:Import Supplier Sites}} …) and report.
- One by one through REST {{rest:suppliers}} with addresses, sites and contacts as child collections.`,
            setup: [['Configure Procurement Business Function', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Procurement BU options, service-provider relationships.'], ['Specify Supplier Numbering', 'Setup and Maintenance › Procurement › Suppliers', 'Next supplier number.'], ['Manage Procurement Agents', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Buyers and what they may do per procurement BU.']],
            work: [['Manage Suppliers', 'Navigator › Procurement › Suppliers', 'Create and edit suppliers, sites, assignments, contacts, bank accounts.']],
            tables: [['POZ_SUPPLIERS', 'Suppliers (SEGMENT1 = supplier number, PARTY_ID → HZ_PARTIES)'], ['HZ_PARTIES', 'The supplier\'s party: name and registry'], ['POZ_SUPPLIER_SITES_ALL_M', 'Supplier sites per procurement BU (PRC_BU_ID) and their purposes'], ['POZ_SITE_ASSIGNMENTS_ALL_M', 'Which client BUs may use a site'], ['IBY_EXT_BANK_ACCOUNTS', 'Supplier bank accounts (Payments)'], ['POZ_SUPPLIERS_INT', 'Supplier import interface']],
            jobs: [['Import Suppliers', 'Imports supplier profiles from the interface; then addresses, sites, assignments, contacts in that order']],
            fbdi: ['SupplierImportTemplate', 'SupplierAddressImportTemplate', 'SupplierSiteImportTemplate', 'SupplierSiteAssignmentImportTemplate', 'SupplierContactImportTemplate', 'SupplierBankAccountImportTemplate'], rest: ['suppliers'],
            labs: [
                { title: 'Suppliers and sites per procurement business unit', why: 'How suppliers are spread over the procurement BUs.', sql: "SELECT bu.bu_name AS procurement_bu, COUNT(DISTINCT ss.vendor_id) AS suppliers, COUNT(*) AS sites\nFROM   fusion.poz_supplier_sites_all_m ss\nLEFT JOIN fusion.fun_all_business_units_v bu ON bu.bu_id = ss.prc_bu_id\nGROUP BY bu.bu_name\nORDER BY sites DESC" },
                { title: 'One supplier: sites and who may use them', why: 'A supplier\'s sites, their purposes and their client BU assignments.', params: [{ n: 'P_SUPPLIER', l: 'Supplier name (use % as wildcard)', d: '%', ph: 'e.g. %PACK%' }], sql: "SELECT hp.party_name AS supplier, s.segment1 AS supplier_number, ss.vendor_site_code AS site,\n       ss.purchasing_site_flag, ss.pay_site_flag, ss.inactive_date AS site_inactive,\n       bu.bu_name AS client_bu, sa.inactive_date AS assignment_inactive\nFROM   fusion.poz_suppliers s\nJOIN   fusion.hz_parties hp ON hp.party_id = s.party_id\nLEFT JOIN fusion.poz_supplier_sites_all_m ss ON ss.vendor_id = s.vendor_id\nLEFT JOIN fusion.poz_site_assignments_all_m sa ON sa.vendor_site_id = ss.vendor_site_id\nLEFT JOIN fusion.fun_all_business_units_v bu ON bu.bu_id = sa.bu_id\nWHERE  UPPER(hp.party_name) LIKE UPPER({{P_SUPPLIER}})\nAND    ROWNUM <= 300\nORDER BY 1, 3", read: 'A site with no client BU row cannot be used for ordering or invoicing anywhere. A client BU missing from the list is why that BU cannot pick the supplier.' },
                { title: 'Supplier import results', why: 'Rows in the supplier interface by import status.', sql: "SELECT import_status, COUNT(*) AS row_count, MAX(creation_date) AS last_loaded\nFROM   fusion.poz_suppliers_int\nGROUP BY import_status\nORDER BY last_loaded DESC" }
            ],
            pitfalls: [
                { s: 'The buyer cannot select the supplier site on a purchase order (or Payables on an invoice).', c: 'The site is not assigned to that client business unit, the assignment is inactive, or the site is not a purchasing (or pay) site.', f: 'Add or re-activate the site assignment for the business unit; set the site purposes. Check with the lab "one supplier".' },
                { s: 'Supplier import rejects sites or assignments.', c: 'Loaded out of order (sites before suppliers, assignments before sites), or names that do not match exactly (supplier name, site code, BU name).', f: 'Load in the order supplier → address → site → assignment → contact → bank account; read each import\'s report; use exact names.' },
                { s: 'The same supplier exists twice.', c: 'Created under two spellings, or by registration and by import.', f: 'Search by tax registration and bank account before creating; merge duplicates (supplier merge) or inactivate one and move open documents.' }
            ],
            quiz: [
                { q: 'A supplier site belongs to…', o: ['a requisitioning business unit', 'a procurement business unit', 'a legal entity', 'an inventory organization'], a: 1, why: 'Sites are created in a procurement BU; assignments open them to client BUs.' },
                { q: 'What lets another business unit order from and pay a supplier site?', o: ['A second supplier', 'A site assignment for that business unit', 'A new address', 'A bank account'], a: 1, why: 'The site assignment grants the client BU use of the site.' },
                { q: 'In what order should supplier FBDI templates be loaded?', o: ['Any order', 'Bank accounts first', 'Suppliers → addresses → sites → site assignments → contacts → bank accounts', 'Sites → suppliers'], a: 2, why: 'Each level needs the previous one to exist.' },
                { q: 'Which business unit processes and pays the supplier invoice?', o: ['Procurement BU', 'Bill-to BU', 'Requisitioning BU', 'Sold-to legal entity'], a: 1, why: 'The bill-to business unit owns the invoice in Payables.' }
            ],
            cards: [['Supplier site', 'A supplier address used by one procurement BU, with purposes (purchasing, pay, procurement card).'], ['Site assignment', 'Gives a client BU use of a site for ordering and invoicing.'], ['Procurement vs requisitioning BU', 'Procurement BU places orders; requisitioning BU requests and receives.'], ['Supplier load order', 'Supplier → address → site → assignment → contact → bank account.']],
            links: ['po-orders']
        },
        {
            id: 'po-requisitions', title: 'Requisitions and their path to an order', short: 'Requisitions', level: 1, mins: 25,
            goal: 'Follow a requisition from request to purchase order or transfer order — approvals, buyer assignment, automatic order creation and internal material transfers.',
            story: 'The maintenance team asks for 40 filters every month and complains it takes a week. Approval takes an hour; the week is spent waiting for a buyer to convert the line. An agreement with automatic order creation turns it into a same-day order.',
            body: `## Where requisitions come from
- **Self Service Procurement**: requesters shop catalog items, punch-out catalogs, smart forms and non-catalog requests.
- **Requisition import** ({{fbdi:RequisitionImportTemplate}} → {{job:Import Requisitions}}) and REST {{rest:purchaseRequisitions}}: from planning, min-max replenishment or other systems.

Each requisition line has a destination — **Expense** (charged to an account) or **Inventory** (delivered to an organization and subinventory) — a deliver-to location, a need-by date, and distributions with a charge account built by the account rules (often from the requester's default expense account).

## Approval
Requisition approval rules decide who approves: by amount, category, cost centre, project or requester hierarchy. Approval runs in the approval engine; the requester and administrators can see the current approvers and history on the requisition.

## From requisition to order
| Path | When |
|---|---|
| Buyer processes it | The line goes to a buyer (buyer assignment rules by category, BU …); the buyer adds it to a purchase order in **Process Requisitions** |
| Automatic order | The line has a source agreement that allows automatic order creation (and optionally automatic submission) |
| Negotiation | The buyer starts a sourcing negotiation from the line |
| Internal material transfer | The line is sourced from another inventory organization: no purchase order — **Supply Chain Orchestration** creates a **transfer order** |

> [!KEY] The internal material transfer is an interchange to the Supply Chain Orchestration line: the requisition is the demand, the transfer order the supply, Shipping and Receiving execute it.

## Status to watch
A requisition is Incomplete, Pending approval, Approved, Rejected, Withdrawn or Canceled; each **line** then says whether it is waiting for a buyer, on a purchase order, or in a transfer.`,
            setup: [['Manage Requisition Approvals', 'Setup and Maintenance › Procurement › Approval Management', 'Approval rules for requisitions.'], ['Configure Requisitioning Business Function', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Requisitioning options per BU (default procurement BU, automatic order creation …).'], ['Manage Procurement Agents', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Buyers and their access.']],
            work: [['Purchase Requisitions', 'Navigator › Procurement › Purchase Requisitions', 'Shop, request, follow approval and lines.'], ['Process Requisitions', 'Purchase Orders › Tasks › Process Requisitions', 'Buyers turn requisition lines into orders.']],
            tables: [['POR_REQUISITION_HEADERS_ALL', 'Requisition headers (number, status)'], ['POR_REQUISITION_LINES_ALL', 'Requisition lines (item, quantity, destination, line status)'], ['POR_REQ_DISTRIBUTIONS_ALL', 'Charge accounts and projects of the lines'], ['POR_REQ_HEADERS_INTERFACE_ALL', 'Requisition import interface']],
            jobs: [['Import Requisitions', 'Imports requisitions from the interface (FBDI, planning, min-max)']],
            fbdi: ['RequisitionImportTemplate'], rest: ['purchaseRequisitions'],
            labs: [
                { title: 'Requisitions of the last 30 days by status', why: 'How many requisitions sit in each status.', sql: "SELECT h.document_status, COUNT(*) AS requisitions, MIN(h.creation_date) AS oldest\nFROM   fusion.por_requisition_headers_all h\nWHERE  h.creation_date >= SYSDATE - 30\nGROUP BY h.document_status\nORDER BY requisitions DESC", read: 'Old requisitions pending approval point to an approval rule or an absent approver.' },
                { title: 'Requisition lines by status and destination', why: 'Where lines wait: for a buyer, on an order, in a transfer.', sql: "SELECT l.line_status, l.destination_type_code, COUNT(*) AS lines, MIN(l.creation_date) AS oldest\nFROM   fusion.por_requisition_lines_all l\nWHERE  l.creation_date >= SYSDATE - 60\nGROUP BY l.line_status, l.destination_type_code\nORDER BY lines DESC" },
                { title: 'One requisition and its lines', why: 'Every line of a requisition with its status.', params: [{ n: 'P_REQ', l: 'Requisition number', d: '', ph: 'e.g. 102345' }], sql: "SELECT h.requisition_number, h.document_status, l.line_number, l.item_description, l.quantity, l.unit_price,\n       l.line_status, l.destination_type_code, l.need_by_date\nFROM   fusion.por_requisition_headers_all h\nJOIN   fusion.por_requisition_lines_all l ON l.requisition_header_id = h.requisition_header_id\nWHERE  h.requisition_number = {{P_REQ}}\nORDER BY l.line_number" }
            ],
            pitfalls: [
                { s: 'The requisition stays in Pending approval.', c: 'The approver is absent or inactive, or the rules route to an empty group or a missing manager.', f: 'Open the requisition\'s approvals to see who has it; an administrator can reassign or reroute. Fix the rule or the hierarchy behind it.' },
                { s: 'Approved lines never become purchase orders.', c: 'No buyer was assigned, or the line has no source agreement allowing automatic orders.', f: 'Check buyer assignment and the Process Requisitions queue; for repeat items, set up an agreement with automatic order creation.' },
                { s: 'The charge account cannot be built.', c: 'The requester has no default expense account on their assignment, or the account rules give an invalid combination.', f: 'Set the default expense account in the requester\'s HR assignment, or correct the account rules; then resubmit.' },
                { s: 'An internal transfer requisition creates no transfer order.', c: 'No shipping network between the organizations, the item is not set up in the source, or the supply request is in error in Supply Chain Orchestration.', f: 'Check interorganization parameters and the item in the source organization; look for the supply in Supply Chain Orchestration and fix its exception.' }
            ],
            quiz: [
                { q: 'A requisition line sourced from another inventory organization becomes…', o: ['a purchase order', 'a transfer order through Supply Chain Orchestration', 'a miscellaneous transaction', 'a sales order'], a: 1, why: 'Internal material transfers are fulfilled by transfer orders created by Supply Chain Orchestration.' },
                { q: 'Which turns an approved requisition line into an order with no buyer action?', o: ['A source agreement allowing automatic order creation', 'A requisition approval rule', 'A punch-out catalog', 'A smart form'], a: 0, why: 'Agreements can be set to create (and submit) orders automatically.' },
                { q: 'Where does a buyer convert requisition lines into orders?', o: ['Manage Requisitions', 'Process Requisitions', 'Manage Suppliers', 'Receipts'], a: 1, why: 'Process Requisitions lists lines waiting for a buyer.' },
                { q: 'Which destination charges the line to an account instead of stock?', o: ['Inventory', 'Expense', 'Drop ship', 'Transfer'], a: 1, why: 'Expense destinations are charged to the distribution account.' }
            ],
            cards: [['Internal material transfer', 'A requisition sourced from another inventory organization — fulfilled by a transfer order, not a PO.'], ['Process Requisitions', 'The buyer queue that turns requisition lines into purchase orders.'], ['Automatic order creation', 'An agreement setting that converts matching requisition lines into orders without a buyer.'], ['Requisition destinations', 'Expense (charged to an account) or Inventory (delivered to stock).']],
            links: ['pdh-catalogs', 'sco-foundations', 'po-orders']
        },
        {
            id: 'po-orders', title: 'Purchase orders and agreements', short: 'Purchase orders', level: 2, mins: 35,
            goal: 'Structure a purchase order correctly — document type, line type, schedules, distributions, match approval level, destination — and manage its life through approval, change orders and closure.',
            story: 'The same pallet of detergent can be bought on a standard order, released from a blanket agreement, or ordered under a contract agreement. Pick the wrong one and the buyer re-types prices every week; pick the wrong match level and Payables holds every invoice until someone receives.',
            body: `## Document types
| Type | What it is | Typical use |
|---|---|---|
| Standard purchase order | Lines with quantities, prices and delivery schedules | One-off and most day-to-day buying |
| Blanket purchase agreement | Agreed prices per item or category over a period; orders are released against it | Repeat items at negotiated prices |
| Contract purchase agreement | Agreed terms with a supplier, no lines; standard orders refer to it | Services and frameworks |

## Structure of a purchase order
Header → lines → schedules → distributions:
- **Header** — supplier and site, procurement BU, sold-to legal entity, bill-to BU, buyer, currency, payment terms, document style.
- **Line** — line type (quantity-based goods, amount-based or fixed-price services), item or description, category, UOM, price. Table {{t:PO_LINES_ALL}}.
- **Schedule** — where and when: ship-to organization and location, quantity, need-by date, the **match approval level** and invoice match option, receipt and invoice close tolerances, destination type. Table {{t:PO_LINE_LOCATIONS_ALL}}.
- **Distribution** — the accounting: charge, accrual and variance accounts, project, deliver-to subinventory. Table {{t:PO_DISTRIBUTIONS_ALL}}.

## Match approval level
| Level | Invoice is checked against | Use when |
|---|---|---|
| 2-way | Purchase order (quantity and price) | Services, low risk |
| 3-way | Purchase order **and receipt** | Goods — pay only what arrived |
| 4-way | Purchase order, receipt **and inspection / acceptance** | Inspected goods |

The invoice match option says whether invoices match the **order** or the **receipt** (receipt matching is common when the receipt carries the price and exchange rate of the day).

> [!WARN] With 3-way matching, an invoice entered before the goods are received goes on a quantity-received hold. That is the control working, not a fault.

## Life of an order
Incomplete → Pending approval → **Open** → partly received / billed → Closed for receiving / Closed for invoicing → **Closed** → Finally closed. An order can also be put on hold or canceled. After approval, a change (quantity, price, date, a new line) is a **change order**: a new revision that goes through approval and is communicated to the supplier again.

## Accrual at receipt
Lines with an inventory destination are always accrued at receipt (receipt accounting); for expense lines the business unit chooses to accrue at receipt or at period end. The accrual is what makes "received but not invoiced" visible in the balance sheet — Course 4 and the last station of this line.`,
            setup: [['Manage Purchasing Document Styles', 'Setup and Maintenance › Procurement › Purchasing', 'Which features each document style shows.'], ['Manage Purchasing Line Types', 'Setup and Maintenance › Procurement › Purchasing', 'Goods, services, amount-based lines.'], ['Manage Purchasing Document Approvals', 'Setup and Maintenance › Procurement › Approval Management', 'Approval rules for orders and agreements.'], ['Manage Common Options for Payables and Procurement', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Accrual option for expense items (at receipt or period end), matching defaults.']],
            work: [['Purchase Orders', 'Navigator › Procurement › Purchase Orders', 'Create, change, cancel, close orders and agreements.']],
            tables: [['PO_HEADERS_ALL', 'Orders and agreements (SEGMENT1 = number, TYPE_LOOKUP_CODE, DOCUMENT_STATUS)'], ['PO_LINES_ALL', 'Lines (item, quantity, price; FROM_HEADER_ID = source agreement)'], ['PO_LINE_LOCATIONS_ALL', 'Schedules (ship-to, need-by, quantities received and billed, match flags)'], ['PO_DISTRIBUTIONS_ALL', 'Distributions (accounts, destination subinventory, project)'], ['PO_AGENTS', 'Buyers (procurement agents)'], ['PO_LINE_TYPES_B', 'Line types'], ['PO_DOC_STYLE_HEADERS', 'Document styles']],
            jobs: [['Import Orders', 'Imports purchase orders from the interface (FBDI)'], ['Import Blanket Agreements', 'Imports blanket purchase agreements']],
            fbdi: ['POPurchaseOrderImportTemplate', 'POBlanketPurchaseAgreementImportTemplate', 'POContractPurchaseAgreementImportTemplate'], rest: ['draftPurchaseOrders', 'purchaseOrders'],
            labs: [
                { title: 'Documents of the last 90 days by type and status', why: 'How orders and agreements are spread over the statuses.', sql: "SELECT ph.type_lookup_code, ph.document_status, COUNT(*) AS documents\nFROM   fusion.po_headers_all ph\nWHERE  ph.creation_date >= SYSDATE - 90\nGROUP BY ph.type_lookup_code, ph.document_status\nORDER BY documents DESC" },
                { title: 'Late deliveries: schedules past need-by and not fully received', why: 'Open schedules whose need-by date has passed.', sql: "SELECT ph.segment1 AS po_number, pl.line_num, hp.party_name AS supplier, pll.need_by_date,\n       pll.quantity, NVL(pll.quantity_received, 0) AS received, pll.quantity - NVL(pll.quantity_received, 0) AS open_qty\nFROM   fusion.po_line_locations_all pll\nJOIN   fusion.po_lines_all pl ON pl.po_line_id = pll.po_line_id\nJOIN   fusion.po_headers_all ph ON ph.po_header_id = pl.po_header_id\nLEFT JOIN fusion.poz_suppliers s ON s.vendor_id = ph.vendor_id\nLEFT JOIN fusion.hz_parties hp ON hp.party_id = s.party_id\nWHERE  pll.need_by_date < SYSDATE\nAND    NVL(pll.quantity_received, 0) < pll.quantity\nAND    ph.document_status NOT IN ('CLOSED', 'FINALLY CLOSED', 'CANCELED', 'INCOMPLETE')\nAND    ROWNUM <= 500\nORDER BY pll.need_by_date", read: 'This is the expediting list. Sort by supplier to call each supplier once.' },
                { title: 'Match approval levels in use', why: '2-, 3- and 4-way matching on the schedules of the last 180 days.', sql: "SELECT CASE WHEN pll.inspection_required_flag = 'Y' THEN '4-way'\n            WHEN pll.receipt_required_flag = 'Y' THEN '3-way' ELSE '2-way' END AS match_level,\n       pll.match_option, COUNT(*) AS schedules\nFROM   fusion.po_line_locations_all pll\nWHERE  pll.creation_date >= SYSDATE - 180\nGROUP BY CASE WHEN pll.inspection_required_flag = 'Y' THEN '4-way'\n            WHEN pll.receipt_required_flag = 'Y' THEN '3-way' ELSE '2-way' END, pll.match_option\nORDER BY schedules DESC", read: 'Goods on 2-way matching are paid whether they arrived or not — worth a question.' },
                { title: 'One purchase order, all four levels', why: 'Header, lines, schedules and distributions of one order.', params: [{ n: 'P_PO', l: 'PO number', d: '', ph: 'e.g. 10023456' }], sql: "SELECT ph.segment1 AS po_number, ph.document_status, pl.line_num, pl.item_description, pl.quantity AS line_qty, pl.unit_price,\n       pll.line_location_id, pll.need_by_date, pll.quantity_received, pll.quantity_billed,\n       pd.po_distribution_id, pd.destination_type_code, pd.destination_subinventory, pd.code_combination_id\nFROM   fusion.po_headers_all ph\nJOIN   fusion.po_lines_all pl ON pl.po_header_id = ph.po_header_id\nLEFT JOIN fusion.po_line_locations_all pll ON pll.po_line_id = pl.po_line_id\nLEFT JOIN fusion.po_distributions_all pd ON pd.line_location_id = pll.line_location_id\nWHERE  ph.segment1 = {{P_PO}}\nORDER BY pl.line_num" }
            ],
            pitfalls: [
                { s: 'The order stays in Pending approval.', c: 'An approver is missing or absent, the rules route nowhere, or a funds check failed (budgetary control).', f: 'See the approvers on the order; reassign through the administrator; fix the rule; resolve the funds check.' },
                { s: 'Receiving cannot find the order.', c: 'It is not approved, it is closed for receiving or finally closed, it is on hold, or it is for another ship-to organization.', f: 'Check the status and the schedule\'s ship-to organization; reopen or change the order with a change order if it should still be received.' },
                { s: 'Every invoice of a supplier goes on hold until goods are received.', c: '3-way matching: the invoice was entered before the receipt.', f: 'Receive the goods (or correct the receipt); Payables validation releases the hold. Do not drop to 2-way to avoid holds on goods.' },
                { s: 'A price change after approval did not reach the receipt cost.', c: 'Goods received before the change order are costed at the old price; the invoice difference becomes an invoice price variance.', f: 'Change prices before receipt where possible; for later changes expect the variance (Cost Management transfers it).' }
            ],
            quiz: [
                { q: 'With 3-way matching, the invoice is checked against…', o: ['the order only', 'the order and the receipt', 'the order, receipt and inspection', 'the requisition'], a: 1, why: '3-way = order + receipt.' },
                { q: 'Which table holds the need-by date and the quantities received and billed?', o: ['PO_HEADERS_ALL', 'PO_LINES_ALL', 'PO_LINE_LOCATIONS_ALL', 'PO_DISTRIBUTIONS_ALL'], a: 2, why: 'Schedules (line locations) carry where, when and how much is received and billed.' },
                { q: 'You buy the same items every week at negotiated prices. Which document saves the buyer the most work?', o: ['Contract purchase agreement', 'Blanket purchase agreement with releases (or automatic orders)', 'Standard order each week, typing prices', 'A requisition only'], a: 1, why: 'A blanket agreement holds the item prices; releases and automatic orders reuse them.' },
                { q: 'Changing the quantity of an approved order creates…', o: ['a new order', 'a change order (new revision) that is approved and sent again', 'nothing — it saves at once', 'a requisition'], a: 1, why: 'Changes after approval are change orders.' },
                { q: 'Inventory-destination lines are accrued…', o: ['at period end', 'at receipt', 'at invoice', 'at payment'], a: 1, why: 'Inventory receipts are always accrued at receipt.' }
            ],
            cards: [['PO structure', 'Header → lines → schedules (line locations) → distributions.'], ['2-, 3-, 4-way match', 'Order · + receipt · + inspection.'], ['Blanket purchase agreement', 'Agreed prices per item/category; orders are released against it.'], ['Change order', 'A new revision of an approved order, approved and sent again.'], ['Accrual at receipt', 'Inventory lines always; expense lines by the BU\'s choice (at receipt or period end).']],
            links: ['po-suppliers', 'po-receiving']
        },
        {
            id: 'po-receiving', title: 'Receiving, inspection and returns', short: 'Receiving & returns', level: 2, mins: 35,
            goal: 'Receive against orders and ASNs with the right routing, inspect, deliver to stock, correct mistakes, return to suppliers — and clear the receiving interface.',
            story: 'A truck arrives with 3 pallets more than ordered, 20 damaged cases and an ASN that lists the wrong lot. The receiving clerk has five minutes per pallet. Tolerances, routing and the right transaction for each situation decide whether stock is right tonight.',
            body: `## Routing: how many steps
| Routing | Steps | Use |
|---|---|---|
| Direct delivery | Receive and deliver in one | Simple, trusted goods |
| Standard receipt | Receive, then deliver (put away) | Most warehouses: goods sit in receiving until put away |
| Inspection required | Receive, inspect (accept / reject), then deliver | Quality-controlled goods (4-way matching) |

The routing comes from the purchase order schedule, defaulted from the item, the supplier or the organization's receiving parameters.

## Receiving parameters
{{task:Manage Receiving Parameters}} per organization ({{t:RCV_PARAMETERS}}): receipt numbering; over-receipt tolerance and what happens beyond it (reject, warn); early and late receipt days; whether substitute and unordered receipts are allowed; ASN control; whether routing can be overridden.

## Receiving transactions
Every step is a row in {{t:RCV_TRANSACTIONS}}, linked to the previous one by its parent transaction:

| Transaction | What it does |
|---|---|
| RECEIVE | Goods arrive; they sit in receiving |
| ACCEPT / REJECT | Inspection result |
| TRANSFER | Moves goods within receiving |
| DELIVER | Puts goods into the destination: inventory (creates an inventory transaction) or expense |
| CORRECT | Fixes a quantity entered wrongly (plus or minus) |
| RETURN TO SUPPLIER | Sends goods back (from receiving or from stock) |
| RETURN TO RECEIVING | Takes goods back from stock into receiving |

Receipts and expected shipments (ASNs) are headers and lines in {{t:RCV_SHIPMENT_HEADERS}} and {{t:RCV_SHIPMENT_LINES}}.

> [!KEY] The DELIVER of an inventory-destination line is the interchange to Inventory: it creates the inventory transaction (INV_MATERIAL_TXNS with the receiving transaction id) and the on-hand.

## ASNs
Suppliers send advance shipment notices through the portal, EDI or REST. An ASN creates expected shipment lines; receiving against it is faster and carries the supplier's lots and quantities. ASN control decides whether receiving without an ASN is allowed.

## Corrections versus returns
Use **Correct** when the quantity was typed wrongly; use **Return** when goods physically go back. A return to supplier can create a **debit memo** in Payables when the supplier site is set to do so.

## The receiving interface
Receipts from mobile devices, 3PLs ({{rest:receivingReceiptRequests}}, {{fbdi:ReceivingReceiptImportTemplate}}) go through {{t:RCV_HEADERS_INTERFACE}} and {{t:RCV_TRANSACTIONS_INTERFACE}}. Failed rows are fixed and resubmitted in **Review Receipts Interface**.

## Receipt accounting in one line
Receive: debit receiving inspection, credit the accrual (uninvoiced receipts). Deliver: debit inventory valuation, credit receiving inspection. Invoice match: debit the accrual, credit the supplier liability. These are created by Cost Management's receipt accounting (Course 4).`,
            setup: [['Manage Receiving Parameters', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Receiving', 'Numbering, tolerances, routing, ASN control per organization.']],
            work: [['Receive Expected Shipments', 'Navigator › Supply Chain Execution › Receipts', 'Receive against orders, ASNs and transfer orders.'], ['Inspect Receipts', 'Receipts › Tasks', 'Accept or reject.'], ['Put Away Receipts', 'Receipts › Tasks', 'Deliver received goods to stock.'], ['Correct Receipts / Return Receipts', 'Receipts › Tasks', 'Fix quantities; return to the supplier.'], ['Review Receipts Interface', 'Receipts › Tasks', 'Fix and resubmit failed interface rows.']],
            tables: [['RCV_SHIPMENT_HEADERS', 'Receipts and ASNs (RECEIPT_NUM)'], ['RCV_SHIPMENT_LINES', 'Receipt and expected shipment lines'], ['RCV_TRANSACTIONS', 'Every receiving step (RECEIVE, DELIVER, CORRECT, RETURN …), linked by PARENT_TRANSACTION_ID'], ['RCV_PARAMETERS', 'Receiving parameters per organization'], ['RCV_HEADERS_INTERFACE', 'Inbound receipt headers'], ['RCV_TRANSACTIONS_INTERFACE', 'Inbound receipt lines and their processing status']],
            fbdi: ['ReceivingReceiptImportTemplate'], rest: ['receivingReceiptRequests'],
            labs: [
                { title: 'Receiving parameters per organization', why: 'The tolerances and controls each organization applies.', kind: 'discover', sql: "SELECT p.organization_code, r.*\nFROM   fusion.rcv_parameters r\nJOIN   fusion.inv_org_parameters p ON p.organization_id = r.organization_id", read: 'Look for the over-receipt tolerance and action, early / late days, and ASN control.' },
                { title: 'Receiving activity of the last 7 days', why: 'Receiving transactions by type and destination.', sql: "SELECT rt.transaction_type, rt.destination_type_code, COUNT(*) AS transactions, SUM(rt.quantity) AS quantity\nFROM   fusion.rcv_transactions rt\nWHERE  rt.transaction_date >= SYSDATE - 7\nGROUP BY rt.transaction_type, rt.destination_type_code\nORDER BY transactions DESC" },
                { title: 'Received but not moved on', why: 'RECEIVE transactions of the last 30 days with no next step (no deliver, accept, reject or transfer).', sql: "SELECT rsh.receipt_num, rt.transaction_id, rt.transaction_date, rt.quantity, rt.po_header_id\nFROM   fusion.rcv_transactions rt\nJOIN   fusion.rcv_shipment_headers rsh ON rsh.shipment_header_id = rt.shipment_header_id\nWHERE  rt.transaction_type = 'RECEIVE'\nAND    rt.transaction_date >= SYSDATE - 30\nAND    NOT EXISTS (SELECT 1 FROM fusion.rcv_transactions d WHERE d.parent_transaction_id = rt.transaction_id\n                   AND d.transaction_type IN ('DELIVER', 'ACCEPT', 'REJECT', 'TRANSFER'))\nORDER BY rt.transaction_date", read: 'With standard routing these goods are on the dock, not on the shelf — and not in on-hand.' },
                { title: 'From receipt to stock', why: 'One receipt\'s receiving steps and the inventory transactions they created.', params: [{ n: 'P_RECEIPT', l: 'Receipt number', d: '', ph: 'e.g. 2045' }], sql: "SELECT rsh.receipt_num, rt.transaction_id, rt.transaction_type, rt.quantity, rt.destination_type_code,\n       mt.transaction_id AS inv_transaction_id, mt.subinventory_code, mt.transaction_quantity\nFROM   fusion.rcv_shipment_headers rsh\nJOIN   fusion.rcv_transactions rt ON rt.shipment_header_id = rsh.shipment_header_id\nLEFT JOIN fusion.inv_material_txns mt ON mt.rcv_transaction_id = rt.transaction_id\nWHERE  rsh.receipt_num = {{P_RECEIPT}}\nORDER BY rt.transaction_id", read: 'Only the DELIVER rows of inventory lines get an inventory transaction.' }
            ],
            pitfalls: [
                { s: 'A receipt stays in Review Receipts Interface.', c: 'The order is closed for receiving or not approved, the quantity exceeds the over-receipt tolerance, the item is not in the organization, lot / serial details are missing, or the UOM has no conversion.', f: 'Read the error per row, fix the cause (or the order), and resubmit. Fix the sender\'s mapping for repeat errors.', sql: "SELECT processing_status_code, transaction_status_code, COUNT(*) AS row_count, MIN(creation_date) AS oldest\nFROM   fusion.rcv_transactions_interface\nWHERE  processing_status_code <> 'COMPLETED' OR transaction_status_code = 'ERROR'\nGROUP BY processing_status_code, transaction_status_code" },
                { s: 'Over-receipt is rejected.', c: 'The quantity is beyond the over-receipt tolerance with action Reject.', f: 'Receive the ordered quantity and return or refuse the rest, or have the buyer increase the order. Change tolerances only as a policy decision.' },
                { s: 'Goods are received but not in on-hand.', c: 'Standard or inspection routing: they are received but not yet inspected or delivered.', f: 'Inspect and put away (deliver). The lab "received but not moved on" lists them.' },
                { s: 'A return to supplier created no debit memo.', c: 'The supplier site does not create debit memos from returns, or Payables has not processed it yet.', f: 'Set the site option for future returns; ask Payables to raise the debit memo for this one.' },
                { s: 'A quantity typed wrongly was "fixed" with a return.', c: 'Return used instead of Correct.', f: 'Use Correct for typing mistakes; returns are for goods that physically go back and affect the supplier.' }
            ],
            quiz: [
                { q: 'With standard routing, when does the stock appear in on-hand?', o: ['At RECEIVE', 'At DELIVER (put away)', 'At invoice', 'At ASN'], a: 1, why: 'Receive puts goods in receiving; deliver puts them in the subinventory and creates the inventory transaction.' },
                { q: 'You typed 120 instead of 102. Which transaction fixes it?', o: ['Return to supplier', 'Correct', 'Miscellaneous issue', 'Transfer'], a: 1, why: 'Correct adjusts a quantity entered wrongly.' },
                { q: 'Which routing goes with 4-way matching?', o: ['Direct delivery', 'Standard receipt', 'Inspection required', 'Any'], a: 2, why: '4-way matching needs the inspection (accept) step.' },
                { q: 'How are receiving steps linked in RCV_TRANSACTIONS?', o: ['By receipt number only', 'By PARENT_TRANSACTION_ID', 'By date', 'They are not linked'], a: 1, why: 'Each step points to its parent (DELIVER → RECEIVE, or DELIVER → ACCEPT → RECEIVE).' },
                { q: 'At receipt of an inventory line, receipt accounting credits…', o: ['the supplier liability', 'the accrual for uninvoiced receipts', 'inventory valuation', 'cash'], a: 1, why: 'Receive: debit receiving inspection, credit the accrual; the invoice later clears the accrual.' }
            ],
            cards: [['Three routings', 'Direct delivery · standard (receive then deliver) · inspection required (receive, inspect, deliver).'], ['DELIVER', 'The receiving step that puts goods into the destination and, for inventory, creates the inventory transaction.'], ['Correct vs return', 'Correct = typing mistake. Return = goods physically go back.'], ['Review Receipts Interface', 'Where failed inbound receipts are fixed and resubmitted.'], ['Receipt accounting', 'Receive: Dr receiving inspection / Cr accrual. Deliver: Dr inventory / Cr receiving inspection.']],
            links: ['inv-txns', 'po-p2i']
        },
        {
            id: 'po-p2i', title: 'Procure-to-inventory: end-to-end and its exceptions', short: 'Procure-to-inventory', level: 3, mins: 40,
            goal: 'Trace a purchase from order to stock, cost and invoice, know who owns each hand-off, and resolve the exceptions that block it — interface errors, holds, uncosted receipts, uncleared accruals.',
            story: 'The auditor picks a purchase order at random and asks: received? in stock? costed? invoiced? paid? accounted? If you can answer in five minutes with evidence, the process works. If it takes two days and four people, this station is for you.',
            body: `## The chain
1. **Requisition** (optional) → approval → buyer or automatic order.
2. **Purchase order** → approval → sent to the supplier.
3. **ASN** (optional) → expected shipment lines.
4. **Receipt** → inspection (optional) → **deliver**.
5. **Inventory transaction** and on-hand (inventory destination).
6. **Receipt accounting**: {{job:Transfer Transactions from Receiving to Costing}} and {{job:Create Receipt Accounting Distributions}} create the accrual entries.
7. **Cost accounting**: {{job:Transfer Transactions from Inventory to Costing}} and {{job:Create Cost Accounting Distributions}} value the stock (Course 4).
8. **Supplier invoice** → matched to the order or the receipt → validation → holds released.
9. **Invoice price variance** and other invoice costs → {{job:Transfer Costs to Cost Management}} → adjust the item cost or post a variance.
10. **Create Accounting** for Payables, receipt accounting and cost accounting → General Ledger.
11. **Payment**.

Follow one of your own orders through it in **Follow a document › Purchase order to stock and cost**.

## Who owns each hand-off
| Hand-off | Typical owner | Where it breaks |
|---|---|---|
| Requisition → order | Buyer | No buyer, no agreement, approval |
| Order → receipt | Receiving | Order closed / on hold, tolerances, interface errors |
| Receipt → stock | Warehouse | Not delivered (put away) |
| Stock → cost | Cost accountant | Not transferred, cost processor errors |
| Order/receipt → invoice | Payables | Holds: quantity received, price, quantity ordered |
| Receipt → accrual cleared | Cost / AP accountant | Received not invoiced, invoiced not received |

## Invoice holds you will meet
- **Quantity received** — 3- or 4-way matching, invoice before receipt (or for more than received). Receive, or correct the invoice.
- **Price** — invoice price beyond the tolerance over the order price. Confirm with the buyer; change the order or the invoice.
- **Quantity ordered** — invoiced more than ordered. Return the extra or change the order.
Payables validation releases a hold automatically once the cause is gone.

## Accrual reconciliation
The accrual account holds **received, not yet invoiced** (and invoiced, not received). At month-end, review old balances: invoices still to come, receipts to correct, or small differences to write off after investigation. A clean accrual is the best proof that procurement, receiving and payables agree.`,
            work: [['Follow a document', 'Fusion Academy › Follow a document', 'Purchase order to stock and cost, live on your pod.'], ['Manage Invoices (holds)', 'Navigator › Payables › Invoices', 'See and release holds.'], ['Receipt Accounting', 'Navigator › Cost Accounting › Receipt Accounting', 'Receipt accounting distributions and accrual review.']],
            tables: [['PO_LINE_LOCATIONS_ALL', 'Quantities ordered, received and billed per schedule'], ['RCV_TRANSACTIONS', 'Receipts, deliveries, corrections, returns'], ['CMR_RCV_EVENTS', 'Receipt accounting events created from receiving transactions'], ['INV_MATERIAL_TXNS', 'Stock movements from deliveries'], ['AP_INVOICE_LINES_ALL', 'Invoice lines matched to orders (PO_HEADER_ID, PO_LINE_ID)'], ['AP_HOLDS_ALL', 'Invoice holds (HOLD_LOOKUP_CODE, released or not)']],
            jobs: [['Transfer Transactions from Receiving to Costing', 'Brings receiving transactions into receipt accounting'], ['Create Receipt Accounting Distributions', 'Creates the accrual distributions of receipts'], ['Transfer Costs to Cost Management', 'Brings invoice price variances and invoice costs to costing'], ['Create Accounting', 'Turns distributions into subledger journal entries (per subledger)']],
            labs: [
                { title: 'Received but not invoiced for 60+ days', why: 'Schedules with more received than billed, untouched for two months — the old part of the accrual.', sql: "SELECT ph.segment1 AS po_number, pl.line_num, pll.quantity_received, NVL(pll.quantity_billed, 0) AS quantity_billed,\n       ROUND((pll.quantity_received - NVL(pll.quantity_billed, 0)) * pl.unit_price, 2) AS uninvoiced_value,\n       pll.last_update_date\nFROM   fusion.po_line_locations_all pll\nJOIN   fusion.po_lines_all pl ON pl.po_line_id = pll.po_line_id\nJOIN   fusion.po_headers_all ph ON ph.po_header_id = pl.po_header_id\nWHERE  NVL(pll.quantity_received, 0) > NVL(pll.quantity_billed, 0)\nAND    pll.last_update_date < SYSDATE - 60\nAND    ROWNUM <= 500\nORDER BY uninvoiced_value DESC", read: 'Values in the purchase order currency. Each line is a question for the supplier (invoice coming?) or for receiving (receipt right?).' },
                { title: 'Open invoice holds by type', why: 'Unreleased holds, how many invoices, and how old.', sql: "SELECT h.hold_lookup_code, COUNT(DISTINCT h.invoice_id) AS invoices, MIN(h.creation_date) AS oldest\nFROM   fusion.ap_holds_all h\nWHERE  h.release_lookup_code IS NULL\nGROUP BY h.hold_lookup_code\nORDER BY invoices DESC" },
                { title: 'Receipts not yet in receipt accounting', why: 'Receiving transactions of the last 7 days with no receipt accounting event.', sql: "SELECT rt.transaction_id, rt.transaction_type, rt.transaction_date, rt.quantity\nFROM   fusion.rcv_transactions rt\nWHERE  rt.transaction_date >= SYSDATE - 7\nAND    NOT EXISTS (SELECT 1 FROM fusion.cmr_rcv_events e WHERE e.rcv_transaction_id = rt.transaction_id)\nORDER BY rt.transaction_date", read: 'A few hours old is normal (the transfer runs on a schedule). Days old means the transfer job is not scheduled or failing.' }
            ],
            pitfalls: [
                { s: 'Invoices pile up on a quantity-received hold.', c: 'Goods arrived but were not received (or not delivered) in Fusion, or the invoice was entered too early.', f: 'Receive / deliver the goods; validation releases the hold. If goods did not arrive, the hold is correct — chase the supplier.' },
                { s: 'Price holds on many invoices from one supplier.', c: 'The supplier invoices a new price the orders do not carry.', f: 'Agree the price with the buyer: update the agreement / orders (change orders) or have the supplier correct the invoices.' },
                { s: 'The accrual account keeps growing.', c: 'Receipts never invoiced (or invoiced without a receipt), wrong receipts never corrected.', f: 'Review old received-not-invoiced lines monthly (lab), chase invoices, correct receipts, and write off only investigated small differences.' },
                { s: 'Received stock has no cost / is not valued.', c: 'The costing transfers and the cost processor have not run, or failed for these transactions.', f: 'Check the costing jobs and Review Cost Accounting Processes for errors (Course 4).' }
            ],
            quiz: [
                { q: 'Which process brings an invoice price variance to Cost Management?', o: ['Create Accounting', 'Transfer Costs to Cost Management', 'Import Orders', 'Item Import'], a: 1, why: 'Transfer Costs to Cost Management brings invoice price variances and invoice costs to costing.' },
                { q: 'The accrual account mainly holds…', o: ['paid invoices', 'goods received but not yet invoiced', 'open purchase orders', 'cash'], a: 1, why: 'Receipt accounting accrues at receipt; the invoice clears it.' },
                { q: 'A quantity-received hold is released when…', o: ['the buyer approves', 'enough is received and Payables validation runs again', 'the invoice is paid', 'never automatically'], a: 1, why: 'Validation releases holds whose cause is gone.' },
                { q: 'Which process creates the receipt accounting distributions?', o: ['Create Receipt Accounting Distributions', 'Create Cost Accounting Distributions', 'Import Orders', 'Transfer Costs to Cost Management'], a: 0, why: 'Receipt accounting has its own distribution process after the transfer from receiving.' }
            ],
            cards: [['Procure-to-inventory chain', 'Req → PO → ASN → receipt → deliver → inventory txn → receipt accounting → cost → invoice → accounting → payment.'], ['Quantity-received hold', 'Invoice before (or beyond) the receipt under 3/4-way matching.'], ['Accrual reconciliation', 'Monthly review of received-not-invoiced and invoiced-not-received.'], ['Transfer Costs to Cost Management', 'Brings invoice price variances and invoice-based costs into costing.']],
            links: ['cst-flow', 'po-receiving']
        }
    ],
    scenario: {
        title: 'A rush order for a hospital',
        intro: 'A hospital customer needs 500 sterile kits in four days. They come from a supplier you have never used, and your quality team inspects every delivery.',
        win: 'Kits on the shelf, invoice paid without a hold, and nothing to clean up at month-end.',
        lose: 'Some choices would stop the goods or the invoice later. Try again.',
        steps: [
            { text: 'The supplier is created in your procurement BU, but the hospital business unit will receive and pay. What else is needed?', choices: [{ t: 'A site assignment of the supplier site to the hospital business unit', ok: true, fb: 'Without it, that BU can neither order for nor invoice the site.' }, { t: 'A second supplier record in the other BU', ok: false, fb: 'One supplier, one site, several assignments.' }] },
            { text: 'Quality inspects every delivery. How do you set the order schedule?', choices: [{ t: 'Inspection required routing with 4-way matching', ok: true, fb: 'Goods are inspected before stock, and invoices are paid for accepted quantities only.' }, { t: '2-way matching so the invoice is paid quickly', ok: false, fb: 'You would pay for kits that might fail inspection.' }] },
            { text: 'The truck brings 520 kits; the over-receipt tolerance is 2 % with action Reject.', choices: [{ t: 'Receive 500 (within tolerance) and refuse or return the extra 20', ok: true, fb: 'Respects the order and the tolerance.' }, { t: 'Raise the tolerance to 5 % for today', ok: false, fb: 'A policy change for one delivery hides the problem and stays for every supplier.' }] },
            { text: 'The invoice arrived yesterday, before inspection; it is on a quantity-received hold.', choices: [{ t: 'Finish inspection and put away; validation then releases the hold', ok: true, fb: 'The hold is the control working; the receipt clears it.' }, { t: 'Release the hold manually', ok: false, fb: 'You would pay for goods not yet accepted.' }] },
            { text: 'The hospital asks if the kits are costed in stock today.', choices: [{ t: 'Check that receipt and inventory costing transfers and the cost processor ran', ok: true, fb: 'Costing is scheduled; the station on cost flows shows how to check it.' }, { t: 'Yes — delivered stock is always costed instantly', ok: false, fb: 'Costing runs in scheduled processes after the transactions.' }] }
        ]
    }
});
