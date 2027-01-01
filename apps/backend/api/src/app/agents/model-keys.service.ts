import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { ConversationChannel } from '../../generated/prisma/client';
import { AppConfigService } from '../config/app-config.service';
import { openSettings, sealSettings } from '../integrations/settings-cipher';
import { PrismaService } from '../prisma/prisma.service';
import type { RuntimeAgent } from './agent-loader.service';

export const CHAT_PROVIDERS = [
  { id: 'openai', label: 'OpenAI', models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'] },
  { id: 'anthropic', label: 'Claude by Anthropic', models: ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6'] },
];

export class ModelKeyDto {
  @IsIn(['TEXT', 'VOICE']) channel!: ConversationChannel;
  @IsIn(['default', 'openai', 'anthropic', 'google']) provider!: string;
  @IsOptional() @IsString() @MaxLength(100) model?: string;
  @IsOptional() @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @Matches(/^[!-~]{16,1000}$/, { message: 'Enter a valid API key without spaces.' })
  apiKey?: string;
}

type Selection = RuntimeAgent['modelKeys'][number];

@Injectable()
export class ModelKeysService {
  constructor(private readonly prisma: PrismaService, private readonly config: AppConfigService) {}

  async save(agentId: string, { channel, provider, model, apiKey }: ModelKeyDto): Promise<void> {
    if (provider === 'default') {
      await this.prisma.agent.update({ where: { id: agentId }, data: {
        updatedAt: new Date(), modelKeys: { deleteMany: { channel } },
      } });
      return;
    }
    if (this.config.embedSessionSecretIsTemporary) {
      throw new ServiceUnavailableException('Set a permanent EMBED_SESSION_SECRET on the server before saving provider keys.');
    }
    const supported = channel === 'TEXT'
      ? CHAT_PROVIDERS.some((p) => p.id === provider && model && p.models.includes(model))
      : provider === 'google' && !model;
    if (!supported) throw new BadRequestException('Choose a supported provider and model for this channel.');
    const where = { agentId_channel: { agentId, channel } };
    if (!apiKey) {
      // A model change may reuse a key only on the same provider and channel.
      if (channel !== 'TEXT') throw new BadRequestException('Enter your API key.');
      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.agentModelKey.updateMany({ where: { agentId, channel, provider }, data: { model } });
        if (!updated.count) throw new BadRequestException('Enter your API key for this provider.');
        await tx.agent.update({ where: { id: agentId }, data: { updatedAt: new Date() } });
      });
      return;
    }
    if ((apiKey.startsWith('sk-ant-') && provider !== 'anthropic') ||
        (apiKey.startsWith('sk-') && !apiKey.startsWith('sk-ant-') && provider !== 'openai') ||
        (apiKey.startsWith('AIza') && provider !== 'google')) {
      throw new BadRequestException('The key looks like it belongs to another provider.');
    }
    const sealedKey = sealSettings({ apiKey }, this.secret(agentId, channel, provider));
    const values = { provider, model: model ?? null, sealedKey };
    await this.prisma.agent.update({
      where: { id: agentId },
      data: { updatedAt: new Date(), modelKeys: { upsert: { where, create: { channel, ...values }, update: values } } },
    });
  }

  /** Only the runtime loads credentials. A removed, rotated or unreadable key never falls back to another account. */
  async read(agentId: string, selection: Selection): Promise<string> {
    const { channel, provider } = selection;
    const row = await this.prisma.agentModelKey.findUnique({ where: { agentId_channel: { agentId, channel } } });
    if (row && row.provider === provider && row.model === selection.model) {
      try {
        const { apiKey } = openSettings(row.sealedKey, this.secret(agentId, channel, provider));
        if (apiKey) return apiKey;
      } catch {
        // Do not include provider credentials or encryption errors in a response.
      }
    }
    throw new ServiceUnavailableException('The agent’s AI provider key is unavailable. Reconnect it under AI models.');
  }

  private secret(id: string, channel: string, provider: string): string {
    return `${this.config.embedSessionSecret}:model:${id}:${channel}:${provider}`;
  }
}
