import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { AgentsApi } from '../../../shared/api/agents-api';
import type { AgentDetail, KnowledgeSource } from '../../../shared/models';

@Injectable()
export class AgentDetailState {
  private readonly api = inject(AgentsApi);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;
  private id = '';

  readonly agent = signal<AgentDetail | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly deleted = signal(false);
  readonly activity = signal(0);

  refreshActivity(): void {
    const id = this.id;
    this.activity.update((n) => n + 1);
    this.api.get(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ stats }) => this.agent.update((agent) => agent?.id === id ? { ...agent, stats } : agent),
      error: () => undefined,
    });
  }

  load(id = this.id): void {
    this.request?.unsubscribe();
    this.id = id;
    this.agent.set(null);
    this.deleted.set(false);
    this.error.set(null);
    this.loading.set(true);
    this.request = this.api.get(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (agent) => {
        this.agent.set(agent);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(apiErrorMessage(err, 'Could not load this agent.'));
        this.loading.set(false);
      },
    });
  }

  update(agent: AgentDetail): void {
    if (agent.id === this.id) this.agent.set(agent);
  }

  setAvatar(id: string, avatarUrl: string): void {
    this.agent.update((agent) => agent?.id === id ? { ...agent, avatarUrl } : agent);
  }

  setKnowledgeStats(id: string, sources: KnowledgeSource[]): void {
    this.agent.update((agent) =>
      agent?.id === id
        ? {
          ...agent,
          stats: {
            ...agent.stats,
            knowledgeSources: sources.length,
            knowledgeReady: sources.filter(({ status }) => status === 'READY').length,
          },
        }
        : agent,
    );
  }
}
