import { computed, signal } from '@angular/core';
import { apiErrorMessage } from '../../../core/http/api-error';
import type { IntegrationDraft } from '../../../shared/models';
import type { DraftDocument } from '../../../shared/utils/documents';

export interface SetupTask {
  label: string;
  run: () => Promise<unknown>;
}

export interface SetupItem {
  label: string;
  status: 'waiting' | 'running' | 'done' | 'failed';
  error: string | null;
}

/** What the wizard collected that can only be saved once the agent exists. */
export interface AgentExtras {
  knowledge: string;
  documents: readonly DraftDocument[];
  integrations: readonly IntegrationDraft[];
}

export interface SetupApis {
  addText(agentId: string, name: string, content: string): Promise<unknown>;
  uploadFile(agentId: string, file: File): Promise<unknown>;
  addIntegration(agentId: string, draft: IntegrationDraft): Promise<unknown>;
}

export function setupTasks(agentId: string, extras: AgentExtras, apis: SetupApis): SetupTask[] {
  const knowledge = extras.knowledge.trim();
  return [
    ...(knowledge ? [{ label: 'Knowledge', run: () => apis.addText(agentId, 'Knowledge', knowledge) }] : []),
    ...extras.documents.map((d) => ({
      label: d.name,
      run: () => (d.file ? apis.uploadFile(agentId, d.file) : apis.addText(agentId, d.name, d.content)),
    })),
    ...extras.integrations.map(({ provider, name, whenToUse, enabled, settings }) => ({
      label: name,
      run: () => apis.addIntegration(agentId, { provider, name, whenToUse, enabled, settings }),
    })),
  ];
}

/** Saves the extras one by one. What failed can be tried again without repeating the rest. */
export class AgentSetup {
  readonly items = signal<SetupItem[]>([]);
  readonly failed = computed(() => this.items().filter((item) => item.status === 'failed').length);

  constructor(private readonly tasks: readonly SetupTask[]) {
    this.items.set(tasks.map(({ label }) => ({ label, status: 'waiting', error: null })));
  }

  /** Resolves to whether everything is saved. */
  async run(): Promise<boolean> {
    for (const [index, task] of this.tasks.entries()) {
      if (this.items()[index].status === 'done') continue;
      this.mark(index, 'running');
      try {
        await task.run();
        this.mark(index, 'done');
      } catch (error) {
        this.mark(index, 'failed', apiErrorMessage(error));
      }
    }
    return !this.failed();
  }

  private mark(index: number, status: SetupItem['status'], error: string | null = null): void {
    this.items.update((items) => items.map((item, i) => (i === index ? { ...item, status, error } : item)));
  }
}
