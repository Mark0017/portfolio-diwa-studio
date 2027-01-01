import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { FunctionCall, FunctionDeclaration } from '@google/genai';
import type { AgentIntegration, Prisma } from '../../generated/prisma/client';
import { ActivityService } from '../activity/activity.service';
import { AgentsService } from '../agents/agents.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateIntegrationDto, UpdateIntegrationDto } from './integrations.dto';
import { GoogleAccountsService } from './google/google-accounts.service';
import { DEFAULT_TIME_ZONE } from './google/time-zone';
import { IntegrationError, OutboundHttp } from './outbound-http';
import { GoogleAccessError, MissingDetailError, RefusedError, type ActionContext, type Provider, type ProviderAction } from './provider-kit';
import { checkSettings, findProvider, PROVIDERS } from './providers';
import { openSettings, sealSettings, type IntegrationSettings } from './settings-cipher';

const MAX_PER_AGENT = 10;
/** Per integration. Visitors decide how often an agent acts, so there has to be a ceiling. */
const MAX_USES_PER_HOUR = 60;
const HOUR_MS = 60 * 60 * 1000;

export interface ActionResult {
  /** The owner's name for the integration. */
  name: string;
  ok: boolean;
  /** Only looked something up: nothing was done that the agent could report as done. */
  lookup?: boolean;
  /** What the model gets back. */
  response: { output: string } | { error: string };
}

/** What one agent can do, as Gemini function declarations and a way to carry them out. */
export interface AgentTools {
  declarations: FunctionDeclaration[];
  /** Where the agent's "today" is: its calendar's time zone when it has one. */
  timeZone: string;
  run(call: Pick<FunctionCall, 'name' | 'args'>, conversationId: string): Promise<ActionResult>;
}

