import { Global, Module } from '@nestjs/common';
import { DocumentParserService } from './document-parser.service';
import { IngestionService } from './ingestion.service';
import { KnowledgeController } from './knowledge.controller';
import { KnowledgeService } from './knowledge.service';
import { RetrievalService } from './retrieval.service';
import { UrlFetcherService } from './url-fetcher.service';

@Global()
@Module({
  controllers: [KnowledgeController],
  providers: [KnowledgeService, IngestionService, RetrievalService, DocumentParserService, UrlFetcherService],
  exports: [RetrievalService],
})
export class KnowledgeModule {}
