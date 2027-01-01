CREATE TABLE "agent_model_keys" (
    "agent_id" UUID NOT NULL REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "channel" "ConversationChannel" NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "model" VARCHAR(100),
    "sealed_key" TEXT NOT NULL,
    PRIMARY KEY ("agent_id", "channel")
);

ALTER TABLE "agent_model_keys" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "agent_model_keys" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "agent_model_keys" FROM authenticated;
  END IF;
END
$$;
