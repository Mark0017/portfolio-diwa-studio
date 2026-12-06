import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { INSTRUCTION_FIELDS, fieldError, type InstructionField, type InstructionKey, type InstructionsForm } from './agent-forms';

const byKey = (keys: InstructionKey[]): InstructionField[] =>
  keys.map((k) => INSTRUCTION_FIELDS.find((f) => f.key === k)).filter((f): f is InstructionField => !!f);

/** All instruction fields, grouped by purpose. Used by the create wizard and the Instructions tab. */
@Component({
  selector: 'app-instructions-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <div [formGroup]="group()">
      @for (section of sections; track section.title) {
        <section class="form-section">
          <div>
            <h3 class="form-section-title">{{ section.title }}</h3>
            <p class="form-section-text">{{ section.text }}</p>
          </div>
          <div class="form-fields">
            @for (field of section.fields; track field.key) {
              <div class="field">
                <div class="flex items-baseline justify-between gap-3">
                  <label class="field-label" [for]="idPrefix() + field.key">
                    {{ field.label }}
                    @if (field.key !== 'systemInstructions') {
                      <span class="optional">Optional</span>
                    }
                  </label>
                  <span class="num text-xs" [class.text-danger-ink]="length(field.key) > field.max" [class.text-ink-3]="length(field.key) <= field.max">
                    {{ length(field.key) }} / {{ field.max }}
                  </span>
                </div>
                @if (field.input) {
                  <input
                    class="input"
                    [id]="idPrefix() + field.key"
                    [formControlName]="field.key"
                    [placeholder]="field.placeholder"
                    [attr.aria-describedby]="idPrefix() + field.key + '-hint'"
                    [attr.aria-invalid]="error(field) ? true : null"
                  />
                } @else {
                  <textarea
                    class="textarea"
                    [class.font-mono]="field.key === 'systemInstructions'"
                    [class.text-[0.875rem]]="field.key === 'systemInstructions'"
                    [id]="idPrefix() + field.key"
                    [rows]="field.rows + 1"
                    [formControlName]="field.key"
                    [placeholder]="field.placeholder"
                    [attr.aria-describedby]="idPrefix() + field.key + '-hint'"
                    [attr.aria-invalid]="error(field) ? true : null"
                  ></textarea>
                }
                <p class="field-hint" [id]="idPrefix() + field.key + '-hint'">{{ field.hint }}</p>
                @if (error(field); as message) {
                  <p class="field-error" role="alert">{{ message }}</p>
                }
              </div>
            }
          </div>
        </section>
      }
    </div>
  `,
})
export class InstructionsFields {
  readonly group = input.required<InstructionsForm>();
  readonly idPrefix = input('ins-');

  protected readonly sections = [
    {
      title: 'Core brief',
      text: 'What the agent is for and who it serves. The system instructions are the only required field.',
      fields: byKey(['systemInstructions', 'primaryObjective', 'audience']),
    },
    {
      title: 'Personality and style',
      text: 'How replies should sound and look. Pick the tone under Personality.',
      fields: byKey(['personality', 'responseStyle']),
    },
    {
      title: 'Conversation',
      text: 'How it opens, steers and recovers in a conversation.',
      fields: byKey(['conversationBehavior', 'greetingMessage', 'fallbackResponse']),
    },
    {
      title: 'Guardrails',
      text: 'Limits the agent must respect in every answer.',
      fields: byKey(['rules', 'additionalInstructions']),
    },
  ];

  protected length(key: InstructionKey): number {
    return this.group().controls[key].value.length;
  }

  protected error(field: InstructionField): string | null {
    return fieldError(this.group().controls[field.key], field.label);
  }
}
