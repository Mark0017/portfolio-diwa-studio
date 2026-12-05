import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import {
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  type ControlValueAccessor,
  type ValidationErrors,
  type Validator,
} from '@angular/forms';

let nextId = 0;

/** Text input that turns entries into removable chips. Value: string[]. */
@Component({
  selector: 'app-chip-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ChipInput), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => ChipInput), multi: true },
  ],
  template: `
    <div
      class="flex min-h-11 flex-wrap items-center gap-1.5 rounded-[0.625rem] border border-line-strong bg-white px-2 py-1.5 focus-within:border-signal focus-within:outline-2 focus-within:outline-signal"
      [class.opacity-60]="disabled()"
    >
      @for (chip of values(); track chip) {
        <span class="inline-flex h-7 items-center gap-1 rounded-full bg-signal-wash pl-2.5 pr-1 text-[0.8125rem] font-medium text-signal-ink">
          {{ chip }}
          <button
            type="button"
            class="grid size-5 place-items-center rounded-full hover:bg-white"
            [disabled]="disabled()"
            [attr.aria-label]="'Remove ' + chip"
            (click)="remove(chip)"
          >
            <i class="bi bi-x" aria-hidden="true"></i>
          </button>
        </span>
      }
      <input
        #box
        [id]="inputId()"
        class="h-7 min-w-[10rem] flex-1 bg-transparent px-1 text-[0.9375rem] outline-none"
        [placeholder]="values().length ? '' : placeholder()"
        [disabled]="disabled() || values().length >= max()"
        [value]="draft()"
        [attr.aria-describedby]="error() ? inputId() + '-error' : null"
        [attr.aria-invalid]="error() ? true : null"
        (input)="updateDraft(box.value)"
        (keydown)="onKey($event)"
        (blur)="commit(); onTouched()"
      />
    </div>
    @if (error()) {
      <p class="field-error mt-1.5" [id]="inputId() + '-error'" role="alert">{{ error() }}</p>
    }
  `,
})
export class ChipInput implements ControlValueAccessor, Validator {
  readonly placeholder = input('Type and press Enter');
  readonly inputId = input(`chip-input-${nextId++}`);
  readonly max = input(50);
  /** Normalises an entry; return null to reject it. */
  readonly normalize = input<(value: string) => string | null>((v) => v.trim() || null);
  readonly invalidMessage = input('That entry is not valid.');

  protected readonly values = signal<string[]>([]);
  protected readonly draft = signal('');
  protected readonly disabled = signal(false);
  protected readonly error = signal<string | null>(null);

  private onChange: (value: string[]) => void = () => undefined;
  protected onTouched: () => void = () => undefined;
  private onValidatorChange: () => void = () => undefined;

  writeValue(value: string[] | null): void {
    this.values.set(Array.isArray(value) ? [...value] : []);
    this.draft.set('');
    this.error.set(null);
  }

  registerOnChange(fn: (value: string[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  validate(): ValidationErrors | null {
    return this.draft().trim() ? { unfinishedEntry: true } : null;
  }

  registerOnValidatorChange(fn: () => void): void {
    this.onValidatorChange = fn;
  }

  protected updateDraft(value: string): void {
    this.draft.set(value);
    this.error.set(null);
    this.onChange(this.values());
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      this.commit();
    } else if (event.key === 'Backspace' && !this.draft() && this.values().length) {
      this.remove(this.values()[this.values().length - 1]);
    }
  }

  protected commit(): void {
    const draft = this.draft().trim();
    if (!draft) return;
    const next = new Set(this.values());
    for (const raw of draft.split(/[\s,]+/).filter(Boolean)) {
      const value = this.normalize()(raw);
      if (!value) {
        this.error.set(`"${raw}": ${this.invalidMessage()}`);
        return;
      }
      next.add(value);
    }
    if (next.size > this.max()) {
      this.error.set(`Add up to ${this.max()} entries.`);
      return;
    }
    this.draft.set('');
    this.error.set(null);
    const values = [...next];
    this.values.set(values);
    this.onChange(values);
    this.onValidatorChange();
  }

  protected remove(chip: string): void {
    const next = this.values().filter((v) => v !== chip);
    this.values.set(next);
    this.onChange(next);
    this.onTouched();
  }
}
