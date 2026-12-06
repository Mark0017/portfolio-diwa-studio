import '@angular/compiler';
import type { AppearanceSettings } from '../../../shared/models';
import { appearanceFromSettings, createAppearanceForm, toAppearancePayload } from './agent-forms';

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
