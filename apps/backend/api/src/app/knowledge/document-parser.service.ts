import { BadRequestException, Injectable } from '@nestjs/common';
import { cleanText, htmlToText } from '../common/utils/text';

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'txt', 'md', 'markdown', 'csv', 'json', 'html', 'htm'] as const;

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  htm: 'text/html',
};

/** Formats from before Office 2007, which cannot be read, and what to save them as. */
const OLD_OFFICE: Record<string, string> = { doc: 'docx', xls: 'xlsx' };

/** Extracts plain text from uploaded knowledge documents. */
@Injectable()
export class DocumentParserService {
  /** Validates the upload and returns the canonical extension and MIME type. */
  detect(filename: string, buffer: Buffer): { ext: string; mimeType: string } {
    const ext = (filename.split('.').pop() ?? '').toLowerCase();
    if (OLD_OFFICE[ext]) {
      throw new BadRequestException(`Old ".${ext}" files cannot be read. Save it as .${OLD_OFFICE[ext]} and upload that.`);
    }
    if (!SUPPORTED_EXTENSIONS.includes(ext as never)) {
      throw new BadRequestException(`Unsupported file type ".${ext}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}.`);
    }
    if (ext === 'pdf' && buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException('The file is not a valid PDF.');
    }
    // Word and Excel files are zip archives.
    if ((ext === 'docx' || ext === 'xlsx') && !(buffer[0] === 0x50 && buffer[1] === 0x4b)) {
      throw new BadRequestException(`The file is not a valid ${ext === 'docx' ? 'Word' : 'Excel'} document.`);
    }
    return { ext, mimeType: MIME_BY_EXT[ext] };
  }

  async extract(buffer: Buffer, ext: string): Promise<string> {
    switch (ext) {
      case 'pdf': {
        const { extractText, getDocumentProxy } = await import('unpdf');
        const pdf = await getDocumentProxy(new Uint8Array(buffer));
        const { text } = await extractText(pdf, { mergePages: true });
        return cleanText(text);
      }
      case 'docx': {
        const mammoth = await import('mammoth');
        const result = await (mammoth.default ?? mammoth).extractRawText({ buffer });
        return cleanText(result.value);
      }
      case 'xlsx': {
        const { default: readExcelFile } = await import('read-excel-file/node');
        const sheets = await readExcelFile(buffer, { worker: false });
        return cleanText(sheets.map(({ sheet, data }) => sheetText(sheet, data)).filter(Boolean).join('\n\n'));
      }
      case 'html':
      case 'htm': {
        const { title, text } = htmlToText(buffer.toString('utf8'));
        return title ? `${title}\n\n${text}` : text;
      }
      case 'json': {
        const raw = buffer.toString('utf8');
        try {
          return cleanText(JSON.stringify(JSON.parse(raw), null, 2));
        } catch {
          return cleanText(raw);
        }
      }
      default:
        return cleanText(buffer.toString('utf8'));
    }
  }
}

/**
 * One sheet as text, a paragraph per row so chunking never splits a row. Rows of a table repeat
 * the column titles, because a row may be retrieved without the first one.
 */
export function sheetText(name: string, data: readonly (readonly unknown[])[]): string {
  const filled = data.filter((row) => row.some((value) => cellText(value)));
  if (!filled.length) return '';
  const rows = filled.map((row) => row.map(cellText));
  const [titles, ...rest] = rows;
  // Two columns are more often a list of labels and values ("Email | me@…") than a table.
  const isTable = titles.length >= 3 && titles.every((t, i) => t && typeof filled[0][i] === 'string') && new Set(titles).size === titles.length;
  const lines = isTable && rest.length
    ? rest.map((row) => row.map((value, i) => value && `${titles[i]}: ${value}`).filter(Boolean).join('; '))
    : rows.map((row) => row.filter(Boolean).join(' | '));
  return [`Sheet: ${name}`, ...lines].join('\n\n');
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().replace('T00:00:00.000Z', '').replace(/:\d\d\.\d{3}Z$/, '').replace('T', ' ');
  return String(value).replace(/\s+/g, ' ').trim();
}
