import { describe, expect, it } from 'vitest';
import { openSettings, sealSettings } from './settings-cipher';

const SECRET = 'a-server-secret-that-is-32-characters-or-more';
const settings = { token: 'ntn_very-secret', databaseId: 'abc' };

describe('settings cipher', () => {
  it('gives back what was stored', () => {
    expect(openSettings(sealSettings(settings, SECRET), SECRET)).toEqual(settings);
  });

  it('stores nothing readable, and never the same text twice', () => {
    const stored = sealSettings(settings, SECRET);
    expect(stored).not.toContain('ntn_very-secret');
    expect(Buffer.from(stored.split('.').at(-1) ?? '', 'base64url').toString()).not.toContain('ntn_');
    expect(sealSettings(settings, SECRET)).not.toBe(stored);
  });

  it('refuses a value that was altered or written with another secret', () => {
    const stored = sealSettings(settings, SECRET);
    const altered = stored.slice(0, -2) + (stored.endsWith('AA') ? 'BB' : 'AA');
    expect(() => openSettings(altered, SECRET)).toThrow();
    expect(() => openSettings(stored, `${SECRET}!`)).toThrow();
  });
});
