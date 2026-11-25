-- Data migration: переводим сканы приказов из категории APPLICATION в ORDER
UPDATE "Document"
SET "category" = 'ORDER', "updatedAt" = CURRENT_TIMESTAMP
WHERE "category" = 'APPLICATION'
  AND (
    "id" IN (SELECT "hireOrderDocId" FROM "Employee" WHERE "hireOrderDocId" IS NOT NULL)
    OR "id" IN (SELECT "fireOrderDocId" FROM "Employee" WHERE "fireOrderDocId" IS NOT NULL)
    OR "id" IN (SELECT "admissionOrderDocId" FROM "Child" WHERE "admissionOrderDocId" IS NOT NULL)
    OR "id" IN (SELECT "dismissalOrderDocId" FROM "Child" WHERE "dismissalOrderDocId" IS NOT NULL)
  );

-- Backfill: переносим приказы о приёме сотрудников в реестр приказов SchoolOrder
WITH hire_candidates AS (
  SELECT
    e."id",
    e."firstName",
    e."lastName",
    e."hireOrderNumber",
    e."hireOrderDate",
    e."hireDate",
    e."hireOrderDocId",
    ROW_NUMBER() OVER (PARTITION BY e."hireOrderDocId" ORDER BY e."id") AS doc_rn
  FROM "Employee" e
  WHERE (NULLIF(trim(e."hireOrderNumber"), '') IS NOT NULL OR e."hireOrderDocId" IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM "SchoolOrder" s WHERE s."employeeId" = e."id" AND s."type" = 'HIRE'::"OrderType"
    )
)
INSERT INTO "SchoolOrder" (
  "number",
  "title",
  "type",
  "status",
  "orderDate",
  "effectiveDate",
  "signedAt",
  "employeeId",
  "documentId",
  "createdAt",
  "updatedAt"
)
SELECT
  COALESCE(NULLIF(trim(c."hireOrderNumber"), ''), 'Б/Н'),
  'Приказ о приёме на работу: ' || c."lastName" || ' ' || c."firstName",
  'HIRE'::"OrderType",
  'SIGNED'::"OrderStatus",
  COALESCE(c."hireOrderDate", c."hireDate", CURRENT_TIMESTAMP),
  c."hireDate",
  COALESCE(c."hireOrderDate", c."hireDate", CURRENT_TIMESTAMP),
  c."id",
  CASE
    WHEN c."hireOrderDocId" IS NOT NULL
      AND c.doc_rn = 1
      AND EXISTS (SELECT 1 FROM "Document" d WHERE d."id" = c."hireOrderDocId")
      AND NOT EXISTS (SELECT 1 FROM "SchoolOrder" s2 WHERE s2."documentId" = c."hireOrderDocId")
    THEN c."hireOrderDocId"
    ELSE NULL
  END,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM hire_candidates c;

-- Backfill: переносим приказы об увольнении сотрудников в реестр приказов SchoolOrder
WITH fire_candidates AS (
  SELECT
    e."id",
    e."firstName",
    e."lastName",
    e."fireOrderNumber",
    e."fireOrderDate",
    e."fireDate",
    e."updatedAt",
    e."fireOrderDocId",
    ROW_NUMBER() OVER (PARTITION BY e."fireOrderDocId" ORDER BY e."id") AS doc_rn
  FROM "Employee" e
  WHERE (NULLIF(trim(e."fireOrderNumber"), '') IS NOT NULL OR e."fireOrderDocId" IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM "SchoolOrder" s WHERE s."employeeId" = e."id" AND s."type" = 'FIRE'::"OrderType"
    )
)
INSERT INTO "SchoolOrder" (
  "number",
  "title",
  "type",
  "status",
  "orderDate",
  "effectiveDate",
  "signedAt",
  "employeeId",
  "documentId",
  "createdAt",
  "updatedAt"
)
SELECT
  COALESCE(NULLIF(trim(c."fireOrderNumber"), ''), 'Б/Н'),
  'Приказ об увольнении: ' || c."lastName" || ' ' || c."firstName",
  'FIRE'::"OrderType",
  'SIGNED'::"OrderStatus",
  COALESCE(c."fireOrderDate", c."fireDate", c."updatedAt", CURRENT_TIMESTAMP),
  COALESCE(c."fireDate", c."fireOrderDate"),
  COALESCE(c."fireOrderDate", c."fireDate", c."updatedAt", CURRENT_TIMESTAMP),
  c."id",
  CASE
    WHEN c."fireOrderDocId" IS NOT NULL
      AND c.doc_rn = 1
      AND EXISTS (SELECT 1 FROM "Document" d WHERE d."id" = c."fireOrderDocId")
      AND NOT EXISTS (SELECT 1 FROM "SchoolOrder" s2 WHERE s2."documentId" = c."fireOrderDocId")
    THEN c."fireOrderDocId"
    ELSE NULL
  END,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM fire_candidates c;
