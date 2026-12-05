import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
import type { ModelCatalog, ModelInfo } from '../../../shared/models';
import { THINKING_LABELS } from '../../../shared/utils/labels';
import { fieldError, type ModelForm } from './agent-forms';

/** Model picker and generation settings, limited to what the selected model supports. */
@Component({
  selector: 'app-model-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './model-fields.html',
})
export class ModelFields {
  readonly group = input.required<ModelForm>();
  readonly catalog = input.required<ModelCatalog>();

  protected readonly selectedId = signal('');
  protected readonly thinkingLabels = THINKING_LABELS;
  protected readonly selected = computed<ModelInfo | undefined>(() =>
    this.catalog().text.find((m) => m.id === this.selectedId()),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    let sub: Subscription | undefined;
    effect(() => {
      const group = this.group();
      sub?.unsubscribe();
      this.selectedId.set(group.controls.model.value);
      sub = group.controls.model.valueChanges.subscribe((id) => {
        this.selectedId.set(id);
        this.adaptToModel(id);
      });
    });
    destroyRef.onDestroy(() => sub?.unsubscribe());
  }

  /** Keeps thinking level and temperature valid for the newly selected model. */
  private adaptToModel(id: string): void {
    const model = this.catalog().text.find((m) => m.id === id);
    if (!model) return;
    const { thinkingLevel, temperature } = this.group().controls;
    if (!model.thinkingLevels.length) thinkingLevel.setValue(null);
    else if (!thinkingLevel.value || !model.thinkingLevels.includes(thinkingLevel.value)) {
      thinkingLevel.setValue(model.defaultThinkingLevel);
    }
    if (!model.supportsSampling && temperature.value !== null) temperature.setValue(null);
  }

  protected availability(model: ModelInfo): { label: string; tone: string; icon: string } {
    if (model.available === true) return { label: 'Available', tone: 'text-live-ink', icon: 'bi-check-circle' };
    if (model.available === false) return { label: 'Not available for this API key', tone: 'text-danger-ink', icon: 'bi-x-circle' };
    return { label: 'Availability unknown', tone: 'text-ink-3', icon: 'bi-question-circle' };
  }

  protected error(name: 'maxOutputTokens' | 'historyLimit' | 'temperature', label: string): string | null {
    return fieldError(this.group().controls[name], label);
  }

  protected setTemperature(value: string): void {
    const control = this.group().controls.temperature;
    control.setValue(value === '' ? null : Number(value));
    control.markAsDirty();
  }
}
