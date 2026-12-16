/* Fusion Academy · Course 1 — Product Data Hub & Product Information Management (PDH / PIM).
 * Lesson fields: id, title, short (map label), level 1-3, mins, goal, story, body (Markdown — see academy-engine.js),
 * setup / work [task, path, what], tables [name, what], jobs [process, what], fbdi, rest, labs [{title, why, sql, params, read}],
 * pitfalls [{s symptom, c cause, f fix, sql check}], quiz [{q, o, a, why}], cards [[front, back]], links [lesson ids]. */
ACADEMY.course({
    id: 'pdh', order: 1, code: 'PDH', tone: 'pdh', short: 'Product Hub & PIM',
    title: 'Product Data Hub & PIM',
    blurb: 'Items from creation to retirement: classes, catalogs, attributes, value sets, rule sets, new item requests, import maps and assignment to organizations.',
    intro: 'Every other module trusts the item. A wrong unit of measure, a missing purchasing category or an item that never reached the warehouse organization surfaces later as a failed receipt, a sales order that cannot ship or a cost that cannot be found. This line teaches how Fusion holds item data, how to govern it, and how to load it at scale.',
    audience: ['Product data stewards and PIM administrators', 'Inventory and procurement key users who request items', 'Implementation consultants and integration analysts loading items'],
    outcomes: ['Explain the item data model: master organization, child organizations, item classes, templates, statuses', 'Create and maintain items through the UI, item batches, FBDI and REST', 'Design catalogs and functional-area catalogs that Procurement and Costing rely on', 'Use operational attributes, attribute groups (EFF) and value sets correctly', 'Build item rule sets that validate and assign values — and measure their impact first', 'Run new item requests through definition and approval, and assign items to inventory organizations'],
    prereq: 'None. Basic Fusion navigation (Navigator, Setup and Maintenance) helps.',
    lessons: [
        {
            id: 'pdh-model', title: 'The item data model', short: 'Item data model', level: 1, mins: 25,
            goal: 'Explain how Fusion stores an item — master organization, child organizations, item class, template, status, lifecycle phase — and read it in the tables.',
            story: 'A buyer at the Port Louis warehouse cannot raise a purchase order for a new soap SKU that the product team swears "exists". It does exist — in the item master organization only. Knowing the data model tells you in thirty seconds why the buyer cannot see it, and what to do.',
            body: `## One item, many organizations
An item has one identifier, the inventory item id, but it lives in organizations. You create every item in the {{g:Item master organization|item master organization}} and then **assign** it to each inventory organization that stocks, buys, sells or makes it. Each assignment is another row in {{t:EGP_SYSTEM_ITEMS_B}} with the same INVENTORY_ITEM_ID and a different ORGANIZATION_ID. Descriptions live in {{t:EGP_SYSTEM_ITEMS_TL}}, one row per item, organization and language.

| Concept | What it means | Where it lives |
|---|---|---|
| Item master organization | Where items are defined; holds the master-controlled attribute values | INV_ORG_PARAMETERS.MASTER_ORGANIZATION_ID |
| Child organization | An inventory organization that uses the item | another row in EGP_SYSTEM_ITEMS_B |
| Item class | The family the item belongs to; drives attribute groups, templates, numbering, rules and new item requests | EGP_SYSTEM_ITEMS_B.ITEM_CATALOG_GROUP_ID |
| Item template | A named set of attribute values applied at creation, for example "Purchased finished good" | defined per item class |
| Item status | Active, Inactive, Pending, Obsolete …; switches the status attributes on or off | INVENTORY_ITEM_STATUS_CODE |
| Lifecycle phase | Where the product is in its life: concept, design, production, phase-out | the item's lifecycle phase |

> [!KEY] A **master-controlled** attribute has one value shared by every organization; an **organization-controlled** attribute can differ per organization. The control level is decided once per attribute, for the whole enterprise.

## Item classes are the backbone
Item classes form a tree under the root item class, and a child class inherits from its parent. On the class you decide:
- which attribute groups (extensible flexfields) and pages its items show
- the templates offered at creation
- how item numbers and descriptions are generated (typed by the user, a sequence, or a rule)
- whether a new item needs a {{g:New item request|new item request}} before it can be used
- which lifecycle phases are allowed, which rule sets run, and who may see or edit its items (data security)

Choose classes by **how items are governed**, not by how they are reported. Reporting hierarchies belong in catalogs (next stations).

## Status versus lifecycle phase
The item status decides what the item may do now: a status such as Active turns on {{g:Status attribute|status attributes}} like Stockable, Transactable, Purchasable, Customer Orderable and Invoice Enabled; Inactive turns them off. The lifecycle phase describes where the product is in its life. Moving an item to Obsolete status stops new transactions in every organization that follows the master value.

> [!TIP] When someone says an item "is blocked", read three things before anything else: is it assigned to that organization, what is its status there, and which flags are off. The lab "one item everywhere" shows all three in one query.

## Revisions, relationships and structures
Items can carry **revisions** (A, B, C …) when revision control is on, **relationships** (substitute, related, cross-references such as GTIN or a supplier's item number, customer item numbers) and **structures** (bills of material). They all hang off the same item id, so an item number change never breaks them.`,
            setup: [
                ['Manage Item Classes', 'Setup and Maintenance › Product Management › Items', 'Build the class tree; per class: attribute groups and pages, templates, number generation, new item request, security.'],
                ['Manage Item Templates', 'Setup and Maintenance › Product Management › Items', 'Attribute value sets you apply at creation (or in bulk).'],
                ['Manage Item Statuses', 'Setup and Maintenance › Product Management › Items', 'Which status attributes each status sets.'],
                ['Manage Operational Attributes Control', 'Setup and Maintenance › Product Management › Items', 'Master or organization control per attribute (search "attributes control").'],
                ['Manage Inventory Organizations', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Facilities', 'The item master organization is an inventory organization that every child points to.']
            ],
            work: [['Manage Items', 'Navigator › Product Management › Product Information Management', 'Search, create and edit items; the Tasks panel holds Create Item, item batches, new item requests and change orders.']],
            tables: [['EGP_SYSTEM_ITEMS_B', 'One row per item per organization: status, UOM, class, every operational attribute flag'], ['EGP_SYSTEM_ITEMS_TL', 'Description and long description per item, organization and language'], ['EGP_ITEM_CLASSES_B', 'Item classes (ITEM_CLASS_ID = the item\'s ITEM_CATALOG_GROUP_ID)'], ['EGP_ITEM_CLASSES_TL', 'Item class names per language'], ['INV_ORG_PARAMETERS', 'Inventory organizations and their item master organization'], ['EGP_ITEM_REVISIONS_B', 'Item revisions and their effective dates']],
            rest: ['itemsV2'],
            labs: [
                { title: 'Items per organization — who is the master?', why: 'Every organization, its item master and how many items it holds.', sql: "SELECT o.organization_code, o.organization_id, o.master_organization_id,\n       CASE WHEN o.organization_id = o.master_organization_id THEN 'MASTER' ELSE 'CHILD' END AS role,\n       COUNT(i.inventory_item_id) AS items\nFROM   fusion.inv_org_parameters o\nLEFT JOIN fusion.egp_system_items_b i ON i.organization_id = o.organization_id\nGROUP BY o.organization_code, o.organization_id, o.master_organization_id\nORDER BY role DESC, items DESC", read: 'The master usually holds the most rows. A child with very few items often means items were never assigned to it.' },
                { title: 'One item everywhere', why: 'Where an item is assigned, and how its status and key flags differ per organization.', params: [{ n: 'P_ITEM', l: 'Item number', d: '', ph: 'e.g. AS54888' }], sql: "SELECT i.item_number, o.organization_code,\n       CASE WHEN i.organization_id = o.master_organization_id THEN 'MASTER' ELSE 'CHILD' END AS role,\n       i.inventory_item_status_code AS status, i.primary_uom_code AS uom, i.item_type,\n       i.stock_enabled_flag AS stockable, i.mtl_transactions_enabled_flag AS transactable,\n       i.purchasing_enabled_flag AS purchasable, i.customer_order_enabled_flag AS orderable,\n       tl.description\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id\nLEFT JOIN fusion.egp_system_items_tl tl ON tl.inventory_item_id = i.inventory_item_id\n       AND tl.organization_id = i.organization_id AND tl.language = USERENV('LANG')\nWHERE  i.item_number = {{P_ITEM}}\nORDER BY role DESC, o.organization_code", read: 'No row for the warehouse = not assigned. A row with a flag at N = assigned but blocked for that kind of transaction. Flags that differ between master and child are organization-controlled.' },
                { title: 'Items by class and status in the master', why: 'How the catalogue of items is spread over classes and statuses.', sql: "SELECT ctl.item_class_name, i.inventory_item_status_code AS status, COUNT(*) AS items\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nLEFT JOIN fusion.egp_item_classes_tl ctl ON ctl.item_class_id = i.item_catalog_group_id AND ctl.language = USERENV('LANG')\nGROUP BY ctl.item_class_name, i.inventory_item_status_code\nORDER BY items DESC", read: 'Thousands of items on the root class usually mean classes were never used for governance — rules and new item requests then cannot be targeted.' }
            ],
            pitfalls: [
                { s: 'The buyer or the warehouse cannot find an item that "exists".', c: 'The item exists in the item master organization only (or in another warehouse); it was never assigned to the organization the user works in.', f: 'Assign the item to that organization — in Manage Items (organization assignment) or with an item import row carrying the child organization code. Confirm with the lab "one item everywhere".', prevent: 'Make organization assignment part of the new item request, so an approved item lands where it is needed.', sql: "SELECT m.item_number, m.inventory_item_status_code AS status, m.creation_date\nFROM   fusion.egp_system_items_b m\nJOIN   fusion.inv_org_parameters o ON o.organization_id = m.organization_id AND o.organization_id = o.master_organization_id\nWHERE  m.creation_date >= SYSDATE - 30\nAND    NOT EXISTS (SELECT 1 FROM fusion.egp_system_items_b c WHERE c.inventory_item_id = m.inventory_item_id AND c.organization_id <> m.organization_id)\nORDER BY m.creation_date DESC" },
                { s: 'An attribute is read-only in a child organization.', c: 'The attribute is master-controlled: its value comes from the master and is the same everywhere.', f: 'Change it in the master organization; it flows to every child. If the business needs different values per warehouse, review the control level with the PIM owner — changing it after go-live affects every item.' },
                { s: 'The primary unit of measure cannot be changed.', c: 'The item already has transactions or on-hand; the primary UOM is fixed once it is used.', f: 'Keep the item and add UOM conversions (or a secondary UOM), or create a new item and phase the old one out. Agree UOMs before the first receipt.' },
                { s: 'Items were created under the wrong item class.', c: 'The class was chosen by habit, so the item got the wrong attribute groups, rules and approvals.', f: 'Reclassify the item to the right class. Values of attribute groups that the new class does not have are not carried over, so export them first and reload if needed.' }
            ],
            quiz: [
                { q: 'An item is used in the item master organization and in three warehouses. How many rows does it have in EGP_SYSTEM_ITEMS_B?', o: ['1', '3', '4', 'One per revision'], a: 2, why: 'One row per item per organization: the master plus three child organizations is four rows with the same INVENTORY_ITEM_ID.' },
                { q: 'A master-controlled attribute…', o: ['can hold a different value in every organization', 'has one value, maintained in the master and shared by every organization', 'can only be set by an item import', 'exists only in the master organization'], a: 1, why: 'Master control means a single value maintained in the item master organization and copied to all organizations.' },
                { q: 'Which setting gives an item its attribute groups, templates and number generation?', o: ['Its item status', 'Its item class', 'Its lifecycle phase', 'Its inventory organization'], a: 1, why: 'The item class carries attribute groups, templates, numbering, rules and the new item request requirement, inherited down the class tree.' },
                { q: 'Where is the item description stored for each language?', o: ['EGP_SYSTEM_ITEMS_B', 'EGP_SYSTEM_ITEMS_TL', 'EGP_ITEM_CLASSES_TL', 'INV_ORG_PARAMETERS'], a: 1, why: 'Translatable text lives in the _TL table, one row per language.' },
                { q: 'What does the item status mainly control?', o: ['The image shown on the item page', 'Status attributes such as Stockable, Transactable, Purchasable and Customer Orderable', 'The item number', 'The cost method'], a: 1, why: 'An item status sets the status attributes, which decide which transactions the item may take part in.' }
            ],
            cards: [['Item master organization', 'Where items are defined. Every inventory organization points to it in INV_ORG_PARAMETERS.MASTER_ORGANIZATION_ID.'], ['Rows per item in EGP_SYSTEM_ITEMS_B', 'One per organization the item is assigned to (master + each child).'], ['Master-controlled vs organization-controlled', 'Master: one value shared by every organization. Organization: each organization can hold its own value.'], ['ITEM_CATALOG_GROUP_ID', 'The item class of the item (EGP_ITEM_CLASSES_B.ITEM_CLASS_ID).'], ['Item status vs lifecycle phase', 'Status switches transactions on or off through the status attributes; the phase says where the product is in its life.']],
            links: ['inv-structure', 'pdh-attributes']
        },
        {
            id: 'pdh-items', title: 'Create and maintain items', short: 'Create & maintain items', level: 1, mins: 30,
            goal: 'Choose the right way to create and change items — UI, item batch, FBDI, REST — and know what each needs to succeed.',
            story: 'A distributor takes on a new brand: 1,400 SKUs, each in four warehouses, arriving next Monday. Typing them is not an option; loading them wrongly creates 5,600 rows to clean up. The method you pick, and the order you load in, decides how Monday goes.',
            body: `## Four ways in
| Method | Best for | Watch |
|---|---|---|
| Create Item page | One-off items, requests from the business | Uses the class template, numbering and rules |
| Item batch with a spreadsheet or import map | Recurring loads from a brand owner or spoke system | Matching, cross-references, new item request options |
| FBDI {{fbdi:ItemImportTemplate}} | Migrations and bulk loads | Load order (master before children), exact names of class, template and UOM |
| REST {{rest:itemsV2}} | Integrations creating or updating items one by one | Child resources for categories, translations, revisions |

All four go through the same validations: item class rules, required attributes, value sets, UOM names. An item that fails in the UI fails in FBDI for the same reason.

## FBDI item import, step by step
1. Download the Items template for your release (Data Loading › Fusion FBDI Templates in this app lists it).
2. Fill the **EGP_SYSTEM_ITEMS_INTERFACE** sheet: transaction type (CREATE, UPDATE or SYNC), batch, item number, organization code, item class, template, primary UOM, description, status. Other sheets add categories, revisions, relationships, extensible attributes and organization associations.
3. Generate the CSV zip with the template's macro and upload it with {{job:Load Interface File for Import}} choosing the import process for items.
4. {{job:Item Import}} processes the batch. Read its output; rows with errors stay in the interface.

> [!KEY] Load the **master organization rows first** (or in the same batch). A child organization row for an item the master does not have yet is rejected.

> [!TIP] SYNC is the safest transaction type for repeat loads: it creates the item when it is new and updates it when it exists.

## Maintaining items
- **Edit** one item in Manage Items; for many, export the search results to a spreadsheet, change them and upload, or re-import through an item batch.
- **Revisions** record controlled changes (revision A → B) with an effective date when revision control is on.
- **Relationships** link the item to substitutes, related items and cross-references (GTIN, supplier item numbers, customer item numbers through trading partner items).
- When the item class requires change orders, a change to a production item goes through a **change order** with approvals instead of being saved straight away.

## The usual errors
Most failed imports come from five things: a unit of measure **name** that does not exist, a misspelt item class or template name, a child row before its master row, a required attribute left empty, or a rule set rejecting the value. Each is a data fix, not a system problem.`,
            setup: [['Manage Item Classes', 'Setup and Maintenance › Product Management › Items', 'Number generation, templates and required attribute groups that every creation method applies.'], ['Manage Units of Measure', 'Setup and Maintenance › Manufacturing and Supply Chain Materials Management › Units of Measure', 'The UOM names an import must match exactly.']],
            work: [['Create Item', 'Product Information Management › Tasks › Create Item', 'Organization, item class, template, number, description, primary UOM.'], ['Manage Item Batches', 'Product Information Management › Tasks › Manage Item Batches', 'Upload, match and import batches of items; see the result per item.'], ['Load Interface File for Import', 'Tools › Scheduled Processes', 'Uploads the FBDI zip and starts the import process.']],
            tables: [['EGP_SYSTEM_ITEMS_INTERFACE', 'Item import interface rows: transaction type, batch, item, organization, status of the row'], ['EGP_ITEM_CATEGORIES_INTERFACE', 'Category assignments loaded with items'], ['EGO_ITEM_INTF_EFF_B', 'Extensible (EFF) attribute values loaded with items'], ['EGP_ITEM_REVISIONS_INTERFACE', 'Revisions loaded with items'], ['EGP_SYSTEM_ITEMS_B', 'The items once imported']],
            jobs: [['Load Interface File for Import', 'Moves the FBDI CSV files into the interface tables and launches the chosen import'], ['Item Import', 'Validates and imports the interface rows of a batch into the item master']],
            fbdi: ['ItemImportTemplate', 'ItemStructureImportTemplate'], rest: ['itemsV2'],
            labs: [
                { title: 'Items created in the last 30 days', why: 'Who created items, and on which days — imports show up as spikes.', sql: "SELECT TRUNC(i.creation_date) AS created_on, i.created_by, COUNT(*) AS items\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nWHERE  i.creation_date >= SYSDATE - 30\nGROUP BY TRUNC(i.creation_date), i.created_by\nORDER BY created_on DESC, items DESC", read: 'A spike from one user on one day is a load. Compare it with the expected count of the brand file.' },
                { title: 'What is waiting in the item interface?', why: 'Interface rows by batch and processing state.', sql: "SELECT batch_id, transaction_type, process_flag, COUNT(*) AS row_count, MAX(creation_date) AS last_loaded\nFROM   fusion.egp_system_items_interface\nGROUP BY batch_id, transaction_type, process_flag\nORDER BY last_loaded DESC", read: 'PROCESS_FLAG 1 is waiting, 3 is in error, 7 is processed; other values are steps in between. Old rows at 1 or 3 are loads nobody finished.' },
                { title: 'Revisions of one item', why: 'Every revision row the item has, in every organization.', params: [{ n: 'P_ITEM', l: 'Item number', d: '', ph: 'e.g. AS54888' }], sql: "SELECT r.*\nFROM   fusion.egp_item_revisions_b r\nWHERE  r.inventory_item_id IN (SELECT i.inventory_item_id FROM fusion.egp_system_items_b i WHERE i.item_number = {{P_ITEM}})\nAND    ROWNUM <= 50", read: 'SELECT * on purpose: compare the columns with the Revisions tab of the item. Describe the table to see every column.' }
            ],
            pitfalls: [
                { s: 'Item import ends with errors and rows stay in the interface.', c: 'A UOM name, item class or template name does not match exactly; a child organization row came before its master row; a required attribute is empty; or a rule set rejected the value.', f: 'Open the Item Import output or the item batch and read the message per row. Fix the source file and load again — master rows first, or in the same batch.', sql: "SELECT batch_id, organization_code, item_number, transaction_type, process_flag, creation_date\nFROM   fusion.egp_system_items_interface\nWHERE  process_flag = 3\nAND    creation_date >= SYSDATE - 14\nORDER BY creation_date DESC" },
                { s: 'The new item is missing in a warehouse after the import.', c: 'The file had only the master organization row. Assigning an item to an organization takes a row per organization.', f: 'Add one row per child organization (same item number, the child\'s organization code) or assign the item to the organizations in Manage Items.' },
                { s: 'The same product now exists twice, under two numbers.', c: 'Loads from a spoke system without matching, or users creating items without searching first.', f: 'Use matching in item batches and source system cross-references for spoke loads; inactivate the duplicate, relate it to the survivor and move open documents over.', prevent: 'Make a cross-reference such as GTIN or the supplier item number unique, and check it in a rule.' }
            ],
            quiz: [
                { q: 'Which transaction type in the item interface creates the item when it is new and updates it when it already exists?', o: ['CREATE', 'UPDATE', 'SYNC', 'MERGE'], a: 2, why: 'SYNC creates or updates, which makes repeat loads safe.' },
                { q: 'You load 100 items into the master and four warehouses. What order works?', o: ['Warehouses first, then the master', 'Master organization rows first, or all in the same batch', 'Any order — Fusion sorts it out', 'Only the master; the warehouses follow automatically'], a: 1, why: 'A child row needs the master item to exist; load the master first or in the same batch. The warehouses never follow by themselves.' },
                { q: 'In the item interface, PROCESS_FLAG = 3 means…', o: ['Waiting to be processed', 'Processed', 'In error', 'Deleted'], a: 2, why: '1 waiting, 3 error, 7 processed.' },
                { q: 'An item that fails in the Create Item page because of a rule will…', o: ['load fine through FBDI', 'fail in FBDI for the same reason', 'load through REST without the rule', 'be created as Inactive'], a: 1, why: 'Every entry point runs the same validations and rules.' }
            ],
            cards: [['Item import transaction types', 'CREATE (new only), UPDATE (existing only), SYNC (create or update).'], ['Item FBDI flow', 'Template → CSV zip → Load Interface File for Import → Item Import → read the output.'], ['First rule of item loads', 'The master organization row must exist before (or with) the child organization rows.'], ['EGP_SYSTEM_ITEMS_INTERFACE.PROCESS_FLAG', '1 waiting · 3 error · 7 processed.']],
            links: ['pdh-nir']
        },
        {
            id: 'pdh-catalogs', title: 'Catalogs and categories', short: 'Catalogs & categories', level: 2, mins: 25,
            goal: 'Design catalogs and category hierarchies, and know which functional areas (Purchasing, Inventory, Costing, Planning …) depend on them.',
            story: 'Procurement wants spend reports by commodity, Costing assigns cost profiles by product family, Planning groups items by planner. All three use categories — but not necessarily the same catalog. Mix them up and the PO line asks for a category nobody maintains.',
            body: `## Catalog, category, assignment
A **catalog** (a category set in the tables) is a named hierarchy of **categories**. Items are assigned to categories of a catalog; the assignment is a row in {{t:EGP_ITEM_CATEGORIES}} per item, organization and catalog. One item can sit in many catalogs — one per purpose.

When you define a catalog you choose, among other things:
- its structure (the item categories flexfield structure the category codes follow)
- whether items may be assigned at any level or only to the lowest categories
- whether an item may have several categories in the catalog
- whether assignments are controlled at the master or per organization
- a default category, given automatically to new items

## Functional area catalogs
Each **functional area** of Fusion uses one catalog, set in {{task:Manage Functional Area Catalogs}}:

| Functional area | What depends on its catalog |
|---|---|
| Purchasing | The category on requisition and purchase order lines, procurement category hierarchies, spend analysis |
| Inventory | Category reporting in inventory; the default catalog for many inventory pages |
| Costing | Default cost profiles assigned by category (Cost Management) |
| Planning | Category-based planning and forecasting |
| Order Management, Product Reporting … | Category-based pricing, reporting and analytics |

> [!KEY] The Purchasing catalog is the one most often missed: if the item has no category there, buyers either type one on every line or the line takes the default category — and spend reports go wrong quietly.

## Designing catalogs that last
- Keep one catalog per **purpose**. Reporting groups change; the Purchasing catalog drives transactions and must stay stable.
- Put items only on the **lowest level** when reports roll up; it keeps totals consistent.
- Use the default category as a **catch-all you watch**, not as a valid answer. A lab below lists items still in it.
- Version big restructures: build the new hierarchy, move the assignments with an import, then end-date the old categories.

## Categories in Procurement
Procurement uses a {{g:Procurement category hierarchy|procurement category hierarchy}} built on the Purchasing catalog's categories for spend and sourcing. Self-service shoppers see **browsing categories** that point to these purchasing categories — a separate, shopper-friendly tree.`,
            setup: [['Manage Catalogs', 'Setup and Maintenance › Product Management › Catalogs', 'Catalogs, their categories and hierarchy, structure and content options.'], ['Manage Functional Area Catalogs', 'Setup and Maintenance › Product Management › Catalogs', 'The catalog each functional area uses.'], ['Manage Procurement Category Hierarchy', 'Setup and Maintenance › Procurement › Procurement Foundation', 'Spend and sourcing hierarchy on purchasing categories.']],
            work: [['Item › Categories', 'Product Information Management › Manage Items › item › Categories', 'Assign or change the item\'s category per catalog.']],
            tables: [['EGP_CATEGORY_SETS_B', 'Catalogs (category sets)'], ['EGP_CATEGORIES_B', 'Categories'], ['EGP_CATEGORIES_TL', 'Category names per language'], ['EGP_ITEM_CATEGORIES', 'Item × organization × catalog → category'], ['EGP_DEFAULT_CATEGORY_SETS', 'Functional area → catalog (verify on your pod)']],
            fbdi: ['ItemImportTemplate'],
            labs: [
                { title: 'Which catalogs are really used?', why: 'Items, categories and organizations per catalog.', sql: "SELECT ic.category_set_id, COUNT(DISTINCT ic.inventory_item_id) AS items,\n       COUNT(DISTINCT ic.category_id) AS categories_used, COUNT(DISTINCT ic.organization_id) AS orgs\nFROM   fusion.egp_item_categories ic\nGROUP BY ic.category_set_id\nORDER BY items DESC", read: 'Describe EGP_CATEGORY_SETS_B to put names on the ids. A catalog with orgs = 1 is controlled at the master.' },
                { title: 'The functional-area catalogs on this pod', why: 'Which catalog each functional area points to.', kind: 'discover', sql: 'SELECT * FROM fusion.egp_default_category_sets WHERE ROWNUM <= 50', read: 'If this table is missing on your release, open Manage Functional Area Catalogs instead; the lesson still holds.' },
                { title: 'Items without a category in one catalog', why: 'Master items that have no assignment in the catalog you name.', params: [{ n: 'P_CATALOG', l: 'Catalog id (category_set_id)', d: '', ph: 'from the first lab' }], sql: "SELECT i.item_number, i.inventory_item_status_code AS status, i.creation_date\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nWHERE  NOT EXISTS (SELECT 1 FROM fusion.egp_item_categories ic\n                   WHERE ic.inventory_item_id = i.inventory_item_id AND ic.category_set_id = {{P_CATALOG:num}})\nAND    ROWNUM <= 500", read: 'Run it for the Purchasing catalog: every row is an item whose PO lines will not get a category by themselves.' }
            ],
            pitfalls: [
                { s: 'Requisition or PO line: the category is missing or wrong.', c: 'The item has no category in the Purchasing functional-area catalog, or it still sits in the default category.', f: 'Assign the right purchasing category to the item (Manage Items › Categories, or an import of category assignments). Find the gaps with the lab "items without a category".' },
                { s: 'Cost Management: no cost profile found for items of a family.', c: 'Default cost profiles by category use the Costing functional-area catalog; the items have no category there, or a different one.', f: 'Assign the costing category (or give the items their own item cost profile) before the first transaction is costed.' },
                { s: 'An item cannot be assigned to a parent category.', c: 'The catalog allows items on the lowest categories only.', f: 'Use a leaf category. Change the catalog content setting only as a design decision, before go-live.' },
                { s: 'The same item has a different category in each warehouse.', c: 'The catalog is controlled at organization level.', f: 'Decide whether that is intended. For transaction catalogs (Purchasing, Costing) master control keeps every organization consistent.' }
            ],
            quiz: [
                { q: 'Which table holds the category assignment of an item?', o: ['EGP_CATEGORIES_B', 'EGP_ITEM_CATEGORIES', 'EGP_CATEGORY_SETS_B', 'EGP_SYSTEM_ITEMS_TL'], a: 1, why: 'EGP_ITEM_CATEGORIES links an item in an organization to a category of a catalog.' },
                { q: 'The category on a purchase order line comes from…', o: ['the Inventory catalog', 'the Purchasing functional-area catalog', 'any catalog the buyer chooses', 'the item class'], a: 1, why: 'Procurement uses the catalog assigned to the Purchasing functional area.' },
                { q: 'Cost Management assigns default cost profiles by category using…', o: ['the Purchasing catalog', 'the Costing functional-area catalog', 'the item class', 'the browsing categories'], a: 1, why: 'Default cost profiles by category read the Costing functional-area catalog.' },
                { q: 'What is the best use of a catalog\'s default category?', o: ['A valid category for most items', 'A watched catch-all that should end up empty', 'The category for services', 'The root of the hierarchy'], a: 1, why: 'The default keeps items valid, but every item in it is a classification still to be done.' }
            ],
            cards: [['Catalog', 'A hierarchy of categories (a category set in the tables). Items can sit in many catalogs, one per purpose.'], ['Functional area catalog', 'The one catalog a functional area (Purchasing, Inventory, Costing, Planning …) uses.'], ['Purchasing catalog', 'Gives requisition and PO lines their category and feeds the procurement category hierarchy.'], ['Browsing categories', 'A shopper-friendly tree in self-service procurement that points to purchasing categories.']],
            links: ['po-requisitions', 'cst-foundations']
        },
        {
            id: 'pdh-attributes', title: 'Operational attributes, attribute groups and value sets', short: 'Attributes & value sets', level: 2, mins: 35,
            goal: 'Know what each group of operational attributes controls, add your own attributes with extensible flexfields, and validate them with value sets.',
            story: 'A pharmacy chain must record active ingredient, strength and storage temperature on every item, and receiving must refuse a lot without an expiry date. None of that is in the standard item — it is two extensible attribute groups, three value sets and two operational attributes set correctly.',
            body: `## Operational attributes
Operational attributes are the standard, built-in attributes that make the item behave in each module. They are grouped:

| Group | Typical attributes | What goes wrong when it is wrong |
|---|---|---|
| Main | Item status, primary UOM, user item type, lifecycle phase | Item cannot be transacted; wrong UOM on every document |
| Inventory | Inventory item, stockable, transactable, reservable, lot control, serial control, shelf life | Receipt cannot go to stock; lots or serials not captured |
| Purchasing | Purchased, purchasable, list price, receipt close / match approval defaults | PO line rejected; wrong matching level |
| Receiving | Receipt routing, over-receipt tolerance and action, early / late days | Receipts blocked or over-received |
| Sales and order management | Customer ordered, customer orderable, shippable, returnable | Order line cannot be entered or shipped |
| Invoicing | Invoiceable item, invoice enabled, accounting rule | Customer never invoiced |
| Costing | Costing enabled, inventory asset value, include in roll-up | Stock not valued; cost missing |
| Planning and manufacturing | Planning method, lead times, make or buy, build in WIP | Wrong supply suggestions |

Several of them are **status attributes**: the item status sets them for you. The pairs matter — *Purchased* says the item is bought, *Purchasable* says it may be bought **now**; the same for *Customer Ordered* and *Customer Orderable*. Try every combination in the Item attributes simulator.

## Your own attributes: extensible flexfields
When the business needs data Fusion does not have — strength, colour, storage temperature, certifications — you add **attribute groups** to the item extensible flexfield (flexfield code EGO_ITEM_EFF):
1. Create the attribute group: single-row (one value per item, e.g. "Pharma details") or multi-row (a list, e.g. "Certifications" with one row per certificate).
2. Add attributes with a data type and a value set.
3. Associate the group with an item class — every class below inherits it — and place it on a page.
4. **Deploy** the flexfield. Nothing appears until it is deployed.

Values are stored in {{t:EGO_ITEM_EFF_B}} (and {{t:EGO_ITEM_EFF_TL}} for translatable text) in generic columns such as ATTRIBUTE_CHAR1 or ATTRIBUTE_NUMBER1, one row per item, organization and attribute group (and per row of a multi-row group). The item import loads them through {{t:EGO_ITEM_INTF_EFF_B}}.

> [!KEY] Extensible flexfields are for attributes that belong to an item **class**. The item's descriptive flexfield (ATTRIBUTE1 … on EGP_SYSTEM_ITEMS_B) applies to every item and is better kept for integration references.

## Value sets
A value set is the list or rule that validates an attribute (and every flexfield segment in Fusion):
- **Independent** — a list of values you maintain, for example storage classes.
- **Dependent** — values that depend on another attribute's value.
- **Table validated** — values read from a table, for example suppliers or UOMs.
- **Format only** — only a format: number, date, length, upper case.
- **Subset** — a smaller part of another independent value set.

Values have enabled flags and start / end dates; an end-dated value cannot be chosen any more but old items keep it. The tables are {{t:FND_VS_VALUE_SETS}} and {{t:FND_VS_VALUES_B}}.`,
            setup: [['Manage Item Statuses', 'Setup and Maintenance › Product Management › Items', 'The status attributes each status sets.'], ['Manage Operational Attributes Control', 'Setup and Maintenance › Product Management › Items', 'Master or organization control per attribute.'], ['Manage Extensible Flexfields', 'Setup and Maintenance › Tasks › Search', 'Search flexfield code EGO_ITEM_EFF; add attribute groups and attributes; Deploy Flexfield.'], ['Manage Item Classes', 'Setup and Maintenance › Product Management › Items', 'Associate attribute groups with classes and pages.'], ['Manage Value Sets', 'Setup and Maintenance › Tasks › Search', 'Lists and rules that validate attributes.']],
            tables: [['EGP_SYSTEM_ITEMS_B', 'Operational attributes as columns (STOCK_ENABLED_FLAG, MTL_TRANSACTIONS_ENABLED_FLAG, PURCHASING_ENABLED_FLAG, CUSTOMER_ORDER_ENABLED_FLAG, COSTING_ENABLED_FLAG, INVENTORY_ASSET_FLAG …)'], ['EGO_ITEM_EFF_B', 'Extensible attribute values (generic ATTRIBUTE_CHAR / NUMBER / DATE columns per attribute group)'], ['EGO_ITEM_EFF_TL', 'Translatable extensible attribute values'], ['FND_VS_VALUE_SETS', 'Value sets and their validation type'], ['FND_VS_VALUES_B', 'Values of independent and dependent value sets']],
            labs: [
                { title: 'The shapes of your items', why: 'Every combination of the key flags in the master and how many items have it.', sql: "SELECT i.stock_enabled_flag AS stockable, i.mtl_transactions_enabled_flag AS transactable,\n       i.purchasing_enabled_flag AS purchasable, i.customer_order_enabled_flag AS cust_orderable,\n       i.costing_enabled_flag AS costed, i.inventory_asset_flag AS asset, COUNT(*) AS items\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nGROUP BY i.stock_enabled_flag, i.mtl_transactions_enabled_flag, i.purchasing_enabled_flag,\n         i.customer_order_enabled_flag, i.costing_enabled_flag, i.inventory_asset_flag\nORDER BY items DESC", read: 'Each row is a kind of item. Odd shapes — stockable but not costed, transactable but not stockable — are worth a question to the PIM owner.' },
                { title: 'Value sets and their size', why: 'How many values each value set holds, by validation type.', sql: "SELECT vs.value_set_code, vs.validation_type, COUNT(v.value_id) AS value_count\nFROM   fusion.fnd_vs_value_sets vs\nLEFT JOIN fusion.fnd_vs_values_b v ON v.value_set_id = vs.value_set_id\nGROUP BY vs.value_set_code, vs.validation_type\nORDER BY value_count DESC", read: 'Table-validated and format-only value sets have no rows in FND_VS_VALUES_B — that is expected.' },
                { title: 'Where are the flexfield definitions?', why: 'Find the flexfield metadata tables on your release.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    (object_name LIKE 'FND_DF%' OR object_name LIKE 'FND_EF%' OR object_name LIKE 'EGO_ITEM_EFF%')\nORDER BY object_name", read: 'Discovery labs teach you to find tables yourself. Describe one of the hits, then sample it.' }
            ],
            pitfalls: [
                { s: 'A receipt cannot be delivered to a stock subinventory.', c: 'In that organization the item is not Stockable or not Transactable — by its status or its attributes.', f: 'Check the flags with the lab "one item everywhere"; change the item status or the attribute in the right place (master or organization).' },
                { s: 'Sales order: the item is not orderable.', c: 'Customer Orderable is off, usually because the item status is Inactive or Pending.', f: 'Set the right status; check that Customer Ordered and Customer Orderable are both on in the shipping organization.' },
                { s: 'A new extensible attribute does not appear on the item page.', c: 'The attribute group is not associated with the item class (or a parent class), is not on a page, or the flexfield was not deployed after the change.', f: 'Associate the group with the class, add it to a page, deploy the flexfield (Manage Extensible Flexfields › Deploy Flexfield), then sign out and in again.' },
                { s: 'A value is refused in an attribute.', c: 'The value set validates it: not in the list, end-dated, disabled, or the wrong format or length.', f: 'Add or re-enable the value in Manage Value Sets, or correct the input. Format-only value sets show their rule on the value set.' }
            ],
            quiz: [
                { q: 'What is the difference between Purchased and Purchasable?', o: ['None — they are synonyms', 'Purchased says the item is bought; Purchasable says it may be bought now', 'Purchasable is for services only', 'Purchased is set by the buyer on the PO'], a: 1, why: 'Purchased defines the item as a bought item; Purchasable (a status attribute) allows new purchasing documents now.' },
                { q: 'After adding a new attribute group to the item extensible flexfield, what must you do before users see it?', o: ['Nothing', 'Associate it with an item class and page, then deploy the flexfield', 'Run Item Import', 'Restart the pod'], a: 1, why: 'The group appears only once it is associated with a class, placed on a page and the flexfield is deployed.' },
                { q: 'Which value set type checks only that a value is, for example, a number of at most 6 digits?', o: ['Independent', 'Dependent', 'Table validated', 'Format only'], a: 3, why: 'A format-only value set has no list — just a format rule.' },
                { q: 'Where are extensible item attribute values stored?', o: ['EGP_SYSTEM_ITEMS_B.ATTRIBUTE1-30', 'EGO_ITEM_EFF_B / EGO_ITEM_EFF_TL', 'FND_VS_VALUES_B', 'EGP_ITEM_CATEGORIES'], a: 1, why: 'Extensible flexfield values live in EGO_ITEM_EFF_B (and _TL for translatable values); ATTRIBUTE1-30 is the descriptive flexfield.' },
                { q: 'Which attribute pair must both be on to enter a sales order line?', o: ['Shippable and Returnable', 'Customer Ordered and Customer Orderable', 'Invoiceable and Invoice Enabled', 'Stockable and Reservable'], a: 1, why: 'Customer Ordered makes it a sales item; Customer Orderable allows new order lines now.' }
            ],
            cards: [['Status attribute', 'An operational attribute the item status sets: Stockable, Transactable, Purchasable, Build in WIP, Customer Orderable, Invoice Enabled.'], ['Attribute group', 'A set of your own item attributes (extensible flexfield EGO_ITEM_EFF), single-row or multi-row, associated with item classes.'], ['Deploy flexfield', 'The step that makes flexfield changes visible. Nothing changes on the page until it runs.'], ['Value set types', 'Independent · Dependent · Table validated · Format only · Subset.'], ['EGO_ITEM_EFF_B', 'Where extensible item attribute values are stored (generic columns per attribute group).']],
            links: ['pdh-model', 'inv-onhand']
        },
        {
            id: 'pdh-rules', title: 'Item rule sets', short: 'Item rule sets', level: 3, mins: 30,
            goal: 'Write validation and assignment rules, attach them to item classes, and measure their impact on existing data before you switch them on.',
            story: 'The data team wants every description in capitals, a weight on every shippable item and the GTIN to be 13 digits. Switching the rules on in the afternoon would block every user who edits one of the 3,000 items that do not comply. The right order is profile, warn, clean, then enforce.',
            body: `## What rules do
Rules run whenever an item is saved — in the UI, an item batch, FBDI or REST.
- **Validation rules** test a condition and stop or flag the change when it fails, with your message. The rule's severity decides between rejecting the change and letting it through with a warning or for approval (the options depend on the release).
- **Assignment rules** set an attribute value from an expression, for example a description built from brand, size and flavour.

Rules are grouped in **rule sets** and a rule set is associated with an **item class**; child classes inherit it. Assignment rules run before validation rules, so a validation can check a value an assignment just built.

## Writing a rule
An expression refers to attributes by group and name and combines them with functions and operators. The expression builder lists both, and the rule set has a validate action that checks the syntax. Illustrative examples:

| Rule | Kind | Idea of the expression |
|---|---|---|
| Spare parts are managed in Each | Validation | if the item class is Spare Parts then the primary UOM must be Each |
| Shippable items need a weight | Validation | if Shippable then Unit Weight is not empty |
| GTIN is 13 digits | Validation | the GTIN attribute has 13 characters and only digits |
| Description in capitals | Assignment | Description = upper(Description) |
| Generated description | Assignment | Description = Brand + " " + Size + " " + Flavour |

> [!WARN] An assignment rule overwrites what the user typed on every save. Limit it with a condition ("only when the description is empty") or make the attribute read-only on the page.

## Measure before you enforce
A new validation rule also judges every **existing** item the next time someone saves it. Before you switch a rule on:
1. Profile the data with a query (the labs below are examples) to count the items that would fail.
2. Start with a warning (or approval) so users see the message without being blocked.
3. Clean the existing data — often with an item batch update.
4. Switch the rule to reject.

## Rules and imports
Item batches and FBDI imports run the same rules. A batch whose rows all fail on a rule is a data problem in the file, not an import bug — read the rule message in the batch.`,
            setup: [['Manage Item Rule Sets', 'Setup and Maintenance › Product Management › Items', 'Create rule sets and their validation and assignment rules; validate the syntax.'], ['Manage Item Classes', 'Setup and Maintenance › Product Management › Items', 'Associate rule sets with classes (inherited by child classes).']],
            tables: [['EGP_SYSTEM_ITEMS_B', 'The attributes rules test and set'], ['EGP_SYSTEM_ITEMS_TL', 'Descriptions — the usual target of assignment rules'], ['EGO_ITEM_EFF_B', 'Extensible attributes used in rules']],
            labs: [
                { title: 'Where are the rule tables?', why: 'Find the rule-set tables on your pod.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    (object_name LIKE 'EGO%RULE%' OR object_name LIKE 'EGP%RULE%')\nORDER BY object_name", read: 'Describe the hits to see how rules and rule sets are stored on your release.' },
                { title: 'Impact check: descriptions that a capitals rule would reject', why: 'Master items whose description is not in capitals, has double spaces or is longer than 40 characters.', sql: "SELECT i.item_number, tl.description,\n       CASE WHEN tl.description <> UPPER(tl.description) THEN 'not capitals' END AS c1,\n       CASE WHEN tl.description LIKE '%  %' THEN 'double space' END AS c2,\n       CASE WHEN LENGTH(tl.description) > 40 THEN 'too long' END AS c3\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nJOIN   fusion.egp_system_items_tl tl ON tl.inventory_item_id = i.inventory_item_id\n       AND tl.organization_id = i.organization_id AND tl.language = USERENV('LANG')\nWHERE  (tl.description <> UPPER(tl.description) OR tl.description LIKE '%  %' OR LENGTH(tl.description) > 40)\nAND    ROWNUM <= 500", read: 'This is how many saves would fail the day the rule goes live. Clean them first.' },
                { title: 'Impact check: duplicate descriptions', why: 'Descriptions shared by more than one master item — candidates for a uniqueness rule or a duplicate clean-up.', sql: "SELECT tl.description, COUNT(*) AS items, MIN(i.item_number) AS first_item, MAX(i.item_number) AS last_item\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nJOIN   fusion.egp_system_items_tl tl ON tl.inventory_item_id = i.inventory_item_id\n       AND tl.organization_id = i.organization_id AND tl.language = USERENV('LANG')\nGROUP BY tl.description\nHAVING COUNT(*) > 1\nORDER BY items DESC", read: 'Not every pair is a duplicate (sizes, colours), but many are.' }
            ],
            pitfalls: [
                { s: 'After a new rule went live, users cannot save items they did not change in that respect.', c: 'Every save re-validates the whole item, and existing data does not meet the rule.', f: 'Switch the rule back to a warning, clean the existing data (item batch update), then enforce. Run an impact query first next time.' },
                { s: 'The rule works in the UI but imported items pass, or fail differently.', c: 'The rule set is associated with a different class than the imported items, or inheritance is broken by a class with its own rule set.', f: 'Check the item class of the imported items and the rule set associations up the tree; test with a small batch.' },
                { s: 'A value the user typed is replaced on save.', c: 'An assignment rule sets the attribute on every save.', f: 'Add a condition to the rule (only when empty) or make the attribute read-only so users are not surprised.' }
            ],
            quiz: [
                { q: 'Which runs first when an item is saved?', o: ['Validation rules', 'Assignment rules', 'They run in random order', 'Only one kind can be active per class'], a: 1, why: 'Assignment rules run first, so validations can test the values they built.' },
                { q: 'A rule set associated with a parent item class…', o: ['applies only to the parent', 'is inherited by its child classes', 'must be copied to each child', 'applies to all classes'], a: 1, why: 'Rule sets are inherited down the item class tree.' },
                { q: 'What is the safest way to introduce a strict validation rule on a large existing catalogue?', o: ['Switch it to reject at once', 'Profile the data, start as a warning, clean, then enforce', 'Only use it on imports', 'Ask users to stop editing items'], a: 1, why: 'Measure the impact, warn first, clean the data, then enforce.' },
                { q: 'Do item imports (FBDI, item batches) run the item rules?', o: ['No, imports skip rules', 'Yes, the same rules run on every entry point', 'Only assignment rules', 'Only when the batch says so'], a: 1, why: 'Rules run wherever the item is saved.' }
            ],
            cards: [['Validation rule', 'Tests a condition on save; fails with your message (reject, or warning / approval by severity).'], ['Assignment rule', 'Sets an attribute from an expression on save (runs before validation rules).'], ['Rule set', 'A group of rules associated with an item class and inherited by its child classes.'], ['Before enforcing a rule', 'Profile existing data → warn → clean → enforce.']],
            links: ['pdh-attributes', 'pdh-nir']
        },
        {
            id: 'pdh-nir', title: 'New item requests, import maps and organization assignment', short: 'NIR, import & org assignment', level: 2, mins: 35,
            goal: 'Run new items through definition and approval with new item requests, load them repeatably with item batches and import maps, and assign them to the inventory organizations that need them.',
            story: 'The supermarket buyer needs 60 new SKUs live in three stores before the promotion on the 15th. Marketing defines the attributes, Quality approves, Supply Chain assigns them to the stores. Without a request the items are created half-done; with one, everyone knows what step each item is at.',
            body: `## New item requests
A {{g:New item request|new item request}} (NIR) is a change object that carries one or more new items from request to approval. Whether a class needs one is set on the item class (new item request required: yes, no, or as the parent class).

A request moves through **workflow statuses** — typically Open, Definition, Approval, then Completed (or Rejected / Canceled):
1. **Open** — the requester adds the items and the basic data.
2. **Definition** — people or groups are asked to fill in specific attribute groups (marketing data, logistics data, quality data). Each assignee sees a task.
3. **Approval** — approvers approve or reject; the routing comes from the approval setup.
4. **Completed** — the items are approved and can be used.

> [!KEY] While the request is open, its items are **not approved** (see the item's approval status). Downstream documents expect approved items — a buyer cannot use an item still in Definition.

## Item batches and import maps
For items that arrive as files — from a brand owner, a supplier or a spoke system — use **item batches**:
- A batch names its **source system** (spoke). Spoke systems must be enabled for items in {{task:Manage Trading Community Source Systems}}.
- An **import map** ({{task:Manage Import Maps}}) maps the columns of the incoming file to item attributes once, so next month's file loads with no re-typing.
- **Matching** compares incoming items with existing ones, and source system cross-references link the spoke's item number to the Fusion item, so a repeat load updates instead of duplicating.
- Batch options can put the new items straight into a new item request.

## Assigning items to organizations
An approved item is still only in the master until it is **assigned**:
- in Manage Items (organization assignment of the item)
- with an item import row per organization (the same item number with the child's organization code)
- through REST, creating the item in the child organization

Organization-controlled attributes start from the master's values and can then be changed per organization. Assignment is what makes the item visible to inventory, receiving, shipping, planning and costing in that organization — it is the interchange to the Inventory line.`,
            setup: [['Manage Item Classes', 'Setup and Maintenance › Product Management › Items', 'New item request required; definition and approval participants per class (by release).'], ['Manage Trading Community Source Systems', 'Setup and Maintenance › Tasks › Search', 'Enable spoke systems for items.'], ['Manage Import Maps', 'Product Information Management › Tasks', 'Map incoming file columns to item attributes.']],
            work: [['Manage New Item Requests', 'Product Information Management › Tasks', 'Create, follow and act on requests; see the current workflow step.'], ['Manage Item Batches', 'Product Information Management › Tasks', 'Upload with an import map, match, import, check results.'], ['Organization assignment', 'Product Information Management › Manage Items › item', 'Assign the item to inventory organizations.']],
            tables: [['EGP_SYSTEM_ITEMS_B', 'APPROVAL_STATUS of the item; one row per assigned organization'], ['EGP_ITEM_RELATIONSHIPS_INTF', 'Cross-references and relationships loaded with items (spoke item numbers, GTIN …)'], ['EGP_ITEM_ORG_ASSOCIATIONS', 'Organization associations sheet of the item import'], ['INV_ORG_PARAMETERS', 'The organizations items are assigned to']],
            jobs: [['Item Import', 'Imports a batch — including organization assignments and cross-references']],
            fbdi: ['ItemImportTemplate'], rest: ['itemsV2'],
            labs: [
                { title: 'Approval status of items created in the last 90 days', why: 'How many new master items are approved, and how old the others are.', sql: "SELECT i.approval_status, COUNT(*) AS items, MIN(i.creation_date) AS oldest, MAX(i.creation_date) AS newest\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id AND o.organization_id = o.master_organization_id\nWHERE  i.creation_date >= SYSDATE - 90\nGROUP BY i.approval_status\nORDER BY items DESC", read: 'The codes depend on the release (A is approved). Unapproved items that are weeks old are requests stuck in Definition or Approval.' },
                { title: 'Where are the change objects?', why: 'Find the tables behind new item requests and change orders on your pod.', kind: 'discover', sql: "SELECT owner, object_name, object_type\nFROM   all_objects\nWHERE  object_type IN ('TABLE', 'VIEW')\nAND    object_name LIKE '%CHANGE%'\nAND    (object_name LIKE 'EGO%' OR object_name LIKE 'ENG%' OR object_name LIKE 'EGP%')\nORDER BY object_name", read: 'Describe and sample the main header table to read requests with their status.' },
                { title: 'Items assigned to organizations in the last 30 days', why: 'Assignment activity per organization.', sql: "SELECT o.organization_code, COUNT(*) AS assigned_items\nFROM   fusion.egp_system_items_b i\nJOIN   fusion.inv_org_parameters o ON o.organization_id = i.organization_id\nWHERE  i.organization_id <> o.master_organization_id\nAND    i.creation_date >= SYSDATE - 30\nGROUP BY o.organization_code\nORDER BY assigned_items DESC", read: 'Compare with the new master items of the same period: a big gap means items wait for assignment.' }
            ],
            pitfalls: [
                { s: 'The new item request is stuck in Approval (or Definition).', c: 'An approver or assignee is missing, inactive or lacks access to the item class; or the approval rules route to an empty group.', f: 'Open the request to see the current step and its assignees; reassign or let an administrator reroute the task; fix the approval setup or the class security for next time.' },
                { s: 'Create Item is missing for a user, or the item goes into a request.', c: 'The item class requires a new item request, or the user has no create privilege on that class.', f: 'Create a new item request for the item, or grant the right role and class data security.' },
                { s: 'A batch from a spoke system created duplicates instead of updating.', c: 'No matching configured, or no source system cross-reference to recognise the spoke\'s items.', f: 'Configure matching and keep source system cross-references; re-run with SYNC; merge or inactivate the duplicates.' },
                { s: 'The spoke system is not offered when creating an item batch.', c: 'The source system is not enabled for items.', f: 'Enable it for items in Manage Trading Community Source Systems.' },
                { s: 'The item is assigned but the warehouse still cannot transact it.', c: 'In that organization its status or an organization-controlled attribute blocks the transaction.', f: 'Read the organization row (lab "one item everywhere" in the first station) and correct status or attributes there.' }
            ],
            quiz: [
                { q: 'In which workflow step do people fill in specific attribute groups of a new item?', o: ['Open', 'Definition', 'Approval', 'Completed'], a: 1, why: 'Definition assigns attribute groups to people or groups who complete them.' },
                { q: 'What lets next month\'s file from a brand owner load without re-mapping columns?', o: ['A rule set', 'An import map on the item batch', 'A value set', 'A new item request'], a: 1, why: 'The import map stores the column-to-attribute mapping.' },
                { q: 'An item is approved in the master. What makes it usable in the Port Louis warehouse?', o: ['Nothing — approval is enough', 'Assigning the item to that inventory organization', 'Adding it to the Purchasing catalog', 'Publishing a standard cost'], a: 1, why: 'Only an assignment creates the organization row that warehouse transactions need.' },
                { q: 'Where must a spoke system be enabled before item batches can use it?', o: ['Manage Item Classes', 'Manage Trading Community Source Systems', 'Manage Value Sets', 'Manage Inventory Organizations'], a: 1, why: 'Source systems are a Trading Community setup, enabled per object such as items.' }
            ],
            cards: [['New item request (NIR)', 'A change object that takes new items through Open → Definition → Approval → Completed.'], ['Import map', 'Maps the columns of an incoming file to item attributes for item batches.'], ['Source system cross-reference', 'Links a spoke system\'s item number to the Fusion item so repeat loads update.'], ['Organization assignment', 'Creates the item\'s row in an inventory organization — without it the warehouse cannot use the item.']],
            links: ['inv-structure', 'pdh-items']
        }
    ],
    scenario: {
        title: 'Launching 120 new SKUs for a supermarket chain',
        intro: 'A brand owner sends 120 new products by spreadsheet, with its own column names. They must be live in three warehouses before a promotion.',
        win: 'You set it up so it runs the same way next month — and nothing reached a warehouse half-done.',
        lose: 'Some steps would have created rework. Read the feedback, then try again.',
        steps: [
            { text: 'The brand owner\'s file has its own column names and will come again every month. How do you load it?', choices: [{ t: 'An item batch with an import map for this brand owner', ok: true, fb: 'The import map is built once and reused; the batch also gives matching and per-item results.' }, { t: 'Retype the 120 items in Create Item', ok: false, fb: 'Slow, error-prone and needs doing again every month.' }, { t: 'Ask IT to insert the rows into EGP_SYSTEM_ITEMS_B', ok: false, fb: 'Never write to Fusion base tables — it is unsupported and skips every validation.' }] },
            { text: 'Their item class requires a new item request. The batch is loaded. What happens to the items?', choices: [{ t: 'They go into a request: definition by marketing and logistics, then approval', ok: true, fb: 'The request tracks each item through definition and approval.' }, { t: 'They are active at once in every warehouse', ok: false, fb: 'They are not approved yet and are only in the master.' }, { t: 'The batch fails because of the request requirement', ok: false, fb: 'The batch succeeds; the items wait in the request.' }] },
            { text: 'Approval is complete. The Port Louis warehouse still cannot receive the first delivery.', choices: [{ t: 'Assign the items to the Port Louis organization', ok: true, fb: 'Approval does not create the warehouse rows; assignment does.' }, { t: 'Approve the request again', ok: false, fb: 'It is approved; the items are still only in the master.' }, { t: 'Change the master status to Active', ok: false, fb: 'Status is not the problem — the organization row is missing.' }] },
            { text: 'The data team wants descriptions in capitals. 3,000 existing items are not.', choices: [{ t: 'Measure the impact, run the rule as a warning, clean the data, then enforce', ok: true, fb: 'No one is blocked, and the data gets clean before the rule rejects anything.' }, { t: 'Switch a reject rule on today', ok: false, fb: 'Every edit of a non-compliant item would be blocked tomorrow.' }] },
            { text: 'The brand owner sends GTIN barcodes. Where do they go?', choices: [{ t: 'A cross-reference relationship (GTIN) on the item', ok: true, fb: 'Cross-references are searchable, can be made unique and are used by scanning and EDI.' }, { t: 'At the end of the description', ok: false, fb: 'Descriptions are for people; barcodes in them cannot be validated or searched reliably.' }] }
        ]
    }
});
