import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, inject } from '@angular/core';
import { HomePage } from './pages/home/home-page';
import { DiwaLoader } from './services/diwa-loader';
import { PortfolioApi } from './services/portfolio-api';
import { whenIdle } from './shared/idle';
import { SiteFooter } from './shared/site-footer/site-footer';
import { SiteNav } from './shared/site-nav/site-nav';

@Component({
  selector: 'app-root',
  imports: [SiteNav, HomePage, SiteFooter],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly api = inject(PortfolioApi);
  private readonly loader = inject(DiwaLoader);

  constructor() {
    // Show the featured agent's launcher once the page has rendered and the browser is idle.
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => destroyRef.onDestroy(whenIdle(() => void this.startLauncher())));
  }

  private async startLauncher(): Promise<void> {
    await this.api.loadAgents();
    const agent = this.api.featuredAgent();
    if (!agent) return;
    await this.loader.showLauncher(agent.id);
  }
}
