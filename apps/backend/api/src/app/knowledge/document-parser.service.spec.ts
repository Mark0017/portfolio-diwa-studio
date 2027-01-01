import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DocumentParserService, sheetText } from './document-parser.service';

const parser = new DocumentParserService();
const workbook = readFileSync(join(import.meta.dirname, '../testing/files/profile.xlsx'));

describe('DocumentParserService with Excel files', () => {
  it('accepts an .xlsx file', () => {
    expect(parser.detect('My Profile.XLSX', workbook)).toEqual({
      ext: 'xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  });

  it('rejects a file that is only named .xlsx', () => {
    expect(() => parser.detect('fake.xlsx', Buffer.from('hello'))).toThrow('not a valid Excel');
  });

  it('tells the owner how to fix an old .xls file', () => {
    expect(() => parser.detect('old.xls', Buffer.from('x'))).toThrow('.xlsx');
  });

  it('reads every sheet, with dates as dates', async () => {
    const text = await parser.extract(workbook, 'xlsx');
    expect(text).toContain('Sheet: Profile');
    expect(text).toContain('Name | Sample Person');
    expect(text).toContain('Available from | 2027-02-01');
    expect(text).toContain('Sheet: Services');
  });

  it("puts the column titles on each row of a table, so a row still makes sense on its own", async () => {
    const text = await parser.extract(workbook, 'xlsx');
    expect(text).toContain('Service: Logo design; Price: 4500.5; Days: 7');
    expect(text).toContain('Service: Website; Price: 25000; Days: 30');
  });

  it('leaves out empty sheets', async () => {
    expect(await parser.extract(workbook, 'xlsx')).not.toContain('Sheet: Empty');
  });

  it('finds the column titles when the table starts below an empty row', () => {
    expect(sheetText('Prices', [[null, null, null], ['Item', 'Price', 'Unit'], ['Rice', 50, 'kg']])).toContain('Item: Rice; Price: 50; Unit: kg');
  });

  it('does not take a list of labels and values for a table', () => {
    expect(sheetText('Me', [['Name', 'Ana'], ['City', 'Cebu']])).toContain('Name | Ana');
  });
});
