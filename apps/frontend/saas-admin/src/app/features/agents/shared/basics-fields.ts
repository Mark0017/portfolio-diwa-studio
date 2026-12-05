import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ListEditor } from '../../../shared/ui/list-editor';
import { fieldError, type BasicsForm } from './agent-forms';

@Component({
  selector: 'app-basics-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ListEditor],
  templateUrl: './basics-fields.html',
})
export class BasicsFields {
  readonly group = input.required<BasicsForm>();
  readonly idPrefix = input('basics-');
  readonly categories = input<string[]>([]);

  protected readonly fields = [
    { key: 'name', label: 'Agent name', hint: '' },
    { key: 'slug', label: 'Slug', hint: 'Use lowercase letters, numbers and dashes. Leave blank to use the agent name.' },
    { key: 'category', label: 'Category', hint: 'Groups this agent in the admin and portfolio.' },
    { key: 'avatarUrl', label: 'Avatar URL', hint: 'A public image URL beginning with https://.' },
  ] as const;

  protected readonly descriptions = [
    { key: 'description', label: 'Description' },
    { key: 'useCase', label: 'Use case' },
  ] as const;

  protected error(key: keyof BasicsForm['controls'], label: string): string | null {
    return fieldError(this.group().controls[key], label);
  }
}
