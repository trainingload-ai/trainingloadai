import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { SessionOnly } from '@/oauth/session-only.decorator';
import {
  isCorsOriginAllowed,
  parseOriginList,
} from '@/bootstrap/cors-origin';
import { RequiresRuntimeCapability } from '@/runtime-capabilities/requires-runtime-capability.decorator';
import { isSelfHostEnvironment } from '@/runtime-capabilities/runtime-capability.resolver';
import type { Request } from 'express';
import { z } from 'zod';
import { settingsMcpTokensUrl } from '../auth/mcp-access-token.constants';
import { MemoryChangesService } from './memory-changes.service';
import { CalendarChangesService } from './calendar-changes.service';
import { DeliveryChangesService } from './delivery-changes.service';

export function isAllowedChangeOrigin(
  rawOrigin: string | string[] | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const originHeader = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  if (!originHeader || originHeader !== originHeader.trim()) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.origin !== originHeader
  ) {
    return false;
  }

  const allowedOrigins = new Set<string>([
    new URL(settingsMcpTokensUrl(env)).origin,
    ...parseOriginList(env.TRUSTED_ORIGINS),
  ]);
  for (const candidate of [
    env.CLIENT_PUBLIC_URL,
    env.SELF_HOST_SITE_ADDRESS,
    env.NEXT_PUBLIC_APP_URL,
  ]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        allowedOrigins.add(url.origin);
      }
    } catch {
      // Ignore invalid env entries.
    }
  }
  if (allowedOrigins.has(parsed.origin)) {
    return true;
  }
  if (
    isSelfHostEnvironment(env) ||
    env.DEPLOYMENT_MODE?.trim().toLowerCase() === 'self-host'
  ) {
    return isCorsOriginAllowed(parsed.origin, env.DOMAIN_BASE?.trim(), [
      ...allowedOrigins,
    ]);
  }
  return false;
}

const decision = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reviewHash: z.string().length(43),
  })
  .strict();
function owner(req: Request) {
  const id = (req as Request & { session?: { user?: { id?: string } } }).session
    ?.user?.id;
  if (!id || req.headers.authorization) throw new UnauthorizedException();
  return id;
}

@Controller('mcp/changes')
@SessionOnly()
@RequiresRuntimeCapability('agent-api')
export class MemoryChangesController {
  constructor(
    private readonly changes: MemoryChangesService,
    @Optional() private readonly calendarChanges?: CalendarChangesService,
    @Optional() private readonly deliveryChanges?: DeliveryChangesService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request) {
    const userId = owner(req);
    const [memory, calendar, delivery] = await Promise.all([
      this.changes.list(userId),
      this.calendarChanges ? this.calendarChanges.list(userId) : [],
      this.deliveryChanges ? this.deliveryChanges.list(userId) : [],
    ]);
    const items = [...memory.items, ...calendar, ...delivery].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return { items };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const userId = owner(req);
    if (
      this.deliveryChanges &&
      (await this.deliveryChanges.existsForUser(userId, id))
    ) {
      return this.deliveryChanges.review(userId, id);
    }
    if (
      this.calendarChanges &&
      (await this.calendarChanges.existsForUser(userId, id))
    ) {
      return this.calendarChanges.review(userId, id);
    }
    return this.changes.review(userId, id);
  }

  @Post(':id/decision')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async decide(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    const userId = owner(req);
    if (
      !isAllowedChangeOrigin(req.headers.origin) ||
      !req.is('application/json')
    )
      throw new ForbiddenException();
    const parsed = decision.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    if (
      this.deliveryChanges &&
      (await this.deliveryChanges.existsForUser(userId, id))
    ) {
      return this.deliveryChanges.review(userId, id, parsed.data);
    }
    if (
      this.calendarChanges &&
      (await this.calendarChanges.existsForUser(userId, id))
    ) {
      return this.calendarChanges.review(userId, id, parsed.data);
    }
    return this.changes.review(userId, id, parsed.data);
  }

  @Post(':id/retry')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async retry(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const userId = owner(req);
    if (!isAllowedChangeOrigin(req.headers.origin)) {
      throw new ForbiddenException();
    }
    if (
      this.deliveryChanges &&
      (await this.deliveryChanges.existsForUser(userId, id))
    ) {
      return this.deliveryChanges.retry(userId, id);
    }
    if (
      this.calendarChanges &&
      (await this.calendarChanges.existsForUser(userId, id))
    ) {
      return this.calendarChanges.retry(userId, id);
    }
    throw new BadRequestException('Retry is only supported for delivery receipts.');
  }
}
