-- ============================================================
-- FUSION ACADEMY (academy/) — progress and the client's integration landscape
-- ============================================================
-- The page creates these tables itself on first use (academy/academy-store.js, ACS.ensure) through ai/executewrite.
-- Run this script only where ai/executewrite is not available to the users.
-- 1) WMS_ACADEMY_PROGRESS: one row per app login x item — LESSON (DONE / OPEN), QUIZ (best score),
--    SCENARIO (best score per course), EXAM (one row per exam taken). Feeds Team progress.
-- 2) WMS_ACADEMY_LANDSCAPE: the systems around Fusion in this implementation (Hub2U, IIP, 3PL / WMS, downstream):
--    direction, objects, channel, frequency, owner, where errors land. Edited on the page (Your landscape).
-- Reads by the page never contain UPDATE / DELETE (columns are changed_*).
-- ============================================================

CREATE TABLE wms_academy_progress (
    app_user    VARCHAR2(100) NOT NULL,
    item_type   VARCHAR2(20)  NOT NULL,
    item_id     VARCHAR2(120) NOT NULL,
    course      VARCHAR2(20),
    status      VARCHAR2(20),
    score       NUMBER,
    detail      VARCHAR2(1000),
    machine     VARCHAR2(100),
    changed_at  DATE DEFAULT SYSDATE,
    CONSTRAINT wms_academy_progress_pk PRIMARY KEY (app_user, item_type, item_id)
);

CREATE TABLE wms_academy_landscape (
    system_code VARCHAR2(40) PRIMARY KEY,
    name        VARCHAR2(200),
    kind        VARCHAR2(40),
    direction   VARCHAR2(20),
    objects     VARCHAR2(1000),
    channel     VARCHAR2(400),
    frequency   VARCHAR2(200),
    owner       VARCHAR2(200),
    errors      VARCHAR2(1000),
    notes       VARCHAR2(2000),
    status      VARCHAR2(20),
    changed_by  VARCHAR2(100),
    changed_at  DATE DEFAULT SYSDATE
);

-- the starter rows (the page shows the same starter list until one is saved)
INSERT INTO wms_academy_landscape (system_code, name, kind, direction, objects, channel, frequency, owner, errors, notes, status, changed_by)
SELECT 'HUB2U', 'Hub2U', 'Integration hub', 'BOTH', 'Items, on-hand, inventory transactions (to confirm)', 'To confirm (OIC / REST / FBDI / files)', 'To confirm', 'To confirm', 'Where do rejected messages land, and who reprocesses them?', 'Fill in from the integration specification.', 'TO_CONFIRM', 'SYSTEM' FROM dual
UNION ALL SELECT 'IIP', 'IIP', 'Integration platform', 'BOTH', 'To confirm', 'To confirm', 'To confirm', 'To confirm', 'To confirm', 'Fill in from the integration specification.', 'TO_CONFIRM', 'SYSTEM' FROM dual
UNION ALL SELECT '3PL_WMS', '3PL / external WMS', 'Warehouse', 'BOTH', 'Outbound: shipment requests / expected receipts. Inbound: ship confirmations, receipts, adjustments, stock snapshot', 'To confirm', 'To confirm', 'To confirm', 'Inventory: pending transactions; Receiving: receipts interface; Shipping: shipment interface', 'Reconcile Fusion on-hand with the 3PL stock file daily (Simulators > Stock reconciliation).', 'TO_CONFIRM', 'SYSTEM' FROM dual
UNION ALL SELECT 'DOWNSTREAM', 'Downstream applications', 'Consumers', 'OUT', 'Item master, prices, on-hand / availability, costs', 'BI Publisher extracts, OTBI, REST, business events (to confirm)', 'To confirm', 'To confirm', 'To confirm', NULL, 'TO_CONFIRM', 'SYSTEM' FROM dual;

COMMIT;
