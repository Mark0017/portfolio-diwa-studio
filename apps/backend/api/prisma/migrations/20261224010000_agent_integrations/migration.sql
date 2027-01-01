-- Apps an agent can act in while it talks with visitors (Slack, Notion, webhooks…).

-- CreateTable
CREATE TABLE "agent_integrations" (
    "id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "when_to_use" VARCHAR(500) NOT NULL,
    "settings" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_used_at" TIMESTAMP(3),
    "last_error" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_integrations_agent_id_idx" ON "agent_integrations"("agent_id");

-- AddForeignKey
ALTER TABLE "agent_integrations" ADD CONSTRAINT "agent_integrations_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same protection as every other table (see the init migration): only the backend can reach it.
ALTER TABLE "agent_integrations" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "agent_integrations" FROM anon, authenticated';
  END IF;
END
$$;
