-- Language becomes a setting of the agent itself (chat and voice), and each agent gets an
-- admin-only contact. Additive only: no existing column is changed or dropped.

-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "contact_email" VARCHAR(320),
ADD COLUMN     "contact_name" VARCHAR(120),
ADD COLUMN     "language" VARCHAR(20);

-- Keep the language already chosen under Voice settings.
UPDATE "agents" AS a
SET "language" = c."voice"->>'languageCode'
FROM "agent_configurations" AS c
WHERE c."agent_id" = a."id"
  AND length(c."voice"->>'languageCode') BETWEEN 1 AND 20;
