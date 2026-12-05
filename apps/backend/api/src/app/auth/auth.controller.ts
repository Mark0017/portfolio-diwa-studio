import { Controller, Get, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentOwner, OwnerGuard } from './owner.guard';
import type { SupabaseUser } from './supabase-jwt.service';

@Controller('admin')
@UseGuards(OwnerGuard)
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Confirms owner access and records the sign-in on the owner's profile. */
  @Get('me')
  async me(@CurrentOwner() owner: SupabaseUser) {
    const profile = await this.prisma.adminProfile.upsert({
      where: { supabaseUserId: owner.id },
      create: { supabaseUserId: owner.id, email: owner.email, lastLoginAt: new Date() },
      update: { email: owner.email, lastLoginAt: new Date() },
    });
    return {
      userId: owner.id,
      email: owner.email ?? null,
      displayName: profile.displayName,
      isOwner: true,
      lastLoginAt: profile.lastLoginAt,
    };
  }
}
