import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppConfigService } from '../config/app-config.service';
import { bearerToken } from '../common/utils/http';
import { SupabaseJwtService, type SupabaseUser } from './supabase-jwt.service';

export type OwnerRequest = Request & { owner?: SupabaseUser };

/**
 * Admin authorization: a valid Supabase session is not enough — the authenticated user id
 * must equal OWNER_USER_ID. Client-supplied ids are never trusted.
 */
@Injectable()
export class OwnerGuard implements CanActivate {
  constructor(
    private readonly jwt: SupabaseJwtService,
    private readonly config: AppConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<OwnerRequest>();
    const token = bearerToken(req);
    if (!token) throw new UnauthorizedException('Sign in required.');

    const ownerId = this.config.ownerUserId;
    if (!ownerId) {
      throw new ServiceUnavailableException('The owner account is not configured on the server (OWNER_USER_ID).');
    }

    const user = await this.jwt.verify(token);
    if (user.id !== ownerId) {
      throw new ForbiddenException('This account is not authorized to access the admin panel.');
    }
    req.owner = user;
    return true;
  }
}

/** Injects the verified owner (only valid on routes guarded by OwnerGuard). */
export const CurrentOwner = createParamDecorator((_: unknown, ctx: ExecutionContext): SupabaseUser => {
  const req = ctx.switchToHttp().getRequest<OwnerRequest>();
  if (!req.owner) throw new UnauthorizedException();
  return req.owner;
});
