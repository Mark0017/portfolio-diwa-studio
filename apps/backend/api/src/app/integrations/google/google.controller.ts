import { Body, Controller, Delete, Get, Header, HttpCode, Post, Query, Redirect, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsUUID } from 'class-validator';
import type { Request } from 'express';
import { OwnerGuard } from '../../auth/owner.guard';
import { requestOrigin } from '../../common/utils/http';
import { GOOGLE_ACCESS, type GoogleAccess } from './google-access';
import { GoogleAccountsService } from './google-accounts.service';

export class ConnectGoogleDto {
  /** The agent whose Integrations tab to return to. */
  @IsUUID() agentId!: string;
  @IsIn(GOOGLE_ACCESS) access!: GoogleAccess;
}

@Controller('admin/google')
export class GoogleController {
  constructor(private readonly google: GoogleAccountsService) {}

  @Get()
  @UseGuards(OwnerGuard)
  status() {
    return this.google.status();
  }

  @Post('connect')
  @HttpCode(200)
  @UseGuards(OwnerGuard)
  async connect(@Body() dto: ConnectGoogleDto, @Req() req: Request) {
    return { url: await this.google.connectUrl(dto, requestOrigin(req)) };
  }

  /**
   * Google sends the owner's browser here. That request carries no admin token, so this route is
   * protected by the signed, single-use state value instead (see google-state.ts).
   */
  @Get('callback')
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Header('Cache-Control', 'no-store')
  @Redirect()
  async callback(@Query() query: Record<string, unknown>) {
    return { url: await this.google.finish(query), statusCode: 302 };
  }

  @Get('calendars')
  @UseGuards(OwnerGuard)
  calendars() {
    return this.google.calendars();
  }

  @Delete()
  @UseGuards(OwnerGuard)
  disconnect() {
    return this.google.disconnect();
  }
}
