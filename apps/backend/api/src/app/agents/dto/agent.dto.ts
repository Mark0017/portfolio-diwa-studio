import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { VOICE_LANGUAGES } from '../../gemini/model-registry';

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class VoiceSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() @MaxLength(100) liveModel?: string;
  @IsOptional() @IsString() @MaxLength(60) voiceName?: string;
  @IsOptional() @IsBoolean() speakGreeting?: boolean;
  @IsOptional() @IsString() @MaxLength(500) greetingText?: string | null;
  @IsOptional() @IsBoolean() allowInterruptions?: boolean;
  @IsOptional() @IsIn(['DEFAULT', 'LOW', 'HIGH']) startSensitivity?: string;
  @IsOptional() @IsIn(['DEFAULT', 'LOW', 'HIGH']) endSensitivity?: string;
  @IsOptional() @IsInt() @Min(200) @Max(3000) silenceDurationMs?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(15) maxSessionMinutes?: number;
  @IsOptional() @IsBoolean() showTranscript?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) voiceInstructions?: string | null;
  @IsOptional() @IsBoolean() emotionAware?: boolean;
}

export class AppearanceSettingsDto {
  @IsOptional() @IsString() @MaxLength(120) displayName?: string | null;
  @IsOptional() @Matches(HEX) primaryColor?: string;
  @IsOptional() @Matches(HEX) secondaryColor?: string;
  @IsOptional() @IsIn(['light', 'dark', 'auto']) theme?: string;
  @IsOptional() @Matches(HEX) background?: string | null;
  @IsOptional() @IsIn(['rounded', 'soft', 'square']) bubbleStyle?: string;
  @IsOptional() @IsIn(['bottom-right', 'bottom-left']) position?: string;
  @IsOptional() @IsIn(['compact', 'standard', 'large']) size?: string;
  @IsOptional() @IsString() @MaxLength(40) launcherLabel?: string | null;
  @IsOptional() @IsString() @MaxLength(200) welcomeMessage?: string | null;
  @IsOptional() @IsBoolean() showBranding?: boolean;
  @IsOptional() @IsString() @MaxLength(60) brandingText?: string | null;
  @IsOptional() @IsIn(['aurora', 'pulse', 'minimal']) orbStyle?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsString({ each: true }) @MaxLength(80, { each: true })
  suggestedQuestions?: string[];
}

export class DeploymentSettingsDto {
  @IsOptional() @IsInt() @Min(2) @Max(500) maxMessagesPerConversation?: number | null;
  @IsOptional() @IsString() @MaxLength(40) portfolioCtaLabel?: string | null;
}

export class UpdateConfigDto {
  @IsOptional() @IsString() @MaxLength(20000) systemInstructions?: string;
  @IsOptional() @IsString() @MaxLength(4000) personality?: string | null;
  @IsOptional() @IsString() @MaxLength(120) tone?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) responseStyle?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) primaryObjective?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) audience?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) conversationBehavior?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) greetingMessage?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) fallbackResponse?: string | null;
  @IsOptional() @IsString() @MaxLength(8000) rules?: string | null;
  @IsOptional() @IsString() @MaxLength(8000) additionalInstructions?: string | null;
  @IsOptional() @IsString() @MaxLength(100) model?: string;
  @IsOptional() @IsIn(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH', null]) thinkingLevel?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(2) temperature?: number | null;
  @IsOptional() @IsInt() @Min(64) @Max(65536) maxOutputTokens?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100) historyLimit?: number;
  @IsOptional() @ValidateNested() @Type(() => VoiceSettingsDto) voice?: VoiceSettingsDto;
  @IsOptional() @ValidateNested() @Type(() => AppearanceSettingsDto) appearance?: AppearanceSettingsDto;
}

export class UpdateDeploymentDto {
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsBoolean() portfolioEnabled?: boolean;
  @IsOptional() @IsBoolean() portfolioFeatured?: boolean;
  @IsOptional() @IsBoolean() embedEnabled?: boolean;
  @IsOptional() @IsBoolean() orbEnabled?: boolean;
  @IsOptional() @IsBoolean() allowAllDomains?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(255, { each: true })
  allowedDomains?: string[];
  @IsOptional() @ValidateNested() @Type(() => DeploymentSettingsDto) settings?: DeploymentSettingsDto;
}

export class UpdateAgentDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @Transform(trim) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase letters, numbers and dashes' }) @MaxLength(120)
  slug?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsUrl({ require_protocol: true, protocols: ['https', 'http'] }) @MaxLength(1000) avatarUrl?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) category?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) useCase?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(160, { each: true }) features?: string[];
  @IsOptional() @IsIn(VOICE_LANGUAGES.map((l) => l.code)) language?: string | null;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) contactName?: string | null;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(320) contactEmail?: string | null;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
}

export class CreateAgentDto extends UpdateAgentDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) declare name: string;
  @IsOptional() @ValidateNested() @Type(() => UpdateConfigDto) config?: UpdateConfigDto;
  @IsOptional() @ValidateNested() @Type(() => UpdateDeploymentDto) deployment?: UpdateDeploymentDto;
}

export class ListAgentsQueryDto {
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  @IsOptional() @IsString() @MaxLength(80) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
  @IsOptional() @IsIn(['updatedAt', 'createdAt', 'name']) sort?: 'updatedAt' | 'createdAt' | 'name';
}

export class SetStatusDto {
  @IsIn(['ACTIVE', 'INACTIVE']) status!: 'ACTIVE' | 'INACTIVE';
}
