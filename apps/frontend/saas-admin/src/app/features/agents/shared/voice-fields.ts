import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { ModelCatalog } from '../../../shared/models';
import { SENSITIVITY_LABELS } from '../../../shared/utils/labels';
import { fieldError, type VoiceForm } from './agent-forms';

/** Real-time voice settings used by the voice orb and the voice playground. */
@Component({
  selector: 'app-voice-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './voice-fields.html',
})
export class VoiceFields {
  readonly group = input.required<VoiceForm>();
  readonly catalog = input.required<ModelCatalog>();
  protected readonly sensitivities = Object.entries(SENSITIVITY_LABELS) as [keyof typeof SENSITIVITY_LABELS, string][];

  protected enabled(): boolean {
    return this.group().controls.enabled.value;
  }

  protected liveModelDescription(): string | null {
    const id = this.group().controls.liveModel.value;
    return this.catalog().live.find((m) => m.id === id)?.description ?? null;
  }

  protected error(name: 'silenceDurationMs' | 'maxSessionMinutes' | 'greetingText' | 'voiceInstructions', label: string): string | null {
    return fieldError(this.group().controls[name], label);
  }
}
