import { addFiles, documentProblem, MAX_DOCUMENTS } from './documents';

const file = (name: string, size = 100): File => ({ name, size }) as File;

describe('documentProblem', () => {
  it.each(['cv.pdf', 'CV.DOCX', 'prices.xlsx', 'notes.txt', 'about.md', 'list.csv'])('accepts %s', (name) => {
    expect(documentProblem(file(name))).toBeNull();
  });

  it.each([
    ['photo.png', 'not supported'],
    ['old.xls', '.xlsx'],
    ['old.doc', '.docx'],
    ['resume', 'not supported'],
  ])('refuses %s', (name, reason) => {
    expect(documentProblem(file(name))).toContain(reason);
  });

  it('refuses empty files and files over 10 MB', () => {
    expect(documentProblem(file('a.pdf', 0))).toContain('empty');
    expect(documentProblem(file('a.pdf', 10 * 1024 * 1024))).toBeNull();
    expect(documentProblem(file('a.pdf', 10 * 1024 * 1024 + 1))).toContain('10 MB');
  });
});

describe('addFiles', () => {
  it('keeps the good files and explains the others', () => {
    const { documents, problems } = addFiles([], [file('cv.pdf'), file('photo.png')]);
    expect(documents.map((d) => d.name)).toEqual(['cv.pdf']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('photo.png');
  });

  it('skips a file that is already in the list', () => {
    const first = addFiles([], [file('cv.pdf')]).documents;
    expect(addFiles(first, [file('cv.pdf'), file('cv.pdf', 200)]).documents).toHaveLength(2);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: MAX_DOCUMENTS + 3 }, (_, i) => file(`${i}.txt`));
    const { documents, problems } = addFiles([], many);
    expect(documents).toHaveLength(MAX_DOCUMENTS);
    expect(problems.join(' ')).toContain(String(MAX_DOCUMENTS));
  });
});
