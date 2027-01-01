import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { AgentDetail } from '../../../shared/models';
import { ListEditor } from '../../../shared/ui/list-editor';
import { fieldError, languageOptions, type BasicsForm } from './agent-forms';

interface BasicsField {
  key: 'name' | 'slug' | 'language' | 'contactName' | 'contactEmail' | 'category' | 'avatarUrl';
  label: string;
  hint?: string;
  type?: 'email' | 'url';
}

const BASICS: BasicsField[] = [
  { key: 'name', label: 'Agent name' },
  { key: 'slug', label: 'Slug', hint: 'Use lowercase letters, numbers and dashes. Leave blank to use the agent name.' },
  { key: 'language', label: 'Language', hint: 'The agent replies in this language unless the visitor uses another one.' },
  { key: 'contactName', label: 'Contact name', hint: 'The person responsible for this agent.' },
  { key: 'contactEmail', label: 'Contact email', hint: 'Only shown here in the admin. Visitors never see the contact.', type: 'email' },
];

const PORTFOLIO_DETAILS: BasicsField[] = [
  { key: 'category', label: 'Category', hint: 'Groups this agent in the admin and portfolio.' },
  { key: 'avatarUrl', label: 'Avatar URL', hint: 'A public image URL beginning with https://.', type: 'url' },
];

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
  /** The agent being edited, which adds its portfolio details. Leave unset when creating one. */
  readonly agent = input<AgentDetail>();

  protected readonly fields = computed(() => (this.agent() ? [...BASICS, ...PORTFOLIO_DETAILS] : BASICS));
  protected readonly languages = computed(() => languageOptions(this.agent()?.language));

  protected readonly descriptions = [
    { key: 'description', label: 'Description' },
    { key: 'useCase', label: 'Use case' },
  ] as const;

  protected error(key: keyof BasicsForm['controls'], label: string): string | null {
    return fieldError(this.group().controls[key], label);
  }
}
