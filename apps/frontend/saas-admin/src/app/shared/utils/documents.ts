/** Matches the API's document parser (document-parser.service.ts). */
const EXTENSIONS = ['pdf', 'docx', 'xlsx', 'txt', 'md', 'markdown', 'csv', 'json', 'html', 'htm'];
const OLD_OFFICE: Record<string, string> = { doc: 'docx', xls: 'xlsx' };
const MAX_BYTES = 10 * 1024 * 1024;

export const ACCEPTED_FILES = EXTENSIONS.map((ext) => `.${ext}`).join(',');
export const DOCUMENT_TYPES = 'PDF, Word (.docx), Excel (.xlsx), text, Markdown or CSV';
export const MAX_DOCUMENTS = 25;

/** A file or a written note, waiting to be saved to an agent. */
export type DraftDocument = { id: string; name: string } & ({ file: File; content?: never } | { content: string; file?: never });

/** Why a file cannot be used, or null when it can. */
export function documentProblem(file: File): string | null {
  const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase() ?? '';
  if (OLD_OFFICE[ext]) return `${file.name}: old .${ext} files can't be read. Save it as .${OLD_OFFICE[ext]} first.`;
  if (!EXTENSIONS.includes(ext)) return `${file.name}: this type of file is not supported.`;
  if (!file.size) return `${file.name}: the file is empty.`;
  if (file.size > MAX_BYTES) return `${file.name}: the file is larger than 10 MB.`;
  return null;
}

/** Adds files to a list, leaving out those that cannot be used or are already in it. */
export function addFiles(current: readonly DraftDocument[], files: readonly File[]): { documents: DraftDocument[]; problems: string[] } {
  const documents = [...current];
  const problems: string[] = [];
  for (const file of files) {
    const problem = documentProblem(file);
    if (problem) {
      problems.push(problem);
    } else if (documents.some((d) => d.file?.name === file.name && d.file.size === file.size)) {
      continue;
    } else if (documents.length >= MAX_DOCUMENTS) {
      problems.push(`Select up to ${MAX_DOCUMENTS} documents. The rest were not added.`);
      break;
    } else {
      documents.push({ id: crypto.randomUUID(), name: file.name, file });
    }
  }
  return { documents, problems };
}
