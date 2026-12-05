import type { Route } from '@angular/router';
import { guestGuard, ownerGuard, unsavedChangesGuard } from './core/auth/guards';

export const appRoutes: Route[] = [
  {
    path: 'login',
    title: 'Sign in',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [ownerGuard],
    loadComponent: () => import('./core/layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'agents',
        title: 'Agents',
        loadComponent: () => import('./features/agents/list/agent-list').then((m) => m.AgentList),
      },
      {
        path: 'agents/new',
        title: 'New agent',
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () => import('./features/agents/create/agent-create').then((m) => m.AgentCreate),
      },
      {
        path: 'agents/:id',
        loadComponent: () => import('./features/agents/detail/agent-detail').then((m) => m.AgentDetailPage),
        loadChildren: () => import('./features/agents/detail/agent-detail.routes').then((m) => m.agentDetailRoutes),
      },
      {
        path: 'conversations',
        title: 'Conversations',
        loadComponent: () =>
          import('./features/conversations/conversation-list').then((m) => m.ConversationList),
      },
      {
        path: 'conversations/:id',
        title: 'Conversation',
        loadComponent: () =>
          import('./features/conversations/conversation-detail').then((m) => m.ConversationDetailPage),
      },
      {
        path: 'inbox',
        title: 'Inbox',
        loadComponent: () => import('./features/inbox/inbox').then((m) => m.Inbox),
      },
      {
        path: 'system',
        title: 'System status',
        loadComponent: () => import('./features/system/system-status').then((m) => m.SystemStatus),
      },
      {
        path: '**',
        title: 'Page not found',
        loadComponent: () => import('./features/not-found').then((m) => m.NotFound),
      },
    ],
  },
];
