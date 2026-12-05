import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AgentLoaderService, RuntimeAgent } from '../agents/agent-loader.service';
import { sanitizeVoice } from '../agents/agent-settings';
import { fakeConfig, makeAgent, testRegistry } from '../testing/fixtures';
import { DeploymentAccessService } from './deployment-access.service';

function serviceFor(agent: RuntimeAgent | null) {
  const loader = { load: async () => agent } as unknown as AgentLoaderService;
  return new DeploymentAccessService(loader, fakeConfig());
}

const SITE = 'https://example.com';
const OTHER_SITE = 'https://evil.net';
const PORTFOLIO = 'http://localhost:4200';
const EMBED_APP = 'http://localhost:4400';

describe('DeploymentAccessService.statusFor', () => {
  const service = serviceFor(null);

  it('reports live for a fully configured agent', () => {
    const agent = makeAgent();
    expect(service.statusFor(agent, 'portfolio')).toBe('live');
    expect(service.statusFor(agent, 'embed')).toBe('live');
    expect(service.statusFor(agent, 'orb')).toBe('live');
  });

  it('explains why a target is not live, in priority order', () => {
    expect(service.statusFor(makeAgent({ status: 'INACTIVE' }), 'embed')).toBe('agent-inactive');
    expect(service.statusFor(makeAgent({ deployment: { isPublic: false } }), 'embed')).toBe('not-public');
    expect(service.statusFor(makeAgent({ deployment: { embedEnabled: false } }), 'embed')).toBe('disabled');
    expect(
      service.statusFor(makeAgent({ config: { voice: sanitizeVoice({ enabled: false }, testRegistry) } }), 'orb'),
    ).toBe('voice-disabled');
    expect(service.statusFor(makeAgent({ deployment: { allowedDomains: [] } }), 'embed')).toBe('no-domains');
    // The portfolio needs no domain list: it only ever runs on the platform's own origin.
    expect(service.statusFor(makeAgent({ deployment: { allowedDomains: [] } }), 'portfolio')).toBe('live');
  });
});

describe('DeploymentAccessService.assertPublicAccess', () => {
  it('allows listed domains and rejects others', async () => {
    const service = serviceFor(makeAgent());
    await expect(service.assertPublicAccess('id', 'embed', SITE)).resolves.toBeTruthy();
    await expect(service.assertPublicAccess('id', 'embed', OTHER_SITE)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.assertPublicAccess('id', 'embed', undefined)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows any site only when "allow all domains" is on', async () => {
    const service = serviceFor(makeAgent({ deployment: { allowAllDomains: true, allowedDomains: [] } }));
    await expect(service.assertPublicAccess('id', 'embed', OTHER_SITE)).resolves.toBeTruthy();
  });

  it('serves the portfolio deployment only to platform origins', async () => {
    const service = serviceFor(makeAgent({ deployment: { allowAllDomains: true } }));
    await expect(service.assertPublicAccess('id', 'portfolio', PORTFOLIO)).resolves.toBeTruthy();
    await expect(service.assertPublicAccess('id', 'portfolio', SITE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets the platform preview an embed before domains are configured, but no one else', async () => {
    const service = serviceFor(makeAgent({ deployment: { allowedDomains: [] } }));
    await expect(service.assertPublicAccess('id', 'embed', EMBED_APP)).resolves.toBeTruthy();
    await expect(service.assertPublicAccess('id', 'embed', SITE)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('uses one generic error for missing, inactive, private and disabled agents', async () => {
    const cases = [
      serviceFor(null),
      serviceFor(makeAgent({ status: 'INACTIVE' })),
      serviceFor(makeAgent({ deployment: { isPublic: false } })),
      serviceFor(makeAgent({ deployment: { embedEnabled: false } })),
    ];
    for (const service of cases) {
      const error = await service.assertPublicAccess('id', 'embed', SITE).catch((e) => e);
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({ code: 'AGENT_UNAVAILABLE' });
    }
  });

  it('never lets platform origins bypass inactive or private agents', async () => {
    const service = serviceFor(makeAgent({ status: 'INACTIVE' }));
    await expect(service.assertPublicAccess('id', 'portfolio', PORTFOLIO)).rejects.toBeInstanceOf(NotFoundException);
  });
});
