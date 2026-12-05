/**
 * Creates (or finds) the single owner account in Supabase Auth and prints its user id,
 * which goes into OWNER_USER_ID. Run it once from your own terminal:
 *
 *   npx tsx apps/backend/api/src/scripts/bootstrap-owner.ts --email you@example.com
 *
 * Options:
 *   --email <address>     Owner email (or OWNER_EMAIL).
 *   --generate-password   Create the account with a strong random password and print it once.
 *   --reset-password      Set a new password on an existing account.
 *
 * The password is read from OWNER_PASSWORD or typed at a hidden prompt; it is never logged.
 * Requires SUPABASE_URL and SUPABASE_SECRET_KEY (or the legacy SUPABASE_SERVICE_ROLE_KEY),
 * read from apps/backend/api/.env.
 * Creating users through the admin API works even when public sign-ups are disabled,
 * which is the intended setup: nobody else can register.
 */
import '../load-env';
import { createClient, type User } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';

const MIN_PASSWORD_LENGTH = 12;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : undefined;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

/** Reads a line without echoing it (falls back to a visible prompt when stdin is not a TTY). */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      const rl = createInterface({ input: stdin, output: process.stdout });
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      });
      return;
    }
    process.stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (char: string) => {
      if (char === '\r' || char === '\n' || char === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        process.stdout.write('\n');
        resolve(value);
      } else if (char === '\u0003') {
        process.stdout.write('\n');
        process.exit(130);
      } else if (char === '\u007f' || char === '\b') {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function readPassword(): Promise<{ password: string; generated: boolean }> {
  if (flag('generate-password')) {
    return { password: randomBytes(18).toString('base64url'), generated: true };
  }
  const fromEnv = process.env['OWNER_PASSWORD'];
  const password = fromEnv && fromEnv.length ? fromEnv : await promptHidden('Owner password: ');
  if (password.length < MIN_PASSWORD_LENGTH) fail(`Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (!fromEnv) {
    const confirm = await promptHidden('Repeat password: ');
    if (confirm !== password) fail('The passwords do not match.');
  }
  return { password, generated: false };
}

async function findUserByEmail(
  admin: ReturnType<typeof createClient>['auth']['admin'],
  email: string,
): Promise<User | undefined> {
  const perPage = 200;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.listUsers({ page, perPage });
    if (error) fail(`Could not list users: ${error.message}`);
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match;
    if (data.users.length < perPage) return undefined;
  }
  return undefined;
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL']?.trim().replace(/\/+$/, '');
  const serviceKey = (process.env['SUPABASE_SECRET_KEY'] || process.env['SUPABASE_SERVICE_ROLE_KEY'])?.trim();
  if (!url || !serviceKey) {
    fail('Set SUPABASE_URL and SUPABASE_SECRET_KEY in apps/backend/api/.env first.');
  }

  const email = (arg('email') ?? process.env['OWNER_EMAIL'] ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('Pass the owner email with --email you@example.com (or set OWNER_EMAIL).');
  }

  const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const admin = supabase.auth.admin;

  let user = await findUserByEmail(admin, email);
  let generatedPassword: string | undefined;

  if (user) {
    console.log(`\nFound an existing Supabase user for ${email}.`);
    if (flag('reset-password') || flag('generate-password')) {
      const { password, generated } = await readPassword();
      const { error } = await admin.updateUserById(user.id, { password, email_confirm: true });
      if (error) fail(`Could not update the password: ${error.message}`);
      if (generated) generatedPassword = password;
      console.log('Password updated.');
    }
  } else {
    console.log(`\nCreating the owner account for ${email}.`);
    const { password, generated } = await readPassword();
    const { data, error } = await admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) fail(`Could not create the user: ${error?.message ?? 'unknown error'}`);
    user = data.user;
    if (generated) generatedPassword = password;
    console.log('Account created (email marked as confirmed).');
  }

  console.log('\n────────────────────────────────────────────');
  console.log(` OWNER_USER_ID=${user.id}`);
  console.log('────────────────────────────────────────────');
  if (generatedPassword) {
    console.log(`\nGenerated password (shown once, store it in your password manager):\n  ${generatedPassword}`);
  }

  const current = process.env['OWNER_USER_ID']?.trim();
  if (current && current !== user.id) {
    console.log(`\n⚠ OWNER_USER_ID is currently set to a different id (${current}). Update it.`);
  } else if (!current) {
    console.log('\nNext: put the line above in apps/backend/api/.env and restart the API.');
  } else {
    console.log('\nOWNER_USER_ID already matches this account.');
  }
  console.log('Also make sure public sign-ups are disabled in Supabase (Authentication → Sign In / Providers).\n');
}

main().catch((error: unknown) => fail((error as Error).message ?? String(error)));
