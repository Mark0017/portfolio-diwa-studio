import type { RuntimeAgent } from '../agents/agent-loader.service';
import type { DeploymentTarget } from '../deployments/deployment.types';

/**
 * The only agent data ever sent to public clients. Instructions, model settings, knowledge
 * and deployment rules stay on the server.
 */
export function toPublicAgent(
  agent: RuntimeAgent,
  target: DeploymentTarget,
  limits: { maxMessageChars: number; maxMessagesPerConversation: number },
) {
  const c = agent.config;
  return {
    id: agent.id,
    name: agent.name,
    displayName: c.appearance.displayName || agent.name,
    description: agent.description,
    avatarUrl: agent.avatarUrl,
    category: agent.category,
    greeting: c.greetingMessage,
    appearance: c.appearance,
    voice: {
      enabled: c.voice.enabled,
      showTranscript: c.voice.showTranscript,
      speakGreeting: c.voice.speakGreeting,
      maxSessionMinutes: c.voice.maxSessionMinutes,
    },
    deployment: target,
    limits,
    updatedAt: (c.updatedAt > agent.updatedAt ? c.updatedAt : agent.updatedAt).toISOString(),
  };
}

/** Card data for the portfolio's AI Solutions section. */
export function toPortfolioAgent(agent: RuntimeAgent, statusFor: (t: DeploymentTarget) => string) {
  const c = agent.config;
  const capabilities = ['Text chat'];
  if (c.voice.enabled) capabilities.push('Voice conversation');
  return {
    id: agent.id,
    name: agent.name,
    displayName: c.appearance.displayName || agent.name,
    slug: agent.slug,
    description: agent.description,
    avatarUrl: agent.avatarUrl,
    category: agent.category,
    useCase: agent.useCase,
    features: agent.features,
    capabilities,
    greeting: c.greetingMessage,
    appearance: {
      primaryColor: c.appearance.primaryColor,
      secondaryColor: c.appearance.secondaryColor,
      orbStyle: c.appearance.orbStyle,
    },
    featured: agent.deployment.portfolioFeatured,
    voiceEnabled: c.voice.enabled,
    ctaLabel: agent.deployment.settings.portfolioCtaLabel,
    embedAvailable: statusFor('embed') === 'live',
    orbAvailable: statusFor('orb') === 'live',
  };
}
