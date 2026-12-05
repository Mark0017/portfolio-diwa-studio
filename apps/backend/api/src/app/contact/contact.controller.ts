import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Request } from 'express';
import { ActivityService } from '../activity/activity.service';
import { OwnerGuard } from '../auth/owner.guard';
import { isOriginAllowed } from '../common/utils/domains';
import { requestOrigin } from '../common/utils/http';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ContactDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @Transform(trim) @IsEmail() @MaxLength(320) email!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) subject?: string;
  @Transform(trim) @IsString() @MinLength(5) @MaxLength(5000) message!: string;
  /** Honeypot: real visitors never fill this hidden field. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

class ListQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

class MarkDto {
  @IsBoolean() read!: boolean;
}

@Controller()
export class ContactController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly config: AppConfigService,
  ) {}

  /** Portfolio contact form. Stored for the owner to read in the admin panel. */
  @Post('public/contact')
  @Throttle({ default: { limit: 3, ttl: 600_000 } })
  async submit(@Body() dto: ContactDto, @Req() req: Request) {
    const origin = requestOrigin(req);
    if (!origin || !isOriginAllowed(origin, this.config.portfolioOrigins)) {
      throw new BadRequestException('Messages can only be sent from the portfolio website.');
    }
    if (dto.website) return { ok: true }; // silently drop bots
    const message = await this.prisma.contactMessage.create({
      data: { name: dto.name, email: dto.email, subject: dto.subject || null, message: dto.message, origin },
    });
    await this.activity.log('contact.received', 'contact', message.id, `New contact message from ${dto.name}`);
    return { ok: true };
  }

  @Get('admin/contact-messages')
  @UseGuards(OwnerGuard)
  async list(@Query() query: ListQuery) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const [total, items, unread] = await this.prisma.$transaction([
      this.prisma.contactMessage.count(),
      this.prisma.contactMessage.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.contactMessage.count({ where: { readAt: null } }),
    ]);
    return { items, total, unread, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  @Patch('admin/contact-messages/:id')
  @UseGuards(OwnerGuard)
  async mark(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MarkDto) {
    const updated = await this.prisma.contactMessage.updateMany({ where: { id }, data: { readAt: dto.read ? new Date() : null } });
    if (!updated.count) throw new NotFoundException('Message not found.');
    return { ok: true };
  }

  @Delete('admin/contact-messages/:id')
  @UseGuards(OwnerGuard)
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const deleted = await this.prisma.contactMessage.deleteMany({ where: { id } });
    if (!deleted.count) throw new NotFoundException('Message not found.');
  }
}
