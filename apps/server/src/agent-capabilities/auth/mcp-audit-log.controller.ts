import { Controller, Get, Header, Query } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { SessionOnly } from '@/oauth/session-only.decorator';
import { RequiresRuntimeCapability } from '@/runtime-capabilities/requires-runtime-capability.decorator';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { CapabilityAuditService } from '../capability-audit.service';

@Controller('mcp/audit-logs')
@RequiresRuntimeCapability('agent-api')
@SessionOnly()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@SkipThrottle({ ai: true, aiCoachRead: true })
export class McpAuditLogController {
  constructor(private readonly audit: CapabilityAuditService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @CurrentUserId() userId: string,
    @Query('limit') rawLimit?: string,
  ) {
    const parsed = rawLimit ? Number(rawLimit) : 20;
    const limit = Number.isFinite(parsed)
      ? Math.min(Math.max(Math.floor(parsed), 1), 50)
      : 20;
    const items = await this.audit.listRecentForUser(userId, limit);
    return { items };
  }
}
