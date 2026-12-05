import { Route } from '@angular/router';
import { Widget } from './pages/widget/widget';

export const appRoutes: Route[] = [
  // The iframe content loaded by embed-loader.js.
  { path: '', pathMatch: 'full', component: Widget },
  // Stand-in host page used by the admin's "Live preview" link.
  {
    path: 'preview',
    title: 'Live preview – DIWA AI Agents',
    loadComponent: () => import('./pages/preview/preview').then((m) => m.Preview),
  },
  { path: '**', redirectTo: '' },
];
