-- The Google account behind the Gmail, Calendar and Sheets integrations (at most one row).

-- CreateTable
CREATE TABLE "google_accounts" (
    "id" VARCHAR(20) NOT NULL DEFAULT 'owner',
    "email" VARCHAR(320) NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tokens" TEXT NOT NULL,
    "needs_reconnect" BOOLEAN NOT NULL DEFAULT false,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "google_accounts_pkey" PRIMARY KEY ("id")
);

-- Same protection as every other table (see the init migration): only the backend can reach it.
ALTER TABLE "google_accounts" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "google_accounts" FROM anon, authenticated';
  END IF;
END
$$;
