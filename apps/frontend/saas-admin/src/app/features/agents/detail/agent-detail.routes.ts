import type { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../../core/auth/guards';

export const agentDetailTabs = [
  { path: 'overview', label: 'Overview', icon: 'bi-grid-1x2' },
  { path: 'basics', label: 'Basics', icon: 'bi-person-bounding-box' },
  { path: 'personality', label: 'Personality', icon: 'bi-emoji-smile' },
  { path: 'instructions', label: 'Instructions', icon: 'bi-card-text' },
  { path: 'documents', label: 'Documents', icon: 'bi-files' },
  { path: 'conversations', label: 'Conversations', icon: 'bi-chat-dots' },
  { path: 'usage', label: 'Usage', icon: 'bi-bar-chart-line' },
  { path: 'integrations', label: 'Integrations', icon: 'bi-plug' },
  { path: 'security', label: 'Security', icon: 'bi-shield-check' },
  { path: 'ai-models', label: 'AI models', icon: 'bi-cpu' },
] as const;

export type DetailTab = (typeof agentDetailTabs)[number]['path'];
export type SettingsTab = Extract<DetailTab, 'basics' | 'personality' | 'instructions' | 'security' | 'ai-models'>;

const settings = () => import('./agent-settings').then(({ AgentSettings }) => AgentSettings);
const pages = {
  overview: () => import('./agent-overview').then((m) => m.AgentOverview),
  basics: settings,
  personality: settings,
  instructions: settings,
  documents: () => import('./agent-knowledge').then((m) => m.AgentKnowledge),
  conversations: () => import('../../conversations/conversation-list').then((m) => m.ConversationList),
  usage: () => import('./agent-usage').then((m) => m.AgentUsagePage),
  integrations: () => import('./agent-integrations').then((m) => m.AgentIntegrations),
  security: settings,
  'ai-models': settings,
};

export const agentDetailRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  ...agentDetailTabs.map(({ path, label }) => ({
    path,
    title: label,
    data: { tab: path },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: pages[path],
  })),
  // Old bookmarks and install links keep working without extra tabs.
  { path: 'knowledge', redirectTo: 'instructions' },
  { path: 'appearance', redirectTo: 'basics' },
  { path: 'model', redirectTo: 'ai-models' },
  { path: 'voice', redirectTo: 'ai-models' },
  { path: 'deployment', redirectTo: 'security' },
  { path: 'playground', redirectTo: 'overview?test=chat' },
];
