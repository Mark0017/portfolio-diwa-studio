import { describe, expect, it } from 'vitest';
import { makeAgent } from '../testing/fixtures';
import { toPortfolioAgent, toPublicAgent } from './public-agent.view';

describe('public agent data', () => {
  it("never includes the owner's contact details", () => {
    const agent = makeAgent({ contactName: 'Ana Reyes', contactEmail: 'ana@example.com' });
    const sent = JSON.stringify([
      toPublicAgent(agent, 'embed', { maxMessageChars: 2000, maxMessagesPerConversation: 60 }),
      toPortfolioAgent(agent, () => 'live'),
    ]);
    expect(sent).not.toContain('Ana Reyes');
    expect(sent).not.toContain('ana@example.com');
  });
});
