import { Global, Module } from '@nestjs/common';
import { GoogleAccountsService } from './google/google-accounts.service';
import { GoogleController } from './google/google.controller';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';
import { OutboundHttp } from './outbound-http';

@Global()
@Module({
  controllers: [IntegrationsController, GoogleController],
  providers: [IntegrationsService, GoogleAccountsService, OutboundHttp],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
