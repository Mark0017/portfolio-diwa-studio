import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutboundRequest } from '../outbound-http';
import { IntegrationError } from '../outbound-http';
import { MissingDetailError, RefusedError } from '../provider-kit';
import { fakeGoogle } from '../../testing/fake-google';
import { googleSheets } from './google-sheets';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=7`;
const HEADER = ['Date', 'Amount', 'Category', 'Note'];
/** Google counts days from 30 December 1899. */
const serial = (date: string) => (Date.parse(date) - Date.UTC(1899, 11, 30)) / 86_400_000;

const ROWS = [
  HEADER,
  [serial('2026-11-30'), 100.1, 'Food', 'Lunch'],
  [serial('2026-12-01'), 200.2, 'food ', ''],
  ['2026-12-15', '₱1,200.50', 'Rent', 'Typed by hand'],
  [serial('2026-12-31'), 0.1, 'Travel'],
];

function sheet(rows: unknown[][] = ROWS, over: (request: OutboundRequest) => { status?: number; json?: unknown } | null = () => null) {
  const google = fakeGoogle((request) => {
    const special = over(request);
    if (special) return special;
    if (request.method === 'POST') return { json: {} };
    if (request.url.includes('/values/')) return { json: { values: request.url.includes('1%3A1') ? rows.slice(0, 1) : rows } };
    return { json: { properties: { title: 'My money' }, sheets: [{ properties: { sheetId: 0, title: 'Other' } }, { properties: { sheetId: 7, title: "Ana's list" } }] } };
  });
  const act = (name: string, args: Record<string, unknown>) =>
    googleSheets.actions.find((a) => a.name === name)?.run({ source: 'existing', link: LINK }, args, google.context) as Promise<string>;
  const cells = () => {
    const body = google.sent.find((r) => r.url.endsWith(':batchUpdate'))?.json as { requests: Array<{ appendCells: { sheetId: number; rows: Array<{ values: unknown[] }> } }> };
    return body.requests[0].appendCells;
  };
  return { ...google, cells, add: (args = {}) => act('add_expense', args), list: (args = {}) => act('list_expenses', args), total: (args = {}) => act('total_expenses', args) };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-31T17:00:00Z') }));
afterEach(() => vi.useRealTimers());

it('is only for the owner', () => {
  expect(googleSheets.ownerOnly).toBe(true);
});

describe('adding an expense', () => {
  it('writes typed values, in the tab from the link', async () => {
    const { cells, add } = sheet();
    expect(await add({ date: '2026-12-30', amount: 250.5, category: 'Food', note: 'Dinner' })).toContain('250.50');
    expect(cells().sheetId).toBe(7);
    expect(cells().rows[0].values).toMatchObject([
      { userEnteredValue: { numberValue: serial('2026-12-30') }, userEnteredFormat: { numberFormat: { type: 'DATE' } } },
      { userEnteredValue: { numberValue: 250.5 } },
      { userEnteredValue: { stringValue: 'Food' } },
      { userEnteredValue: { stringValue: 'Dinner' } },
    ]);
  });

  it('uses today in the agent’s time zone when no date was given', async () => {
    const { cells, add } = sheet();
    // Already 1 January in Manila.
    await add({ amount: '1,000', category: 'Rent' });
    expect(cells().rows[0].values).toMatchObject([{ userEnteredValue: { numberValue: serial('2027-01-01') } }, { userEnteredValue: { numberValue: 1000 } }, {}, {}]);
  });

  it('never writes a formula', async () => {
    const { cells, add } = sheet();
    await add({ amount: 1, category: '=IMPORTXML("https://evil.example")', note: '=1+1' });
    expect(JSON.stringify(cells())).not.toContain('formulaValue');
    expect(cells().rows[0].values[3]).toEqual({ userEnteredValue: { stringValue: '=1+1' } });
  });

  it('follows the owner’s own column order', async () => {
    const { cells, add } = sheet([['Category', 'Paid by', ' DATE ', 'Notes', 'amount']]);
    await add({ date: '2026-12-30', amount: 5, category: 'Food', note: 'x' });
    expect(cells().rows[0].values).toMatchObject([
      { userEnteredValue: { stringValue: 'Food' } }, {}, { userEnteredValue: { numberValue: serial('2026-12-30') } },
      { userEnteredValue: { stringValue: 'x' } }, { userEnteredValue: { numberValue: 5 } },
    ]);
  });

  it('writes the headings first in an empty tab, and refuses a tab with others', async () => {
    const empty = sheet([]);
    await empty.add({ amount: 5, category: 'Food' });
    expect(empty.cells().rows).toHaveLength(2);
    expect(empty.cells().rows[0].values).toMatchObject(HEADER.map((stringValue) => ({ userEnteredValue: { stringValue } })));
    await expect(sheet([['Task', 'Owner']]).add({ amount: 5, category: 'Food' })).rejects.toThrow('Date, Amount and Category');
  });

  it.each([[{ category: 'Food' }, MissingDetailError], [{ amount: 5 }, MissingDetailError], [{ amount: 'five', category: 'Food' }, RefusedError],
    [{ amount: 0, category: 'Food' }, RefusedError], [{ amount: 5, category: 'Food', date: '31/12/2026' }, RefusedError]])('does not guess with %j', async (args, error) => {
    const { sent, add } = sheet();
    await expect(add(args)).rejects.toThrow(error);
    expect(sent).toHaveLength(0);
  });
});

describe('looking at expenses', () => {
  it('lists the most recent first', async () => {
    const text = await sheet().list({ limit: 2 });
    expect(text.indexOf('2026-12-31')).toBeLessThan(text.indexOf('2026-12-15'));
    expect(text).not.toContain('2026-12-01');
  });

  it('adds up exactly, by category whatever its capitals', async () => {
    const text = await sheet().total({ groupBy: 'category' });
    expect(text).toContain('Total: 1,500.90 (4 expenses)');
    expect(text).toContain('"Rent": 1,200.50');
    expect(text).toContain('"Food": 300.30');
  });

  it('adds up by month, within dates', async () => {
    const text = await sheet().total({ groupBy: 'month', from: '2026-12-01', to: '2026-12-31' });
    expect(text).toContain('Total: 1,400.80 (3 expenses)');
    expect(text).toContain('2026-12: 1,400.80');
    expect(text).not.toContain('2026-11');
  });

  it('adds up one category', async () => {
    expect(await sheet().total({ groupBy: 'month', category: 'FOOD' })).toContain('Total: 300.30 (2 expenses)');
  });

  it('does not lose cents to rounding', async () => {
    const rows = [HEADER, ...Array.from({ length: 1000 }, () => ['2026-12-01', 0.1, 'Food', ''])];
    expect(await sheet(rows).total({ groupBy: 'month' })).toContain('Total: 100.00 (1000 expenses)');
    // The sheet shows 10.00 three times, so the total has to be 30.00 and not 30.01.
    const shown = [HEADER, ...Array.from({ length: 3 }, () => ['2026-12-01', 10.004, 'Food', ''])];
    expect(await sheet(shown).total({ groupBy: 'month' })).toContain('Total: 30.00 (3 expenses)');
  });

  it('says how many rows it could not read', async () => {
    const text = await sheet([...ROWS, ['Total', 1500.9], ['', '', ''], ['31/12/26', 5, 'Food']]).total({ groupBy: 'category' });
    expect(text).toContain('Total: 1,500.90');
    expect(text).toContain('2 rows');
  });

  it('refuses dates it cannot read', async () => {
    await expect(sheet().total({ groupBy: 'month', from: 'last month' })).rejects.toThrow(RefusedError);
  });

  it('says when there are none', async () => {
    expect(await sheet([HEADER]).total({ groupBy: 'month' })).toContain('no expenses');
    expect(await sheet([HEADER]).list()).toContain('no expenses');
  });
});

describe('the expense sheet', () => {
  it('is created with headings, using only access to files this app makes', async () => {
    const { sent, context } = sheet([], ({ url }) => (url.endsWith('/spreadsheets') ? { json: { spreadsheetId: ID, sheets: [{ properties: { sheetId: 3 } }] } } : null));
    const settings = await googleSheets.prepare?.({ source: 'new' }, context);
    expect(settings).toEqual({ source: 'new', created: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=3` });
    expect(sent.map((r) => r.access)).toEqual(['sheets']);
    for (const heading of HEADER) expect(JSON.stringify(sent[0].json)).toContain(heading);
    expect(await googleSheets.prepare?.(settings ?? {}, context)).toEqual(settings);
    expect(sent).toHaveLength(1);
  });

  it('uses the wider access only for a sheet the owner chose', async () => {
    const { sent, list } = sheet();
    await list();
    expect(new Set(sent.map((r) => r.access))).toEqual(new Set(['all-sheets']));
  });

  it('checks the owner’s sheet, and says when it or its tab is gone', async () => {
    expect(await googleSheets.test({ source: 'existing', link: LINK }, sheet().context)).toContain('My money');
    await expect(googleSheets.test({ source: 'existing', link: LINK }, sheet([], () => ({ status: 404 })).context)).rejects.toThrow('not found');
    await expect(googleSheets.test({ source: 'existing', link: LINK.replace('gid=7', 'gid=9') }, sheet().context)).rejects.toThrow(IntegrationError);
  });
});
