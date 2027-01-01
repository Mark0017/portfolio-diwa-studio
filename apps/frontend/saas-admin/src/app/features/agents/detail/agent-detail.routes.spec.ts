import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { agentDetailRoutes, agentDetailTabs } from './agent-detail.routes';

describe('agent navigation', () => {
  it('opens on Overview and provides exactly the ten requested sections in order', () => {
    expect(agentDetailRoutes.find((route) => route.path === '')?.redirectTo).toBe('overview');
    expect(agentDetailTabs.map((tab) => tab.label)).toEqual([
      'Overview', 'Basics', 'Personality', 'Instructions', 'Documents',
      'Conversations', 'Usage', 'Integrations', 'Security', 'AI models',
    ]);
    const pages = agentDetailRoutes.filter((route) => route.loadComponent);
    expect(pages.map((route) => route.data?.['tab'])).toEqual(agentDetailTabs.map((tab) => tab.path));
  });

  it('keeps old links to settings working without adding tabs', () => {
    for (const [path, target] of Object.entries({
      model: 'ai-models', voice: 'ai-models', appearance: 'basics', knowledge: 'instructions', deployment: 'security',
    })) {
      expect(agentDetailRoutes.find((route) => route.path === path)?.redirectTo).toBe(target);
    }
  });
});
