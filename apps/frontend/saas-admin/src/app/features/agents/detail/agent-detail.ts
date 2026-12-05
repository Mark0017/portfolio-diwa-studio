import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { AppTitleStrategy } from '../../../core/ui/title.strategy';
import { AgentAvatar } from '../../../shared/ui/agent-avatar';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { AgentStatusBadge } from '../../../shared/ui/status-pill';
import { TargetSignals } from '../../../shared/ui/target-signals';
import { AgentActions } from '../shared/agent-actions.service';
import { agentDetailTabs } from './agent-detail.routes';
import { AgentDetailState } from './agent-detail.state';

@Component({
  selector: 'app-agent-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, AgentAvatar, AgentStatusBadge, TargetSignals, ErrorState, Skeleton],
  providers: [AgentDetailState],
  templateUrl: './agent-detail.html',
})
export class AgentDetailPage {
  private readonly actions = inject(AgentActions);
  private readonly router = inject(Router);
  protected readonly state = inject(AgentDetailState);
  protected readonly tabs = agentDetailTabs;

  constructor() {
    const titles = inject(AppTitleStrategy);
    const name = computed(() => this.state.agent()?.name ?? null);
    effect(() => titles.setDetail(name()));
    inject(DestroyRef).onDestroy(() => titles.setDetail(null));

    inject(ActivatedRoute).paramMap.pipe(
      map((params) => params.get('id')),
      distinctUntilChanged(),
      takeUntilDestroyed(),
    ).subscribe((id) => {
      if (id) this.state.load(id);
    });
  }

  protected async toggleStatus(): Promise<void> {
    const agent = this.state.agent();
    if (!agent || this.state.busy()) return;
    this.state.busy.set(true);
    try {
      const updated = await this.actions.setStatus(agent, agent.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
      if (updated) this.state.update(updated);
    } finally {
      this.state.busy.set(false);
    }
  }

  protected async duplicate(): Promise<void> {
    const agent = this.state.agent();
    if (!agent || this.state.busy()) return;
    this.state.busy.set(true);
    try {
      await this.actions.duplicate(agent);
    } finally {
      this.state.busy.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const agent = this.state.agent();
    if (!agent || this.state.busy()) return;
    this.state.busy.set(true);
    try {
      if (await this.actions.remove(agent)) {
        this.state.deleted.set(true);
        await this.router.navigate(['/agents']);
      }
    } finally {
      this.state.busy.set(false);
    }
  }
}
