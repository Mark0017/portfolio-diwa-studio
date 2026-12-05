import { computed, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import type { AbstractControl } from '@angular/forms';
import { map, startWith } from 'rxjs';

export interface FormSignals<T> {
  value: Signal<T>;
  dirty: Signal<boolean>;
  valid: Signal<boolean>;
}

/**
 * Signals that follow a reactive form's value, dirty and valid state, so zoneless
 * OnPush templates update after programmatic changes (reset, patch) too.
 * Must be called in an injection context.
 */
export function formSignals<T>(control: AbstractControl<T>): FormSignals<T> {
  let version = 0;
  const tick = toSignal(control.events.pipe(map(() => ++version), startWith(0)), { requireSync: true });
  return {
    value: computed(() => {
      tick();
      return control.getRawValue() as T;
    }),
    dirty: computed(() => {
      tick();
      return control.dirty;
    }),
    valid: computed(() => {
      tick();
      return control.valid;
    }),
  };
}
