import { Global, Module } from '@nestjs/common';
import { AgentLoaderService } from './agent-loader.service';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { ModelKeysService } from './model-keys.service';

@Global()
@Module({
  controllers: [AgentsController],
  providers: [AgentsService, AgentLoaderService, ModelKeysService],
  exports: [AgentsService, AgentLoaderService, ModelKeysService],
})
export class AgentsModule {}
