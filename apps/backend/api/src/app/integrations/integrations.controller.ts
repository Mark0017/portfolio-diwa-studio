import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { OwnerGuard } from '../auth/owner.guard';
import { CreateIntegrationDto, TestIntegrationDto, TestSavedIntegrationDto, UpdateIntegrationDto } from './integrations.dto';
import { IntegrationsService } from './integrations.service';

@Controller('admin')
@UseGuards(OwnerGuard)
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get('integration-providers')
  catalog() {
    return this.integrations.catalog();
  }

  /** Whether the settings are complete and well formed. Unlike a test, this contacts nobody. */
  @Post('integration-providers/:provider/check')
  @HttpCode(204)
  check(@Param('provider') provider: string, @Body() dto: TestIntegrationDto): void {
    this.integrations.checkOnly(provider, dto.settings);
  }

  /** Checks a connection before it is saved, so it also works for an agent that is being created. */
  @Post('integration-providers/:provider/test')
  @HttpCode(200)
  test(@Param('provider') provider: string, @Body() dto: TestIntegrationDto) {
    return this.integrations.test(provider, dto.settings);
  }

  @Get('agents/:agentId/integrations')
  list(@Param('agentId', ParseUUIDPipe) agentId: string) {
    return this.integrations.list(agentId);
  }

  @Post('agents/:agentId/integrations')
  create(@Param('agentId', ParseUUIDPipe) agentId: string, @Body() dto: CreateIntegrationDto) {
    return this.integrations.create(agentId, dto);
  }

  @Patch('agents/:agentId/integrations/:id')
  update(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIntegrationDto,
  ) {
    return this.integrations.update(agentId, id, dto);
  }

  @Post('agents/:agentId/integrations/:id/test')
  @HttpCode(200)
  testSaved(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TestSavedIntegrationDto,
  ) {
    return this.integrations.testSaved(agentId, id, dto.settings);
  }

  @Delete('agents/:agentId/integrations/:id')
  @HttpCode(204)
  async remove(@Param('agentId', ParseUUIDPipe) agentId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.integrations.remove(agentId, id);
  }
}