/** The apps an agent can act in: managed by the owner, used by the chat and voice runtimes. */
@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  /** When each integration was used in the last hour. */
  private readonly uses = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly agents: AgentsService,
    private readonly http: OutboundHttp,
    private readonly activity: ActivityService,
    private readonly google: GoogleAccountsService,
    private readonly config: AppConfigService,
  ) {}

  // ----------------------------------------------------------------- owner

  /** What can be connected, for the picker and its forms. */
  catalog() {
    return PROVIDERS.map(({ id, name, category, icon, summary, setup, whenToUse, testNote, google, ownerOnly, fields }) => ({
      id,
      name,
      category,
      icon,
      summary,
      setup,
      whenToUse,
      testNote: testNote ?? null,
      google: google ?? null,
      ownerOnly: !!ownerOnly,
      fields: fields.map((f) => ({
        key: f.key,
        label: f.label,
        hint: f.hint,
        placeholder: f.placeholder ?? '',
        secret: !!f.secret,
        optional: !!f.optional,
        default: f.default ?? '',
        type: f.type ?? 'text',
        options: f.options ?? [],
        when: f.when ?? null,
        managed: !!f.managed,
      })),
    }));
  }

  async list(agentId: string) {
    await this.agents.require(agentId);
    const rows = await this.prisma.agentIntegration.findMany({ where: { agentId }, orderBy: { createdAt: 'asc' } });
    return rows.map((row) => this.toView(row));
  }

  async create(agentId: string, dto: CreateIntegrationDto) {
    const agent = await this.agents.require(agentId);
    const provider = findProvider(dto.provider);
    const checked = this.check(provider, dto.settings);
    this.requireSecret();
    if ((await this.prisma.agentIntegration.count({ where: { agentId } })) >= MAX_PER_AGENT) {
      throw new BadRequestException(`An agent can have up to ${MAX_PER_AGENT} integrations.`);
    }
    const settings = this.seal(await this.prepare(provider, checked, agent));
    const row = await this.prisma.agentIntegration.create({
      data: {
        agentId,
        provider: provider.id,
        name: dto.name ?? provider.name,
        whenToUse: dto.whenToUse ?? provider.whenToUse,
        settings,
        enabled: dto.enabled ?? true,
      },
    });
    await this.activity.log('integration.added', 'integration', row.id, `Connected ${provider.name} to "${agent.name}"`);
    return this.toView(row);
  }

  async update(agentId: string, id: string, dto: UpdateIntegrationDto) {
    const row = await this.require(agentId, id);
    const data: Prisma.AgentIntegrationUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.whenToUse !== undefined) data.whenToUse = dto.whenToUse;
    if (dto.enabled !== undefined) data.enabled = dto.enabled;
    if (dto.settings !== undefined) {
      const provider = findProvider(row.provider);
      const checked = this.check(provider, dto.settings, this.open(row) ?? {});
      this.requireSecret();
      data.settings = this.seal(await this.prepare(provider, checked, await this.agents.require(agentId)));
      data.lastError = null;
    }
    const updated = await this.prisma.agentIntegration.update({ where: { id }, data });
    await this.activity.log('integration.updated', 'integration', id, `Updated integration "${updated.name}"`);
    return this.toView(updated);
  }

  async remove(agentId: string, id: string): Promise<void> {
    const row = await this.require(agentId, id);
    await this.prisma.agentIntegration.delete({ where: { id } });
    this.uses.delete(id);
    await this.activity.log('integration.removed', 'integration', id, `Removed integration "${row.name}"`);
  }

  /** Checks what the owner entered without contacting the app; throws when it cannot be right. */
  checkOnly(providerId: string, input: Record<string, unknown>): void {
    this.check(findProvider(providerId), input);
  }

  /** Checks a connection that has not been saved. */
  async test(providerId: string, input: Record<string, unknown>) {
    const provider = findProvider(providerId);
    return this.tryConnection(provider, this.check(provider, input), null);
  }

  /** Checks a saved connection, with any changes the owner has made in the form. */
  async testSaved(agentId: string, id: string, input: Record<string, unknown> = {}) {
    const row = await this.require(agentId, id);
    const { name } = await this.agents.require(agentId);
    const provider = findProvider(row.provider);
    return this.tryConnection(provider, this.check(provider, input, this.open(row) ?? {}), { id: agentId, name });
  }

  private async tryConnection(provider: Provider, settings: IntegrationSettings, agent: ActionContext['agent']) {
    try {
      return { ok: true, message: await provider.test(settings, this.context(agent, null, settings['timeZone'])) };
    } catch (error) {
      return { ok: false, message: this.explain(provider, error) };
    }
  }

  // --------------------------------------------------------------- runtime

  /**
   * The agent's enabled integrations as tools, or null when it has none that work. `owner` says that
   * the owner is the one talking. Without it, private apps such as Gmail do not exist for the model.
   */
  async toolsFor(agent: { id: string; name: string }, { owner = false }: { owner?: boolean } = {}): Promise<AgentTools | null> {
    const rows = await this.prisma.agentIntegration.findMany({ where: { agentId: agent.id, enabled: true }, orderBy: { createdAt: 'asc' } });
    const tools = new Map<string, { row: AgentIntegration; provider: Provider; action: ProviderAction; settings: IntegrationSettings }>();
    const prefixes = new Set<string>();
    let timeZone: string | undefined;
    for (const row of rows) {
      const provider = PROVIDERS.find((p) => p.id === row.provider);
      if (!provider || (provider.ownerOnly && !owner)) continue;
      const settings = this.open(row);
      if (!settings) continue;
      let prefix = provider.id;
      for (let n = 2; prefixes.has(prefix); n++) prefix = `${provider.id}_${n}`;
      prefixes.add(prefix);
      timeZone ??= settings['timeZone'];
      for (const action of provider.actions) {
        tools.set(action.name ? `${prefix}_${action.name}` : prefix, { row, provider, action, settings });
      }
    }
    if (!tools.size) return null;

    const zone = timeZone ?? DEFAULT_TIME_ZONE;
    return {
      timeZone: zone,
      declarations: Array.from(tools, ([name, { row, action }]) => ({
        name,
        description: `${action.action} The owner calls it "${row.name}". When to use it: ${row.whenToUse}`,
        parametersJsonSchema: action.parameters,
      })),
      run: async ({ name = '', args = {} }, conversationId) => {
        const tool = tools.get(name);
        if (!tool) return { name, ok: false, response: { error: 'There is no such tool.' } };
        const { row, provider, action, settings } = tool;
        const context = this.context({ id: agent.id, name: agent.name }, conversationId, zone);
        const result = await this.act(row, provider, owner, () => action.run(settings, args, context));
        return action.readOnly ? { ...result, lookup: true } : result;
      },
    };
  }

  private async act(row: AgentIntegration, provider: Provider, owner: boolean, action: () => Promise<string>): Promise<ActionResult> {
    try {
      this.countUse(row.id);
      const output = await action();
      await this.note(row.id, { lastUsedAt: new Date(), lastError: null });
      return { name: row.name, ok: true, response: { output } };
    } catch (error) {
      if (error instanceof MissingDetailError) return { name: row.name, ok: false, response: { error: `${error.message} Ask the visitor for it.` } };
      if (error instanceof RefusedError) return { name: row.name, ok: false, response: { error: error.message } };
      await this.note(row.id, { lastError: this.explain(provider, error).slice(0, 300) });
      if (owner && error instanceof GoogleAccessError) return { name: row.name, ok: false, response: { error: `Not done. Tell the owner: ${error.message}` } };
      // The reason is for the owner; it could tell a visitor how things are set up.
      return { name: row.name, ok: false, response: { error: 'This could not be done right now. Say so, and do not claim that it was done.' } };
    }
  }

  private countUse(id: string): void {
    const recent = (this.uses.get(id) ?? []).filter((at) => at > Date.now() - HOUR_MS);
    if (recent.length >= MAX_USES_PER_HOUR) {
      throw new IntegrationError(`Paused: it was used ${MAX_USES_PER_HOUR} times within an hour.`);
    }
    this.uses.set(id, [...recent, Date.now()]);
  }

  private async note(id: string, data: Prisma.AgentIntegrationUpdateInput): Promise<void> {
    try {
      await this.prisma.agentIntegration.update({ where: { id }, data });
    } catch (error) {
      this.logger.warn(`Could not note the use of integration ${id}: ${(error as Error).message}`);
    }
  }

  // --------------------------------------------------------------- helpers

  private async require(agentId: string, id: string): Promise<AgentIntegration> {
    const row = await this.prisma.agentIntegration.findFirst({ where: { id, agentId } });
    if (!row) throw new NotFoundException('Integration not found.');
    return row;
  }

  private check(provider: Provider, input: Record<string, unknown>, saved?: IntegrationSettings): IntegrationSettings {
    try {
      return checkSettings(provider, input, saved);
    } catch (error) {
      if (error instanceof IntegrationError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  private context(agent: ActionContext['agent'], conversationId: string | null, timeZone = DEFAULT_TIME_ZONE): ActionContext {
    return { http: this.http, google: this.google, agent, conversationId, timeZone };
  }

  /** Lets the app set up what it needs, such as a new sheet, before its settings are stored. */
  private async prepare(provider: Provider, settings: IntegrationSettings, { id, name }: { id: string; name: string }) {
    try {
      return (await provider.prepare?.(settings, this.context({ id, name }, null))) ?? settings;
    } catch (error) {
      if (error instanceof IntegrationError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  private requireSecret(): void {
    if (this.config.embedSessionSecretIsTemporary) {
      throw new ServiceUnavailableException('Set EMBED_SESSION_SECRET (32 characters or more) on the server first. It protects the saved keys.');
    }
  }

  private seal(settings: IntegrationSettings): string {
    this.requireSecret();
    return sealSettings(settings, this.config.embedSessionSecret);
  }

  /** Null when the settings were saved with a different EMBED_SESSION_SECRET. */
  private open(row: AgentIntegration): IntegrationSettings | null {
    try {
      return openSettings(row.settings, this.config.embedSessionSecret);
    } catch {
      this.logger.warn(`The settings of integration ${row.id} cannot be read. Was EMBED_SESSION_SECRET changed?`);
      return null;
    }
  }

  private explain(provider: Provider, error: unknown): string {
    if (error instanceof IntegrationError) return error.message;
    this.logger.error(`${provider.name} integration failed: ${(error as Error).message}`);
    return 'Something went wrong on this server.';
  }

  private toView(row: AgentIntegration) {
    const settings = this.open(row);
    const fields = PROVIDERS.find((p) => p.id === row.provider)?.fields ?? [];
    const saved = fields.filter((f) => settings?.[f.key]);
    return {
      id: row.id,
      provider: row.provider,
      name: row.name,
      whenToUse: row.whenToUse,
      enabled: row.enabled,
      settings: Object.fromEntries(saved.filter((f) => !f.secret).map((f) => [f.key, settings?.[f.key] ?? ''])),
      savedSecrets: saved.filter((f) => f.secret).map((f) => f.key),
      needsSetup: !settings,
      lastUsedAt: row.lastUsedAt,
      lastError: row.lastError,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
