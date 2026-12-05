import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ChipInput } from '../../../shared/ui/chip-input';
import { normalizeDomain } from '../../../shared/utils/format';
import { fieldError, type DeploymentForm } from './agent-forms';

@Component({
  selector: 'app-deployment-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ChipInput],
  templateUrl: './deployment-fields.html',
})
export class DeploymentFields {
  readonly group = input.required<DeploymentForm>();
  readonly voiceEnabled = input(true);
  readonly canFeature = input(true);

  protected readonly normalize = (value: string): string | null =>
    value.length <= 255 ? normalizeDomain(value) : null;

  protected error(name: 'maxMessagesPerConversation' | 'portfolioCtaLabel', label: string): string | null {
    return fieldError(this.group().controls[name], label);
  }
}
