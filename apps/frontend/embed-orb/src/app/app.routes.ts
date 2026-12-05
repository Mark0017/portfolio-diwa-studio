import { Route } from '@angular/router';
import { OrbWidget } from './pages/orb-widget/orb-widget';

export const appRoutes: Route[] = [
  // Iframe content: loaded eagerly so the launcher appears as fast as possible.
  { path: '', pathMatch: 'full', component: OrbWidget, title: 'Voice assistant' },
  {
    path: 'preview',
    loadComponent: () => import('./pages/preview/preview').then((m) => m.Preview),
    title: 'Voice assistant preview · DIWA AI Agents',
  },
  {
    path: 'playground',
    loadComponent: () => import('./pages/playground/playground').then((m) => m.Playground),
    title: 'Voice playground · DIWA AI Agents',
  },
  { path: '**', redirectTo: '' },
];
