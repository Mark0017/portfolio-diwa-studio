import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ActivityModule } from './activity/activity.service';
import { AgentsModule } from './agents/agents.module';
import { AnalyticsController } from './analytics/analytics.controller';
import { AnalyticsService } from './analytics/analytics.service';
import { AgentReportsService } from './analytics/agent-reports.service';
import { AuthModule } from './auth/auth.module';
import { AppConfigModule } from './config/config.module';
import { ContactController } from './contact/contact.controller';
import { ConversationsController } from './conversations/conversations.controller';
import { DeploymentsModule } from './deployments/deployments.module';
import { GeminiModule } from './gemini/gemini.module';
import { HealthController } from './health/health.controller';
import { IntegrationsModule } from './integrations/integrations.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { PrismaModule } from './prisma/prisma.module';
import { PublicController } from './public/public.controller';
import { PlaygroundController } from './runtime/playground.controller';
import { RuntimeModule } from './runtime/runtime.module';
import { StorageModule } from './storage/storage.service';
import { VoiceModule } from './voice/voice.module';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    // Default limit for every route; public endpoints set tighter limits with @Throttle.
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }] }),
    ActivityModule,
    StorageModule,
    GeminiModule,
    AuthModule,
    AgentsModule,
    DeploymentsModule,
    KnowledgeModule,
    IntegrationsModule,
    RuntimeModule,
    VoiceModule,
  ],
  controllers: [
    HealthController,
    PublicController,
    PlaygroundController,
    ConversationsController,
    AnalyticsController,
    ContactController,
  ],
  providers: [AnalyticsService, AgentReportsService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
