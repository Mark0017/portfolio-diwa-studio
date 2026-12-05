import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { HEX_PATTERN } from '../utils/format';

let nextId = 0;

/** Hex colour picker: native swatch plus an editable hex value. */
@Component({
  selector: 'app-color-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ColorField), multi: true }],
  template: `
    <div class="flex items-center gap-2">
      <label class="relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-[0.625rem] border border-line-strong">
        <span class="sr-only">{{ label() }} swatch</span>
        <span class="absolute inset-0" [style.background]="swatch()"></span>
        <input
          type="color"
          class="absolute inset-0 size-full cursor-pointer opacity-0"
          [value]="swatch()"
          [disabled]="disabled()"
          (input)="pick($any($event.target).value)"
        />
      </label>
      <input
        [id]="inputId()"
        type="text"
        class="input font-mono uppercase"
        maxlength="7"
        spellcheck="false"
        autocomplete="off"
        [value]="text()"
        [disabled]="disabled()"
        [placeholder]="allowEmpty() ? 'Theme default' : '#2F6FE0'"
        [attr.aria-invalid]="invalid() ? true : null"
        (input)="type($any($event.target).value)"
        (blur)="onTouched()"
      />
      @if (allowEmpty() && text()) {
        <button type="button" class="btn btn-sm btn-ghost" (click)="clear()" [attr.aria-label]="'Clear ' + label()">
          <i class="bi bi-x-lg" aria-hidden="true"></i>
        </button>
      }
    </div>
    @if (invalid()) {
      <p class="field-error mt-1.5">Use a hex colour such as #2F6FE0.</p>
    }
  `,
})
export class ColorField implements ControlValueAccessor {
  readonly inputId = input(`color-field-${nextId++}`);
  readonly label = input('Colour');
  readonly allowEmpty = input(false);

  protected readonly text = signal('');
  protected readonly swatch = signal('#2f6fe0');
  protected readonly invalid = signal(false);
  protected readonly disabled = signal(false);

  private onChange: (value: string | null) => void = () => undefined;
  protected onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    this.text.set(value ?? '');
    this.invalid.set(false);
    if (value && HEX_PATTERN.test(value)) this.swatch.set(expand(value));
    else if (!value) this.swatch.set('#ffffff');
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  protected pick(value: string): void {
    this.text.set(value);
    this.swatch.set(value);
    this.invalid.set(false);
    this.onChange(value.toLowerCase());
  }

  protected type(raw: string): void {
    let value = raw.trim();
    if (value && !value.startsWith('#')) value = `#${value}`;
    this.text.set(value);
    if (!value && this.allowEmpty()) {
      this.invalid.set(false);
      this.onChange(null);
      return;
    }
    const valid = HEX_PATTERN.test(value);
    this.invalid.set(!valid);
    if (valid) {
      this.swatch.set(expand(value));
      this.onChange(value.toLowerCase());
    }
  }

  protected clear(): void {
    this.text.set('');
    this.swatch.set('#ffffff');
    this.invalid.set(false);
    this.onChange(null);
  }
}

function expand(hex: string): string {
  const h = hex.replace('#', '');
  return `#${h.length === 3 ? h.split('').map((c) => c + c).join('') : h}`.toLowerCase();
}
