import '@angular/compiler';
import type { AgentDetail, AppearanceSettings } from '../../../shared/models';
import {
  appearanceFromSettings,
  basicsFromAgent,
  createAppearanceForm,
  createBasicsForm,
  languageLabel,
  languageOptions,
  toAppearancePayload,
  toUpdateAgent,
} from './agent-forms';

const settings = (over: Partial<AppearanceSettings> = {}): AppearanceSettings => ({
  displayName: null,
  primaryColor: '#2f6fe0',
  secondaryColor: '#3cc6a0',
  theme: 'dark',
  background: null,
  bubbleStyle: 'rounded',
  position: 'bottom-right',
  size: 'standard',
  launcherLabel: null,
  welcomeMessage: null,
  showBranding: true,
  brandingText: null,
  orbStyle: 'aurora',
  suggestedQuestions: [],
  ...over,
});

describe('suggested questions in the appearance form', () => {
  it('shows three boxes, filled from the saved questions', () => {
    const value = appearanceFromSettings(settings({ suggestedQuestions: ['What do you do?', 'Pricing?'] }));
    expect(value.suggestedQuestions).toEqual(['What do you do?', 'Pricing?', '']);
  });

  it('shows three empty boxes when the agent was saved before the setting existed', () => {
    const legacy = settings();
    delete (legacy as Partial<AppearanceSettings>).suggestedQuestions;
    expect(appearanceFromSettings(legacy).suggestedQuestions).toEqual(['', '', '']);
  });

  it('saves only the filled-in questions, trimmed', () => {
    const value = appearanceFromSettings(settings());
    value.suggestedQuestions = ['  What do you do?  ', '', 'Book a call'];
    expect(toAppearancePayload(value).suggestedQuestions).toEqual(['What do you do?', 'Book a call']);
  });

  it('rejects a question longer than 80 characters', () => {
    const form = createAppearanceForm();
    form.controls.suggestedQuestions.at(0).setValue('x'.repeat(81));
    expect(form.controls.suggestedQuestions.valid).toBe(false);
  });
});

describe('basics form', () => {
  it('starts in English (US) and needs only a name', () => {
    const form = createBasicsForm();
    form.controls.name.setValue('Ana');
    expect(form.valid).toBe(true);
    expect(toUpdateAgent(form.getRawValue())).toMatchObject({ name: 'Ana', language: 'en-US', contactName: null, contactEmail: null });
  });

  it('saves the contact, trimmed, and rejects a malformed email', () => {
    const form = createBasicsForm();
    form.patchValue({ name: 'Ana', contactName: '  Ana Reyes ', contactEmail: 'ana@example.com' });
    expect(toUpdateAgent(form.getRawValue())).toMatchObject({ contactName: 'Ana Reyes', contactEmail: 'ana@example.com' });
    form.controls.contactEmail.setValue('not-an-email');
    expect(form.controls.contactEmail.valid).toBe(false);
  });

  it('keeps an agent that matches the visitor that way when it is saved again', () => {
    const saved = { name: 'Ana', slug: 'ana', features: [], language: null } as unknown as AgentDetail;
    expect(toUpdateAgent(basicsFromAgent(saved)).language).toBeNull();
  });
});

describe('language choices', () => {
  it('offers English (US), English (UK) and Filipino', () => {
    expect(languageOptions().map((o) => o.label)).toEqual(['English (US)', 'English (UK)', 'Filipino']);
    expect(languageOptions('fil-PH')).toHaveLength(3);
  });

  it('also lists a language saved earlier that is not one of them', () => {
    expect(languageOptions('ja-JP').at(-1)).toEqual({ code: 'ja-JP', label: 'Japanese (Japan)' });
    expect(languageOptions(null).at(-1)).toEqual({ code: '', label: 'Automatic (match the visitor)' });
  });

  it('names a language for display', () => {
    expect(languageLabel('fil-PH')).toBe('Filipino');
    expect(languageLabel(null)).toBe('Automatic (match the visitor)');
  });
});
