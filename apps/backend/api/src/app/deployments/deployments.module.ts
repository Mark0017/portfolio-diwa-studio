import { Global, Module } from '@nestjs/common';
import { DeploymentAccessService } from './deployment-access.service';
import { SessionTokenService } from './session-token.service';

@Global()
@Module({
  providers: [DeploymentAccessService, SessionTokenService],
  exports: [DeploymentAccessService, SessionTokenService],
})
export class DeploymentsModule {}
