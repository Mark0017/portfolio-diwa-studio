import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { ModelCatalog } from '../../../shared/models';
import { fieldError, TONE_PRESETS, type PersonalityForm } from './agent-forms';

/** How the agent sounds: its voice, its tone, and whether it adapts to the caller's mood. */
@Component({
  selector: 'app-personality-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  templateUrl: './personality-fields.html',
})
export class PersonalityFields {
  readonly group = input.required<PersonalityForm>();
  readonly catalog = input.required<ModelCatalog>();
  /** The live model chosen in the Voice settings ('' = server default). */
  readonly liveModel = input('');

  protected readonly tones = TONE_PRESETS;

  protected readonly selectedLive = computed(() => {
    const catalog = this.catalog();
    const id = this.liveModel() || catalog.defaultLiveModel;
    return catalog.live.find((m) => m.id === id) ?? null;
  });

  /** A live model with emotion-aware voice built in, if the server allows one. */
  protected readonly nativeEmotionModel = computed(() => this.catalog().live.find((m) => m.supportsAffectiveDialog) ?? null);

  protected customToneError(): string | null {
    return fieldError(this.group().controls.customTone, 'Custom tone');
  }
}
