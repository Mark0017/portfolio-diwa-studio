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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OwnerGuard } from '../auth/owner.guard';
import {
  CreateFaqSourceDto,
  CreateFileSourceDto,
  CreateTextSourceDto,
  CreateUrlSourceDto,
  SearchKnowledgeDto,
  UpdateSourceDto,
} from './dto/knowledge.dto';
import { KnowledgeService } from './knowledge.service';

const MAX_UPLOAD = Number.parseInt(process.env.KNOWLEDGE_MAX_FILE_MB ?? '10', 10) * 1024 * 1024 || 10 * 1024 * 1024;

@Controller('admin/agents/:agentId/knowledge')
@UseGuards(OwnerGuard)
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get()
  list(@Param('agentId', ParseUUIDPipe) agentId: string) {
    return this.knowledge.list(agentId);
  }

  @Post('text')
  createText(@Param('agentId', ParseUUIDPipe) agentId: string, @Body() dto: CreateTextSourceDto) {
    return this.knowledge.createText(agentId, dto);
  }

  @Post('faq')
  createFaq(@Param('agentId', ParseUUIDPipe) agentId: string, @Body() dto: CreateFaqSourceDto) {
    return this.knowledge.createFaq(agentId, dto);
  }

  @Post('url')
  createUrl(@Param('agentId', ParseUUIDPipe) agentId: string, @Body() dto: CreateUrlSourceDto) {
    return this.knowledge.createUrl(agentId, dto);
  }

  @Post('file')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  createFile(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateFileSourceDto,
  ) {
    return this.knowledge.createFile(agentId, file, dto.name);
  }

  @Post('search')
  @HttpCode(200)
  search(@Param('agentId', ParseUUIDPipe) agentId: string, @Body() dto: SearchKnowledgeDto) {
    return this.knowledge.search(agentId, dto.query);
  }

  @Get(':sourceId')
  get(@Param('agentId', ParseUUIDPipe) agentId: string, @Param('sourceId', ParseUUIDPipe) sourceId: string) {
    return this.knowledge.get(agentId, sourceId);
  }

  @Patch(':sourceId')
  update(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Body() dto: UpdateSourceDto,
  ) {
    return this.knowledge.update(agentId, sourceId, dto);
  }

  @Post(':sourceId/reprocess')
  @HttpCode(200)
  reprocess(@Param('agentId', ParseUUIDPipe) agentId: string, @Param('sourceId', ParseUUIDPipe) sourceId: string) {
    return this.knowledge.reprocess(agentId, sourceId);
  }

  @Delete(':sourceId')
  @HttpCode(204)
  async remove(@Param('agentId', ParseUUIDPipe) agentId: string, @Param('sourceId', ParseUUIDPipe) sourceId: string) {
    await this.knowledge.remove(agentId, sourceId);
  }
}
