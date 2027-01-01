import { describe, expect, it } from 'vitest';
import { sanitizeAppearance } from './agent-settings';

describe('sanitizeAppearance colours', () => {
  // The admin, widget and orb all default to the DIWA blue and teal.
  it('defaults to the DIWA brand colours', () => {
    expect(sanitizeAppearance({})).toMatchObject({ primaryColor: '#2f6fe0', secondaryColor: '#3cc6a0' });
  });
});

describe('sanitizeAppearance suggestedQuestions', () => {
  it('defaults to no suggested questions', () => {
    expect(sanitizeAppearance({}).suggestedQuestions).toEqual([]);
  });

  it('keeps the first three non-empty questions, trimmed', () => {
    const input = { suggestedQuestions: ['  What are your hours?  ', '', 'Book an appointment', 'Pricing?', 'Fourth one'] };
    expect(sanitizeAppearance(input).suggestedQuestions).toEqual(['What are your hours?', 'Book an appointment', 'Pricing?']);
  });

  it('drops non-strings and cuts questions to 80 characters', () => {
    const long = 'x'.repeat(90);
    const input = { suggestedQuestions: [42, null, long] };
    expect(sanitizeAppearance(input).suggestedQuestions).toEqual(['x'.repeat(80)]);
  });

  it('ignores a value that is not a list', () => {
    expect(sanitizeAppearance({ suggestedQuestions: 'What are your hours?' }).suggestedQuestions).toEqual([]);
  });
});
