import type { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../../core/auth/guards';

export const agentDetailTabs = [
  { path: 'overview', label: 'Overview', icon: 'bi-grid-1x2' },
  { path: 'basics', label: 'Basics', icon: 'bi-person-bounding-box' },
  { path: 'personality', label: 'Personality', icon: 'bi-emoji-smile' },
  { path: 'instructions', label: 'Instructions', icon: 'bi-card-text' },
  { path: 'model', label: 'Model', icon: 'bi-cpu' },
  { path: 'voice', label: 'Voice', icon: 'bi-soundwave' },
  { path: 'appearance', label: 'Appearance', icon: 'bi-palette' },
  { path: 'knowledge', label: 'Knowledge', icon: 'bi-journal-text' },
  { path: 'playground', label: 'Playground', icon: 'bi-chat-dots' },
  { path: 'deployment', label: 'Deployment', icon: 'bi-broadcast' },
] as const;

export type DetailTab = (typeof agentDetailTabs)[number]['path'];
export type SettingsTab = Exclude<DetailTab, 'overview' | 'knowledge' | 'playground'>;

const loadSettings = () => import('./agent-settings').then(({ AgentSettings }) => AgentSettings);

export const agentDetailRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  {
    path: 'overview',
    title: 'Agent overview',
    loadComponent: () => import('./agent-overview').then(({ AgentOverview }) => AgentOverview),
  },
  {
    path: 'knowledge',
    title: 'Agent knowledge',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./agent-knowledge').then(({ AgentKnowledge }) => AgentKnowledge),
  },
  {
    path: 'playground',
    title: 'Agent playground',
    loadComponent: () => import('./agent-playground').then(({ AgentPlayground }) => AgentPlayground),
  },
  ...agentDetailTabs
    .filter(({ path }) => path !== 'overview' && path !== 'knowledge' && path !== 'playground')
    .map(({ path, label }) => ({
      path,
      title: label,
      data: { tab: path },
      canDeactivate: [unsavedChangesGuard],
      loadComponent: loadSettings,
    })),
];
