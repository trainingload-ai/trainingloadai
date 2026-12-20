import { CapabilityAuditService } from '../capability-audit.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { SessionOnly } from '@/oauth/session-only.decorator';
import { RequiresRuntimeCapability } from '@/runtime-capabilities/requires-runtime-capability.decorator';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import {
  MCP_PAT_ALLOWED_SCOPES,
  MCP_PAT_DEFAULT_EXPIRES_IN_DAYS,
  MCP_PAT_DEFAULT_SCOPES,
  MCP_PAT_MAX_ACTIVE_TOKENS_PER_USER,
  MCP_PAT_MAX_EXPIRES_IN_DAYS,
} from './mcp-access-token.constants';
import { McpAccessTokenService } from './mcp-access-token.service';

@Controller('mcp/tokens')
@RequiresRuntimeCapability('agent-api')
@SessionOnly()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@SkipThrottle({ ai: true, aiCoachRead: true })
export class McpAccessTokenController {
  constructor(
    private readonly tokens: McpAccessTokenService,
    private readonly audit: CapabilityAuditService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUserId() userId: string) {
    const tokens = await this.tokens.listTokens(userId);
    return {
      tokens: await this.audit.withActivity(
        userId,
        tokens,
        (row) => 'pat:' + row.id,
        (row) => row.createdAt,
      ),
      allowedScopes: [...MCP_PAT_ALLOWED_SCOPES],
      defaultScopes: [...MCP_PAT_DEFAULT_SCOPES],
      maxActiveTokens: MCP_PAT_MAX_ACTIVE_TOKENS_PER_USER,
      defaultExpiresInDays: MCP_PAT_DEFAULT_EXPIRES_IN_DAYS,
      maxExpiresInDays: MCP_PAT_MAX_EXPIRES_IN_DAYS,
      allowNeverExpire: this.tokens.allowsNeverExpire(),
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  create(@CurrentUserId() userId: string, @Body() body: unknown) {
    return this.tokens.createToken(userId, body);
  }

  @Delete(':id')
  @Header('Cache-Control', 'no-store')
  revoke(@CurrentUserId() userId: string, @Param('id') id: string) {
    return this.tokens.revokeToken(userId, id);
  }
}
