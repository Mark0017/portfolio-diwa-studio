import { BadRequestException, Injectable } from '@nestjs/common';
import { cleanText, htmlToText } from '../common/utils/text';

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'markdown', 'csv', 'json', 'html', 'htm'] as const;

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  htm: 'text/html',
};

/** Extracts plain text from uploaded knowledge documents. */
@Injectable()
export class DocumentParserService {
  /** Validates the upload and returns the canonical extension and MIME type. */
  detect(filename: string, buffer: Buffer): { ext: string; mimeType: string } {
    const ext = (filename.split('.').pop() ?? '').toLowerCase();
    if (!SUPPORTED_EXTENSIONS.includes(ext as never)) {
      throw new BadRequestException(`Unsupported file type ".${ext}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}.`);
    }
    if (ext === 'pdf' && buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException('The file is not a valid PDF.');
    }
    if (ext === 'docx' && !(buffer[0] === 0x50 && buffer[1] === 0x4b)) {
      throw new BadRequestException('The file is not a valid DOCX document.');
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
