import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { OwnerGuard } from './owner.guard';
import { SupabaseJwtService } from './supabase-jwt.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [SupabaseJwtService, OwnerGuard],
  exports: [SupabaseJwtService, OwnerGuard],
})
export class AuthModule {}
