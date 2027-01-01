import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DateTimePipe, NumberPipe } from '../../../shared/pipes/format.pipes';
import { TargetSignals } from '../../../shared/ui/target-signals';
import { languageLabel } from '../shared/agent-forms';
import { AgentDetailState } from './agent-detail.state';

@Component({
  selector: 'app-agent-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NumberPipe, DateTimePipe, TargetSignals],
  template: `
    @if (agent(); as agent) {
      <div class="grid grid-cols-2 gap-3 @min-[41rem]:grid-cols-4" aria-label="Agent usage">
        @for (stat of stats(); track stat.label) {
          <div class="panel p-4">
            <div class="flex items-center gap-2 text-[0.8125rem] font-medium text-ink-2">
              <i class="bi text-signal-ink" [class]="stat.icon" aria-hidden="true"></i>{{ stat.label }}
            </div>
            <p class="num mt-2 font-display text-2xl font-semibold text-ink">{{ stat.value | num }}</p>
          </div>
        }
      </div>
      <div class="mt-4 grid gap-4 @min-[45rem]:grid-cols-2">
        <section class="panel min-w-0">
          <div class="panel-head">
            <h2 class="panel-title">Agent profile</h2>
            <a routerLink="../basics" class="link-signal text-sm">Edit basics</a>
          </div>
          <div class="panel-body space-y-4">
            @if (agent.description) {
              <p class="whitespace-pre-wrap break-words text-sm text-ink-2">{{ agent.description }}</p>
            }
            <dl class="grid gap-x-6 gap-y-3 text-sm @min-[43rem]:grid-cols-2">
              <div>
                <dt class="text-ink-3">Category</dt>
                <dd class="break-words font-medium">{{ agent.category || 'Uncategorized' }}</dd>
              </div>
              <div>
                <dt class="text-ink-3">Language</dt>
                <dd class="font-medium">{{ languageLabel(agent.language) }}</dd>
              </div>
              <div>
                <dt class="text-ink-3">Contact</dt>
                <dd class="break-words font-medium">
                  @if (agent.contactName || agent.contactEmail) {
                    @if (agent.contactName) { <span class="block">{{ agent.contactName }}</span> }
                    @if (agent.contactEmail; as email) { <a [href]="'mailto:' + email" class="link-signal block">{{ email }}</a> }
                  } @else { Not set }
                </dd>
              </div>
              <div>
                <dt class="text-ink-3">Text model</dt>
                <dd class="break-words font-medium">{{ chatModel() || agent.modelInfo?.label || agent.config.model }}</dd>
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
            <a routerLink="../security" class="link-signal text-sm">Manage</a>
          </div>
          <div class="panel-body space-y-4">
            <app-target-signals [targets]="agent.targets" [showStatus]="true" />
            <div class="mt-4 flex flex-wrap gap-2">
              <a routerLink="../usage" class="btn btn-sm btn-primary"><i class="bi bi-bar-chart" aria-hidden="true"></i> View usage</a>
              <a routerLink="../conversations" class="btn btn-sm btn-quiet">Conversations</a>
            </div>
          </div>
        </section>
      </div>
    }
  `,
})
export class AgentOverview {
  protected readonly agent = inject(AgentDetailState).agent;
  protected readonly chatModel = computed(() => this.agent()?.modelKeys?.find((key) => key.channel === 'TEXT')?.model);
  protected readonly languageLabel = languageLabel;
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
