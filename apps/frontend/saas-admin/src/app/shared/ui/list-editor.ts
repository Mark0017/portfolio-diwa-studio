import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';

let nextId = 0;

/** Editable ordered list of short strings (e.g. agent features). Value: string[]. */
@Component({
  selector: 'app-list-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ListEditor), multi: true }],
  template: `
    <ol class="space-y-2" [attr.aria-label]="label()">
      @for (item of items(); track $index; let i = $index; let last = $last; let first = $first) {
        <li class="flex items-center gap-2">
          <input
            class="input"
            [id]="baseId + '-' + i"
            [value]="item"
            [maxLength]="maxLength()"
            [disabled]="disabled()"
            [attr.aria-label]="label() + ' ' + (i + 1)"
            (input)="edit(i, $any($event.target).value)"
            (blur)="onTouched()"
          />
          <div class="join shrink-0">
            <button type="button" class="btn btn-sm btn-quiet join-item" [disabled]="first || disabled()" (click)="move(i, -1)" [attr.aria-label]="'Move ' + label() + ' ' + (i + 1) + ' up'">
              <i class="bi bi-arrow-up" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-sm btn-quiet join-item" [disabled]="last || disabled()" (click)="move(i, 1)" [attr.aria-label]="'Move ' + label() + ' ' + (i + 1) + ' down'">
              <i class="bi bi-arrow-down" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-sm btn-quiet join-item" [disabled]="disabled()" (click)="removeAt(i)" [attr.aria-label]="'Remove ' + label() + ' ' + (i + 1)">
              <i class="bi bi-trash3" aria-hidden="true"></i>
            </button>
          </div>
        </li>
      }
    </ol>
    <button type="button" class="btn btn-sm btn-quiet mt-2" [disabled]="disabled() || items().length >= max()" (click)="add()">
      <i class="bi bi-plus-lg" aria-hidden="true"></i> Add {{ label().toLowerCase() }}
    </button>
    @if (items().length >= max()) {
      <span class="field-hint ml-2">Up to {{ max() }} entries.</span>
    }
  `,
})
export class ListEditor implements ControlValueAccessor {
  readonly label = input('Item');
  readonly max = input(20);
  readonly maxLength = input(160);
  protected readonly baseId = `list-editor-${nextId++}`;

  protected readonly items = signal<string[]>([]);
  protected readonly disabled = signal(false);
  private onChange: (value: string[]) => void = () => undefined;
  protected onTouched: () => void = () => undefined;

  writeValue(value: string[] | null): void {
    this.items.set(Array.isArray(value) ? [...value] : []);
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

  protected edit(index: number, value: string): void {
    this.emit(this.items().map((v, i) => (i === index ? value : v)));
  }

  protected add(): void {
    this.emit([...this.items(), '']);
    setTimeout(() => document.getElementById(`${this.baseId}-${this.items().length - 1}`)?.focus());
  }

  protected removeAt(index: number): void {
    this.emit(this.items().filter((_, i) => i !== index));
    this.onTouched();
  }

  protected move(index: number, delta: number): void {
    const next = [...this.items()];
    const target = index + delta;
    [next[index], next[target]] = [next[target], next[index]];
    this.emit(next);
  }

  private emit(next: string[]): void {
    this.items.set(next);
    this.onChange(next);
  }
}
