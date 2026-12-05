import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AgentLoaderService, type RuntimeAgent } from '../agents/agent-loader.service';
import { isOriginAllowed } from '../common/utils/domains';
import { AppConfigService } from '../config/app-config.service';
import type { DeploymentTarget, TargetStatus } from './deployment.types';

/**
 * Decides whether a public request may use an agent through a deployment target.
 * Origin checks are one layer only: they stop other websites from embedding an agent in a
 * browser, while rate limits and per-conversation caps handle direct API abuse.
 */
@Injectable()
export class DeploymentAccessService {
  constructor(
    private readonly loader: AgentLoaderService,
    private readonly config: AppConfigService,
  ) {}

  statusFor(agent: RuntimeAgent, target: DeploymentTarget): TargetStatus {
    if (agent.status !== 'ACTIVE') return 'agent-inactive';
    if (!agent.deployment.isPublic) return 'not-public';
    const d = agent.deployment;
    const enabled = target === 'portfolio' ? d.portfolioEnabled : target === 'embed' ? d.embedEnabled : d.orbEnabled;
    if (!enabled) return 'disabled';
    if (target === 'orb' && !agent.config.voice.enabled) return 'voice-disabled';
    if (target !== 'portfolio' && !d.allowAllDomains && d.allowedDomains.length === 0) return 'no-domains';
    return 'live';
  }

  /** Whether `origin` may use the agent through `target`. Platform origins are always allowed. */
  isOriginPermitted(agent: RuntimeAgent, target: DeploymentTarget, origin: string | undefined): boolean {
    if (!origin) return false;
    if (isOriginAllowed(origin, this.config.platformOrigins)) return true;
    if (target === 'portfolio') return false;
    if (agent.deployment.allowAllDomains) return true;
    return isOriginAllowed(origin, agent.deployment.allowedDomains);
  }

  /** Loads an agent and checks it is publicly available for `target` from `origin`. */
  async assertPublicAccess(agentId: string, target: DeploymentTarget, origin: string | undefined): Promise<RuntimeAgent> {
    const agent = await this.loader.load(agentId);
    // One generic message for missing, inactive, private and disabled agents (no enumeration).
    const unavailable = new NotFoundException({ message: 'This assistant is not available.', code: 'AGENT_UNAVAILABLE' });
    if (!agent) throw unavailable;

    const status = this.statusFor(agent, target);
    const platform = !!origin && isOriginAllowed(origin, this.config.platformOrigins);
    // The owner's own apps may preview an embed even before domains are configured.
    if (status !== 'live' && !(status === 'no-domains' && platform)) throw unavailable;

    if (!this.isOriginPermitted(agent, target, origin)) {
      throw new ForbiddenException({ message: 'This assistant is not enabled for this website.', code: 'DOMAIN_NOT_ALLOWED' });
    }
    return agent;
  }
}
