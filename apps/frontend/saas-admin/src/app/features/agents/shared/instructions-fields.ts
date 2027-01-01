import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { switchMap } from 'rxjs';
import { INSTRUCTION_FIELDS, fieldError, type InstructionField, type InstructionKey, type InstructionsForm } from './agent-forms';

interface Section {
  title: string;
  text: string;
  fields: InstructionField[];
}

const byKey = (keys: InstructionKey[]): InstructionField[] =>
  keys.map((k) => INSTRUCTION_FIELDS.find((f) => f.key === k)).filter((f): f is InstructionField => !!f);

/**
 * All instruction fields, grouped by purpose. The create wizard uses the `compact` form: the main
 * instructions, then whatever it places inside this component, then the rest folded away.
 */
@Component({
  selector: 'app-instructions-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, NgTemplateOutlet],
  template: `
    <div [formGroup]="group()">
      <ng-template #block let-section>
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
                    class="input w-full"
                    [id]="idPrefix() + field.key"
                    [formControlName]="field.key"
                    [placeholder]="field.placeholder"
                    [attr.aria-describedby]="idPrefix() + field.key + '-hint'"
                    [attr.aria-invalid]="error(field) ? true : null"
                  />
                } @else {
                  <textarea
                    class="textarea w-full"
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
      </ng-template>

      @for (section of compact() ? main : sections; track section.title) {
        <ng-container [ngTemplateOutlet]="block" [ngTemplateOutletContext]="{ $implicit: section }" />
      }
      <ng-content />
      @if (compact()) {
        <details class="group border-t border-line">
          <summary class="flex cursor-pointer list-none items-center gap-2 px-6 py-4 text-sm font-semibold text-signal-ink">
            <i class="bi bi-chevron-right transition-transform group-open:rotate-90" aria-hidden="true"></i>
            More options <span class="font-normal text-ink-3">Greeting, audience, rules and style</span>
          </summary>
          @for (section of more; track section.title) {
            <ng-container [ngTemplateOutlet]="block" [ngTemplateOutletContext]="{ $implicit: section }" />
          }
        </details>
      }
    </div>
  `,
})
export class InstructionsFields {
  readonly group = input.required<InstructionsForm>();
  readonly idPrefix = input('ins-');
  readonly compact = input(false);

  /** Re-renders on every change of the form, including fields marked from outside this component. */
  private readonly changes = toSignal(toObservable(this.group).pipe(switchMap((group) => group.events)));

  protected readonly main: Section[] = [
    {
      title: 'Overall brief',
      text: 'What the agent follows in every conversation. This is the only required field.',
      fields: byKey(['systemInstructions']),
    },
  ];

  protected readonly sections: Section[] = [
    {
      title: 'Core brief',
      text: 'What the agent is for and who it serves. The main instruction is the only required field.',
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

  /** The sections without the field that `main` already shows. */
  protected readonly more = this.sections.map((section) => ({
    ...section,
    fields: section.fields.filter((field) => field.key !== 'systemInstructions'),
  }));

  protected length(key: InstructionKey): number {
    return this.group().controls[key].value.length;
  }

  protected error(field: InstructionField): string | null {
    this.changes();
    return fieldError(this.group().controls[field.key], field.label);
  }
}
