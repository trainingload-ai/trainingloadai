import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  deploymentThrottlingPolicy,
  resolveRequestClientIp,
  type ThrottlingRequest,
} from './deployment-throttling-policy';

export function isGloballyThrottledApiPath(url: string): boolean {
  return (
    url.startsWith('/public') ||
    url.startsWith('/demo') ||
    url.startsWith('/ai') ||
    url.startsWith('/api/self-host/bootstrap') ||
    url.startsWith('/users/data-exports') ||
    url.startsWith('/users/location-context') ||
    Boolean(deploymentThrottlingPolicy(url))
  );
}

@Injectable()
export class ApiThrottlerGuard extends ThrottlerGuard {
  /**
   * 是否启用限流
   *
   * 规则：
   * - 对 Core 高成本接口及当前部署显式登记的扩展接口生效
   * - 其它业务接口不做全局限流，避免误伤
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { req } = this.getRequestResponse(context);
    const url = String(req?.originalUrl || req?.url || '');

    if (!isGloballyThrottledApiPath(url)) {
      return true;
    }
    return super.canActivate(context);
  }

  /**
   * Resolve the rate-limit bucket key for the incoming request.
   *
   * Rules:
   * - `/demo` and authenticated Public Demo requests: bucket by verified visitor IP.
   * - `/ai`, data exports, and registered deployment policies: prefer authenticated user ID, else verified visitor IP.
   * - `/public` and other globally throttled anonymous routes: bucket by verified visitor IP.
   */
  protected async getTracker(
    req: Record<string, unknown> & {
      originalUrl?: string;
      url?: string;
      ip?: string;
      headers?: Record<string, unknown>;
      socket?: { remoteAddress?: string | null };
      connection?: { remoteAddress?: string | null };
      session?: { user?: { id?: unknown } };
      user?: { id?: unknown };
      auth?: { user?: { id?: unknown } };
      publicDemo?: { subject?: unknown };
    },
  ): Promise<string> {
    const url = String(req?.originalUrl || req?.url || '');
    if (req?.publicDemo?.subject === 'demo_guest' || url.startsWith('/demo')) {
      return `demo-ip:${resolveRequestClientIp(req)}`;
    }
    const deploymentPolicy = deploymentThrottlingPolicy(url);
    const deploymentTracker = deploymentPolicy?.tracker?.(
      req as ThrottlingRequest,
      url,
    );
    if (deploymentTracker) return deploymentTracker;
    if (
      url.startsWith('/ai') ||
      url.startsWith('/users/data-exports') ||
      url.startsWith('/users/location-context') ||
      Boolean(deploymentPolicy)
    ) {
      const userId =
        req?.session?.user?.id ?? req?.user?.id ?? req?.auth?.user?.id ?? null;
      if (userId) return `u:${String(userId)}`;
      return `ip:${resolveRequestClientIp(req)}`;
    }
    return `ip:${resolveRequestClientIp(req)}`;
  }
}
