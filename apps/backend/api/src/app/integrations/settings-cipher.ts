import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export type IntegrationSettings = Record<string, string>;

const keyFrom = (secret: string) => Buffer.from(hkdfSync('sha256', secret, '', 'agent-integration-settings', 32));

/** Encrypts an integration's keys and options for storage (AES-256-GCM, so altering them is detected). */
export function sealSettings(settings: IntegrationSettings, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(settings), 'utf8'), cipher.final()]);
  return ['v1', ...[iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url'))].join('.');
}

/** Throws when the value was altered or was stored with another secret. */
export function openSettings(stored: string, secret: string): IntegrationSettings {
  const [, iv, tag, data] = stored.split('.').map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')) as IntegrationSettings;
}
