import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DateTimePipe, NumberPipe } from '../../../shared/pipes/format.pipes';
import { TargetSignals } from '../../../shared/ui/target-signals';
import { AgentDetailState } from './agent-detail.state';

@Component({
  selector: 'app-agent-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NumberPipe, DateTimePipe, TargetSignals],
  template: `
    @if (agent(); as agent) {
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Agent usage">
        @for (stat of stats(); track stat.label) {
          <div class="panel p-4 sm:p-5">
            <div class="flex items-center gap-2 text-sm font-medium text-ink-2">
              <i class="bi text-signal-ink" [class]="stat.icon" aria-hidden="true"></i>{{ stat.label }}
            </div>
            <p class="num mt-2 font-display text-2xl font-semibold text-ink">{{ stat.value | num }}</p>
          </div>
        }
      </div>
      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <section class="panel min-w-0">
          <div class="panel-head">
            <h2 class="panel-title">Agent profile</h2>
            <a routerLink="../basics" class="link-signal text-sm">Edit basics</a>
          </div>
          <div class="panel-body space-y-4">
            @if (agent.description) {
              <p class="whitespace-pre-wrap break-words text-sm text-ink-2">{{ agent.description }}</p>
            }
            <dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt class="text-ink-3">Category</dt>
                <dd class="break-words font-medium">{{ agent.category || 'Uncategorized' }}</dd>
              </div>
              <div>
                <dt class="text-ink-3">Text model</dt>
                <dd class="break-words font-medium">{{ agent.modelInfo?.label || agent.config.model }}</dd>
              </div>
              <div>
                <dt class="text-ink-3">Created</dt>
                <dd class="font-medium">{{ agent.createdAt | dateTime }}</dd>
              </div>
              <div>
                <dt class="text-ink-3">Updated</dt>
                <dd class="font-medium">{{ agent.updatedAt | dateTime }}</dd>
              </div>
            </dl>
            @if (agent.useCase) {
              <div>
                <h3 class="text-sm font-semibold">Use case</h3>
                <p class="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{{ agent.useCase }}</p>
              </div>
            }
            @if (agent.features.length > 0) {
              <div>
                <h3 class="text-sm font-semibold">Features</h3>
                <ul class="mt-1 list-disc space-y-1 break-words pl-5 text-sm text-ink-2">
                  @for (feature of agent.features; track $index) {
                    <li>{{ feature }}</li>
                  }
                </ul>
              </div>
            }
          </div>
        </section>
        <section class="panel min-w-0 self-start">
          <div class="panel-head">
            <h2 class="panel-title">Deployment</h2>
            <a routerLink="../deployment" class="link-signal text-sm">Manage</a>
          </div>
          <div class="panel-body space-y-4">
            <app-target-signals [targets]="agent.targets" [showStatus]="true" />
            <a routerLink="../playground" class="btn btn-sm btn-primary">
              <i class="bi bi-chat-dots" aria-hidden="true"></i> Open playground
            </a>
          </div>
        </section>
      </div>
    }
  `,
})
export class AgentOverview {
  protected readonly agent = inject(AgentDetailState).agent;
  protected readonly stats = computed(() => {
    const stats = this.agent()?.stats;
    return stats ? [
      { label: 'Knowledge sources', icon: 'bi-journal-text', value: stats.knowledgeSources },
      { label: 'Ready sources', icon: 'bi-check-circle', value: stats.knowledgeReady },
      { label: 'Conversations', icon: 'bi-chat-dots', value: stats.conversations },
      { label: 'Messages', icon: 'bi-chat-left-text', value: stats.messages },
    ] : [];
  });
}
