// Loads environment variables before any other module is evaluated.
// Order: apps/backend/api/.env (when started from the workspace root), then ./.env.
// Variables already set in the process environment always win.
import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const candidates = [resolve(process.cwd(), 'apps/backend/api/.env'), resolve(process.cwd(), '.env')];
for (const path of candidates) {
  if (existsSync(path)) config({ path, quiet: true });
}
