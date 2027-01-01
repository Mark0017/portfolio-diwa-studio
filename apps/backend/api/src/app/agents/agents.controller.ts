import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OwnerGuard } from '../auth/owner.guard';
import { GeminiService } from '../gemini/gemini.service';
import { PREBUILT_VOICES, VOICE_LANGUAGES } from '../gemini/model-registry';
import { AgentsService } from './agents.service';
import { CHAT_PROVIDERS, ModelKeyDto, ModelKeysService } from './model-keys.service';
import {
  CreateAgentDto,
  ListAgentsQueryDto,
  SetStatusDto,
  UpdateAgentDto,
  UpdateConfigDto,
  UpdateDeploymentDto,
} from './dto/agent.dto';

@Controller('admin')
@UseGuards(OwnerGuard)
export class AgentsController {
  constructor(
    private readonly agents: AgentsService,
    private readonly gemini: GeminiService,
    private readonly modelKeys: ModelKeysService,
  ) {}

  /** Model and voice options for the configuration forms (validated server-side on save). */
  @Get('models')
  async models() {
    const available = await this.gemini.availableModelIds();
    const mark = <T extends { id: string }>(m: T) => ({ ...m, available: available ? available.has(m.id) : null });
    return {
      text: this.gemini.registry.text.map(mark),
      live: this.gemini.registry.live.map(mark),
      defaultTextModel: this.gemini.registry.defaultTextModel,
      defaultLiveModel: this.gemini.registry.defaultLiveModel,
      voices: PREBUILT_VOICES,
      languages: VOICE_LANGUAGES,
      geminiConfigured: this.gemini.isConfigured,
      chatProviders: CHAT_PROVIDERS,
    };
  }

  @Get('agents')
  list(@Query() query: ListAgentsQueryDto) {
    return this.agents.list(query);
  }

  @Get('agents/categories')
  categories() {
    return this.agents.categories();
  }

  @Post('agents')
  create(@Body() dto: CreateAgentDto) {
    return this.agents.create(dto);
  }

  @Get('agents/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.agents.getDetail(id);
  }

  @Patch('agents/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAgentDto) {
    return this.agents.update(id, dto);
  }

  @Patch('agents/:id/config')
  updateConfig(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateConfigDto) {
    return this.agents.updateConfig(id, dto);
  }

  @Patch('agents/:id/model-key')
  async modelKey(@Param('id', ParseUUIDPipe) id: string, @Body() body: ModelKeyDto) {
    const agent = await this.agents.require(id);
    await this.modelKeys.save(agent.id, body);
    return this.agents.getDetail(agent.id);
  }

  @Patch('agents/:id/deployment')
  updateDeployment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDeploymentDto) {
    return this.agents.updateDeployment(id, dto);
  }

  @Post('agents/:id/status')
  @HttpCode(200)
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetStatusDto) {
    return this.agents.setStatus(id, dto.status);
  }

  @Post('agents/:id/duplicate')
  duplicate(@Param('id', ParseUUIDPipe) id: string) {
    return this.agents.duplicate(id);
  }

  @Post('agents/:id/avatar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  uploadAvatar(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File) {
    return this.agents.uploadAvatar(id, file);
  }

  @Delete('agents/:id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.agents.remove(id);
  }
}
