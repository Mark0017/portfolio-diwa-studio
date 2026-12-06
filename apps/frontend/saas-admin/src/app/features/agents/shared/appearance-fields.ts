import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ColorField } from '../../../shared/ui/color-field';
import { fieldError, type AppearanceForm, type AppearanceValue } from './agent-forms';
import { WidgetPreview } from './widget-preview';

/** Look and feel of the widget and orb, with a live preview beside the fields. */
@Component({
  selector: 'app-appearance-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ColorField, WidgetPreview],
  templateUrl: './appearance-fields.html',
})
export class AppearanceFields {
  readonly group = input.required<AppearanceForm>();
  readonly agentName = input('');
  readonly avatarUrl = input<string | null>(null);
  /** Voice is on: the launcher defaults to "Talk to …" instead of "Chat with …". */
  readonly voiceEnabled = input(false);

  protected readonly value = signal<AppearanceValue | null>(null);
  protected readonly questionControls = computed(() => this.group().controls.suggestedQuestions.controls);
  protected readonly questionsTooLong = computed(() => {
    this.value(); // re-check on every edit
    return this.group().controls.suggestedQuestions.controls.some((c) => c.hasError('maxlength'));
  });
  protected readonly defaultLauncherLabel = computed(
    () => `${this.voiceEnabled() ? 'Talk to' : 'Chat with'} ${this.value()?.displayName.trim() || this.agentName() || 'your agent'}`,
  );
  protected readonly questionPlaceholders = ['What can you help me with?', 'How does pricing work?', 'Can I book a call?'];

  protected readonly themes = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'auto', label: 'Match visitor' },
  ] as const;
  protected readonly bubbles = [
    { value: 'rounded', label: 'Rounded' },
    { value: 'soft', label: 'Soft' },
    { value: 'square', label: 'Square' },
  ] as const;
  protected readonly sizes = [
    { value: 'compact', label: 'Compact' },
    { value: 'standard', label: 'Standard' },
    { value: 'large', label: 'Large' },
  ] as const;
  protected readonly orbStyles = [
    { value: 'aurora', label: 'Aurora', hint: 'Soft glowing gradient' },
    { value: 'pulse', label: 'Pulse', hint: 'Breathing rings' },
    { value: 'minimal', label: 'Minimal', hint: 'Solid, calm' },
  ] as const;

  constructor() {
    effect((onCleanup) => {
      const group = this.group();
      this.value.set(group.getRawValue());
      const sub = group.valueChanges.subscribe(() => this.value.set(group.getRawValue()));
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected error(name: 'displayName' | 'launcherLabel' | 'welcomeMessage' | 'brandingText', label: string): string | null {
    return fieldError(this.group().controls[name], label);
  }
}
