import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class FaqItemDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) question!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(5000) answer!: string;
}

export class CreateTextSourceDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsString() @MinLength(1) @MaxLength(500_000) content!: string;
}

export class CreateFaqSourceDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => FaqItemDto)
  items!: FaqItemDto[];
}

export class CreateUrlSourceDto {
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] }) @MaxLength(2000) url!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) name?: string;
}

export class CreateFileSourceDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) name?: string;
}

export class UpdateSourceDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) name?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
  /** TEXT sources: replaces the content and re-ingests. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(500_000) content?: string;
  /** FAQ sources: replaces the items and re-ingests. */
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => FaqItemDto)
  items?: FaqItemDto[];
  /** URL sources: changes the URL and re-ingests. */
  @IsOptional() @IsUrl({ require_protocol: true, protocols: ['http', 'https'] }) @MaxLength(2000) url?: string;
}

export class SearchKnowledgeDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) query!: string;
}
