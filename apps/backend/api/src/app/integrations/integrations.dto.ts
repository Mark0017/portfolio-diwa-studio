import { Transform } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** `settings` depends on the app, so checkSettings (providers.ts) checks what is inside. */
export class TestIntegrationDto {
  @IsObject() settings!: Record<string, unknown>;
}

class IntegrationDetailsDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(500) whenToUse?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

export class CreateIntegrationDto extends IntegrationDetailsDto {
  @IsString() @MaxLength(40) provider!: string;
  @IsObject() settings!: Record<string, unknown>;
}

export class UpdateIntegrationDto extends IntegrationDetailsDto {
  @IsOptional() @IsObject() settings?: Record<string, unknown>;
}

export class TestSavedIntegrationDto {
  @IsOptional() @IsObject() settings?: Record<string, unknown>;
}
