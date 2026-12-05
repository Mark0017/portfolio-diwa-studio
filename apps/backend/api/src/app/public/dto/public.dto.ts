import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import type { DeploymentTarget } from '../../deployments/deployment.types';

export class CreateSessionDto {
  @IsIn(['portfolio', 'embed', 'orb']) deployment!: DeploymentTarget;
  /** Optional visitor session id remembered by the client (groups a visitor's conversations). */
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,64}$/) sessionId?: string;
}

export class ChatDto {
  @IsString() @MinLength(1) @MaxLength(20000) message!: string;
  @IsOptional() @IsUUID() conversationId?: string;
}
