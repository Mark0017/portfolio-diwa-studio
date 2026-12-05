import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HomePage } from './pages/home/home-page';
import { SiteFooter } from './shared/site-footer/site-footer';
import { SiteNav } from './shared/site-nav/site-nav';

@Component({
  selector: 'app-root',
  imports: [SiteNav, HomePage, SiteFooter],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {}
