import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, computed, inject, signal } from '@angular/core';
import type { PortfolioAgent } from '../../../../services/api.types';
import { DiwaLoader } from '../../../../services/diwa-loader';
import { PortfolioApi } from '../../../../services/portfolio-api';
import { agentColors, initialsOf } from '../../../../shared/agent-identity';
import { PROFILE } from '../../../../shared/data/profile.data';
import { Reveal } from '../../../../shared/directives/reveal';
import { whenIdle } from '../../../../shared/idle';

interface AgentCard {
  agent: PortfolioAgent;
  initials: string;
  colorA: string;
  colorB: string;
}

/** Published AI agents from `GET /public/portfolio/agents`, each opening the chat + voice widget. */
@Component({
  selector: 'app-ai-solutions-section',
  imports: [Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ai-solutions-section.html',
  styleUrl: './ai-solutions-section.scss',
})
export class AiSolutionsSection {
  private readonly api = inject(PortfolioApi);
  private readonly loader = inject(DiwaLoader);

  protected readonly brand = PROFILE.brand;
  protected readonly status = this.api.agentsStatus;
  protected readonly skeletons = [0, 1, 2];
  protected readonly cards = computed<AgentCard[]>(() =>
    this.api.agents().map((agent) => {
      const { a, b } = agentColors(agent.appearance);
      return { agent, initials: initialsOf(agent.displayName), colorA: a, colorB: b };
    }),
  );
  /** The agent whose widget is opening, and per-agent loader errors. */
  protected readonly opening = signal<string | null>(null);
  protected readonly errors = signal<Record<string, string>>({});

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => destroyRef.onDestroy(whenIdle(() => void this.api.loadAgents())));
  }

  protected retry(): void {
    void this.api.loadAgents(true);
  }

  protected async open(agent: PortfolioAgent): Promise<void> {
    if (this.opening()) return;
    this.opening.set(agent.id);
    this.errors.update((all) => {
      const next = { ...all };
      delete next[agent.id];
      return next;
    });
    try {
      await this.loader.open(agent.id);
    } catch (error) {
      this.errors.update((all) => ({ ...all, [agent.id]: (error as Error).message }));
    } finally {
      this.opening.set(null);
    }
  }
}
