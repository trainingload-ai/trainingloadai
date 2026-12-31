import { describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  Global,
  Module,
  type INestApplication,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';

jest.mock('@garmin/fitsdk', () => ({
  Decoder: class {},
  Encoder: class {},
  Stream: { fromByteArray: jest.fn() },
  Profile: { types: {} },
}));

jest.mock('@thallesp/nestjs-better-auth', () => {
  const { Global: G, Module: M } =
    jest.requireActual<typeof import('@nestjs/common')>('@nestjs/common');

  class AuthService {
    readonly api = { getSession: jest.fn(async () => null) };
  }

  class TestAuthModule {}
  G()(TestAuthModule);
  M({ providers: [AuthService], exports: [AuthService] })(TestAuthModule);

  const decorator = () => () => undefined;
  return {
    AuthModule: { forRoot: () => TestAuthModule },
    AuthService,
    AllowAnonymous: decorator,
    Optional: decorator,
    Session: decorator,
  };
});

jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers: unknown) => headers),
}));

jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));

jest.mock('@/auth', () => ({
  getAuthConfig: jest.fn(() => ({})),
  sendOtpEmailInternal: jest.fn(),
}));

import { PrismaService } from '@/prisma/prisma.service';
import { SelfHostAccessModule } from '@/deployment/self-host-access.module';
import { SelfHostAiOperationPersistenceModule } from '@/deployment/self-host-ai-operation-persistence.module';
import { DisabledExternalProgramImportModule } from '@/deployment/disabled-external-program-import.module';
import { LocalOnboardingCompletionModule } from '@/onboarding/local-onboarding-completion.module';
import { OnboardingOrchestratorModule } from '@/onboarding/onboarding-orchestrator.module';
import { LocalAccountProviderLifecycleModule } from '@/api/user/local-account-provider-lifecycle.module';
import { RuntimeCapabilityModule } from '@/runtime-capabilities/runtime-capability.module';
import { ACCOUNT_DELETION_LOCAL_DATA } from '@/account-lifecycle/account-deletion-local-data.port';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { I18nService } from 'nestjs-i18n';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AgentCapabilitiesCoreModule } from '../agent-capabilities-core.module';
import { McpAccessTokenService } from '../auth/mcp-access-token.service';
import { MCP_DEPLOYMENT_MODE } from '../ports/agent-capabilities-extensions.port';
import { resolvePrismaPhysicalTableName } from '../prisma-physical-table';

@Global()
@Module({
  providers: [
    AuthService,
    {
      provide: I18nService,
      useValue: { t: (key: string) => key, translate: (key: string) => key },
    },
    {
      provide: ACCOUNT_DELETION_LOCAL_DATA,
      useValue: {
        revokeLocalCredentials: async () => undefined,
        beforeUserDeletion: async () => undefined,
      },
    },
  ],
  exports: [AuthService, I18nService, ACCOUNT_DELETION_LOCAL_DATA],
})
class TestSupportModule {}

const repoRoot = path.resolve(__dirname, '../../../../..');

async function startPGliteChildServer(): Promise<{
  databaseUrl: string;
  stop: () => Promise<void>;
}> {
  const script = `
    import { PGlite } from '@electric-sql/pglite';
    import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
    const db = new PGlite();
    const socket = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0 });
    await socket.start();
    process.stdout.write('READY:' + socket.getServerConn() + '\\n');
    const shutdown = async () => {
      await socket.stop().catch(() => undefined);
      await db.close().catch(() => undefined);
      process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  `;
  const child: ChildProcess = spawn(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      cwd: path.resolve(repoRoot, 'apps/server'),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const address = await new Promise<string>((resolveAddr, rejectAddr) => {
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const match = stdout.match(/READY:([^\r\n]+)/);
      if (match) resolveAddr(match[1].trim());
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.once('error', rejectAddr);
    child.once('exit', (code) => {
      rejectAddr(
        new Error(
          `PGlite child exited prematurely (${code}): ${stderr || stdout}`,
        ),
      );
    });
  });
  return {
    databaseUrl: `postgresql://postgres:postgres@${address}/postgres?sslmode=disable&connection_limit=1`,
    stop: async () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise<void>((done) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          done();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          done();
        });
      });
    },
  };
}

async function parseMcpHttpBody(response: Response): Promise<any> {
  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream')) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    const last = dataLines[dataLines.length - 1];
    return last ? JSON.parse(last) : null;
  }
  return text ? JSON.parse(text) : null;
}

async function runLocalMcpEndToEndSuite(args: {
  dialect: 'pglite' | 'postgresql';
  databaseUrl: string;
}) {
  const prevEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    CORE_MIGRATION_DIALECT: process.env.CORE_MIGRATION_DIALECT,
    SELF_HOST_MODE: process.env.SELF_HOST_MODE,
    AGENT_CAPABILITIES_ENABLED: process.env.AGENT_CAPABILITIES_ENABLED,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    EXTERNAL_PROVIDER_CREDENTIAL_SECRET:
      process.env.EXTERNAL_PROVIDER_CREDENTIAL_SECRET,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    TRUSTED_ORIGINS: process.env.TRUSTED_ORIGINS,
    SELF_HOST_HTTP_BIND: process.env.SELF_HOST_HTTP_BIND,
    SELF_HOST_GATEWAY_ADDRESS: process.env.SELF_HOST_GATEWAY_ADDRESS,
    STORAGE_STRATEGY: process.env.STORAGE_STRATEGY,
    LOCAL_STORAGE_PATH: process.env.LOCAL_STORAGE_PATH,
    MCP_AUDIT_SECRET: process.env.MCP_AUDIT_SECRET,
  };

  process.env.DATABASE_URL = args.databaseUrl;
  process.env.CORE_MIGRATION_DIALECT = args.dialect;
  process.env.SELF_HOST_MODE = 'core-local';
  delete process.env.AGENT_CAPABILITIES_ENABLED;
  process.env.BETTER_AUTH_SECRET = 'a'.repeat(48);
  process.env.EXTERNAL_PROVIDER_CREDENTIAL_SECRET = 'b'.repeat(48);
  process.env.NEXT_PUBLIC_APP_URL = 'http://127.0.0.1:43210';
  process.env.NEXT_PUBLIC_API_URL = 'http://127.0.0.1:43211';
  process.env.TRUSTED_ORIGINS = 'http://127.0.0.1:43210';
  process.env.SELF_HOST_HTTP_BIND = '127.0.0.1';
  process.env.SELF_HOST_GATEWAY_ADDRESS = 'http://:80';
  process.env.STORAGE_STRATEGY = 'LOCAL';
  process.env.LOCAL_STORAGE_PATH = '/tmp/trainingloadai-local-mcp-test-uploads';
  process.env.MCP_AUDIT_SECRET = 'c'.repeat(48);

  const prisma = new PrismaClient({
    datasources: { db: { url: args.databaseUrl } },
  });
  await prisma.$connect();

  let app: INestApplication | undefined;
  try {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        EventEmitterModule.forRoot(),
        TestSupportModule,
        RuntimeCapabilityModule,
        SelfHostAccessModule,
        SelfHostAiOperationPersistenceModule,
        DisabledExternalProgramImportModule,
        LocalOnboardingCompletionModule,
        OnboardingOrchestratorModule,
        LocalAccountProviderLifecycleModule,
        AgentCapabilitiesCoreModule.forRoot({
          providers: [{ provide: MCP_DEPLOYMENT_MODE, useValue: 'local' }],
        }),
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Seed user, settings, active primary plan, and workouts with distinct origins
    const userId = `user_${randomUUID().slice(0, 8)}`;
    const now = new Date();
    await prisma.t_user.create({
      data: {
        id: userId,
        email: `${userId}@local.test`,
        name: 'Local Athlete',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    });
    await prisma.userSetting.createMany({
      data: [{ userId, category: 'UNIT_SYSTEM', value: 'METRIC' }],
    });

    const utcDateOffset = (days: number) => {
      const date = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate() + days,
        ),
      );
      return { date, iso: date.toISOString().slice(0, 10) };
    };
    const planStart = utcDateOffset(-6);
    const reviewThrough = utcDateOffset(0);
    const ownWorkoutDate = utcDateOffset(2);
    const thirdPartyWorkoutDate = utcDateOffset(3);
    const futureAddWorkoutDate = utcDateOffset(4);

    const plan = await prisma.plan.create({
      data: {
        userId,
        title: 'Local Marathon Plan',
        status: 'ACTIVE',
        startDate: planStart.date,
      },
    });
    const ownWorkout = await prisma.planWorkout.create({
      data: {
        userId,
        planId: plan.id,
        dayOffset: 8,
        scheduledDate: ownWorkoutDate.date,
        sportType: 'RUN',
        name: 'TrainingLoad Coach Tempo',
        text: 'work 20m hr z2',
        structureKind: 'ENDURANCE',
        plannedDurationSeconds: 1200,
        origin: 'TRAININGLOADAI',
        status: 'PLANNED',
        revision: 1,
        steps: {
          create: {
            orderIndex: 1,
            stepType: 'WORK',
            durationType: 'TIME',
            durationValue: 1200,
            durationUnit: 'SECONDS',
            targetType: 'OPEN',
          },
        },
      },
    });
    const thirdPartyWorkout = await prisma.planWorkout.create({
      data: {
        userId,
        planId: plan.id,
        dayOffset: 9,
        scheduledDate: thirdPartyWorkoutDate.date,
        sportType: 'RUN',
        name: 'Intervals Synced Run',
        text: 'work 30m hr z2',
        structureKind: 'ENDURANCE',
        plannedDurationSeconds: 1800,
        origin: 'THIRD_PARTY',
        sourceProvider: 'intervals_icu',
        status: 'PLANNED',
        revision: 1,
        steps: {
          create: {
            orderIndex: 1,
            stepType: 'WORK',
            durationType: 'TIME',
            durationValue: 1800,
            durationUnit: 'SECONDS',
            targetType: 'OPEN',
          },
        },
      },
    });

    const tokens = moduleRef.get(McpAccessTokenService);

    // 1. PAT prerequisite validation & lifecycle (default 90d + never-expire null)
    await expect(
      tokens.createToken(userId, {
        name: 'Bad Scope PAT',
        scopes: ['memory:propose'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      tokens.createToken(userId, {
        name: 'Bad Delivery PAT',
        scopes: ['plan:read', 'delivery:propose'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const readOnlyPat = await tokens.createToken(userId, {
      name: 'Claude Code Read-Only',
      scopes: ['activity:read', 'training:read', 'plan:read'],
    });
    expect(readOnlyPat.token).toMatch(/^tl_mcp_[A-Za-z0-9_-]{43}$/);
    expect(readOnlyPat.accessToken.expiresAt).not.toBeNull();

    const fullNeverExpirePat = await tokens.createToken(userId, {
      name: 'Codex Local Full',
      scopes: [
        'profile:read',
        'activity:read',
        'training:read',
        'plan:read',
        'plan:propose',
        'competition:read',
        'health:read',
        'memory:read',
        'memory:propose',
        'delivery:propose',
      ],
      expiresInDays: null,
    });
    expect(fullNeverExpirePat.accessToken.expiresAt).toBeNull();
    expect(fullNeverExpirePat.accessToken.status).toBe('active');

    const storedRow = await prisma.mcpAccessToken.findUnique({
      where: { id: fullNeverExpirePat.accessToken.id },
    });
    expect(storedRow?.tokenHash).toBe(
      tokens.hashToken(fullNeverExpirePat.token),
    );
    expect(storedRow?.tokenHash).not.toBe(fullNeverExpirePat.token);
    expect(storedRow?.expiresAt).toBeNull();

    // 2. Local Transport Security: 401 without Bearer, Cookie rejected, Host/Origin blocked, /mcp/setup.md local
    const unauthRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: 'better-auth.session_token=fake-cookie',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get('www-authenticate')).not.toContain(
      'resource_metadata',
    );
    const unauthJson = await unauthRes.json();
    expect(unauthJson.authMethod).toBe('personal_access_token');

    const badOriginRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example.test',
        authorization: `Bearer ${readOnlyPat.token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(badOriginRes.status).toBe(403);
    expect((await badOriginRes.json()).error).toBe('forbidden_origin');

    const setupRes = await fetch(`${baseUrl}/mcp/setup.md`);
    expect(setupRes.status).toBe(200);
    const setupMd = await setupRes.text();
    expect(setupMd).toContain('TrainingLoad.ai Local MCP Setup Guide');
    expect(setupMd).toContain('TRAININGLOADAI_MCP_TOKEN');
    expect(setupMd).toContain('serverName: trainingloadai');
    expect(setupMd).not.toContain('oauth-protected-resource');

    const callMcp = async (token: string, body: Record<string, unknown>) => {
      const res = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-11-25',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: await parseMcpHttpBody(res) };
    };

    // 3. tools/list dynamic scope filtering
    const roTools = await callMcp(readOnlyPat.token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    });
    expect(roTools.status).toBe(200);
    const roToolNames: string[] = roTools.json.result.tools.map(
      (t: { name: string }) => t.name,
    );
    expect(roToolNames).toContain('get_connection_status');
    expect(roToolNames).toContain('review_training');
    expect(roToolNames).not.toContain('read_athlete_memory');
    expect(roToolNames).not.toContain('apply_memory_change');
    expect(roToolNames).not.toContain('apply_calendar_change');

    const fullTools = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    expect(fullTools.status).toBe(200);
    const fullToolNames: string[] = fullTools.json.result.tools.map(
      (t: { name: string }) => t.name,
    );
    expect(fullToolNames).toContain('read_athlete_memory');
    expect(fullToolNames).toContain('apply_memory_change');
    expect(fullToolNames).toContain('apply_calendar_change');
    expect(fullToolNames).toContain('apply_delivery');

    // 4. Real tool calls: get_connection_status & review_training
    const statusCall = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_connection_status', arguments: {} },
    });
    expect(statusCall.status).toBe(200);
    expect(statusCall.json.result.isError).not.toBe(true);
    const statusPayload = statusCall.json.result.structuredContent;
    expect(statusPayload.authMethod).toBe('personal_access_token');
    expect(statusPayload.scopes).toContain('plan:propose');

    const reviewCall = await callMcp(readOnlyPat.token, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'review_training',
        arguments: {
          period: { from: planStart.iso, through: reviewThrough.iso },
        },
      },
    });
    expect(reviewCall.status).toBe(200);
    expect(reviewCall.json.result.isError).not.toBe(true);

    // Seed an editable athlete memory document with a unique section heading
    const memoryDocs = moduleRef.get(AthleteMemoryDocumentService);
    const initialDoc = await memoryDocs.read(userId);
    await memoryDocs.save({
      userId,
      markdown: '## Preferences\n- Enjoys morning aerobic runs.\n',
      expectedVersion: initialDoc.version,
    });

    // 5. Athlete memory read + apply_memory_change optimistic version lock (incl. xmin::text + FOR SHARE)
    const memRead = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'read_athlete_memory', arguments: {} },
    });
    expect(memRead.status).toBe(200);
    expect(memRead.json.result.isError).not.toBe(true);
    const initialVersion = memRead.json.result.structuredContent.version;
    const firstSectionId = 'Preferences';

    const memApply = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'apply_memory_change',
        arguments: {
          requestKey: `mem-append-${randomUUID()}`,
          baseVersion: initialVersion,
          sectionId: firstSectionId,
          patch: {
            op: 'append',
            after: 'Prefers morning easy runs around 06:30.',
          },
        },
      },
    });
    expect(memApply.status).toBe(200);
    expect(memApply.json.result.isError).not.toBe(true);
    expect(memApply.json.result.structuredContent.status).toBe('applied');
    expect(memApply.json.result.structuredContent.receipt.version).toBe(
      initialVersion + 1,
    );

    // Stale baseVersion conflict must fail cleanly
    const memStale = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'apply_memory_change',
        arguments: {
          requestKey: `mem-stale-${randomUUID()}`,
          baseVersion: initialVersion,
          sectionId: firstSectionId,
          patch: {
            op: 'append',
            after: 'Should fail due to stale version.',
          },
        },
      },
    });
    expect(memStale.status).toBe(200);
    expect(memStale.json.result.isError).toBe(true);

    // 6. Calendar change & EXTERNAL_AI ownership model
    const addPreview = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'preview_workouts',
        arguments: {
          edits: [
            {
              type: 'add',
              clientWorkoutKey: 'ai-easy-1',
              toDate: futureAddWorkoutDate.iso,
              workout: {
                name: 'AI Easy Aerobic Run',
                sportType: 'RUN',
                workoutText: 'work 30m hr z2',
              },
            },
          ],
          delivery: { mode: 'local' },
        },
      },
    });
    expect(addPreview.status).toBe(200);
    expect(addPreview.json.result.isError).not.toBe(true);
    expect(addPreview.json.result.structuredContent.canSubmit).toBe(true);
    const addBaseline = addPreview.json.result.structuredContent.baseline;

    const addApply = await callMcp(fullNeverExpirePat.token, {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: {
        name: 'apply_calendar_change',
        arguments: {
          requestKey: `cal-add-${randomUUID()}`,
          previewDigest: addBaseline,
          edits: [
            {
              type: 'add',
              clientWorkoutKey: 'ai-easy-1',
              toDate: futureAddWorkoutDate.iso,
              workout: {
                name: 'AI Easy Aerobic Run',
                sportType: 'RUN',
                workoutText: 'work 30m hr z2',
              },
            },
          ],
          delivery: { mode: 'local' },
        },
      },
    });
    expect(addApply.status).toBe(200);
    expect(addApply.json.result.isError).not.toBe(true);
    expect(addApply.json.result.structuredContent.status).toBe('applied');

    const createdWorkout = await prisma.planWorkout.findFirst({
      where: { userId, name: 'AI Easy Aerobic Run' },
    });
    expect(createdWorkout?.origin).toBe('EXTERNAL_AI');
    const createdPolicy = await prisma.workoutDeliveryPolicy.findUnique({
      where: {
        userId_workoutId: { userId, workoutId: createdWorkout!.id },
      },
    });
    expect(createdPolicy?.mode).toBe('LOCAL');

    // Ownership guard: must refuse mutating TRAININGLOADAI and THIRD_PARTY workouts
    for (const [idx, readonlyWorkout] of [
      ownWorkout,
      thirdPartyWorkout,
    ].entries()) {
      const blockedPreview = await callMcp(fullNeverExpirePat.token, {
        jsonrpc: '2.0',
        id: 20 + idx,
        method: 'tools/call',
        params: {
          name: 'preview_workouts',
          arguments: {
            edits: [
              {
                type: 'delete',
                workoutId: `workout:${readonlyWorkout.id}`,
                expectedRevision: readonlyWorkout.revision,
              },
            ],
            delivery: { mode: 'local' },
          },
        },
      });
      expect(blockedPreview.status).toBe(200);
      expect(blockedPreview.json.result.structuredContent.canSubmit).toBe(
        false,
      );
      expect(blockedPreview.json.result.structuredContent.blockers).toContain(
        'WORKOUT_READ_ONLY_ORIGIN',
      );

      const blockedApply = await callMcp(fullNeverExpirePat.token, {
        jsonrpc: '2.0',
        id: 30 + idx,
        method: 'tools/call',
        params: {
          name: 'apply_calendar_change',
          arguments: {
            requestKey: `cal-blocked-${idx}-${randomUUID()}`,
            previewDigest:
              blockedPreview.json.result.structuredContent.baseline,
            edits: [
              {
                type: 'delete',
                workoutId: `workout:${readonlyWorkout.id}`,
                expectedRevision: readonlyWorkout.revision,
              },
            ],
            delivery: { mode: 'local' },
          },
        },
      });
      expect(blockedApply.status).toBe(200);
      expect(blockedApply.json.result.isError).toBe(true);
    }

    // 7. Revoking a PAT immediately rejects subsequent MCP calls with 401
    await tokens.revokeToken(userId, readOnlyPat.accessToken.id);
    const revokedRes = await callMcp(readOnlyPat.token, {
      jsonrpc: '2.0',
      id: 40,
      method: 'tools/list',
      params: {},
    });
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.json.error).toBe('invalid_token');
  } finally {
    await app?.close().catch(() => undefined);
    await prisma.$disconnect().catch(() => undefined);
    for (const [key, val] of Object.entries(prevEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
}

describe('Local MCP Dual-DB Integration (PGlite + PostgreSQL)', () => {
  // Public Core migrations create neutral `t_mcp_*` tables, whereas Managed
  // staging compiles `@prisma/client` against `t_managed_mcp_*` tables and
  // never runs PGlite or the Public core migration runner.
  const usesPublicCoreTables =
    resolvePrismaPhysicalTableName('McpAccessToken', 't_mcp_access_token') ===
    't_mcp_access_token';
  const pgliteIt = usesPublicCoreTables ? it : it.skip;

  pgliteIt(
    'runs complete local MCP flow end-to-end on real PGlite (CORE_MIGRATION_DIALECT=pglite)',
    async () => {
      const pglite = await startPGliteChildServer();
      try {
        const databaseUrl = pglite.databaseUrl;
        execFileSync(
          'pnpm',
          [
            '--dir',
            'packages/prisma',
            'exec',
            'node',
            'core/runner/core-migration-runner.mjs',
          ],
          {
            cwd: repoRoot,
            env: {
              ...process.env,
              DATABASE_URL: databaseUrl,
              CORE_MIGRATION_DIALECT: 'pglite',
            },
            stdio: 'pipe',
          },
        );
        await runLocalMcpEndToEndSuite({ dialect: 'pglite', databaseUrl });
      } finally {
        await pglite.stop();
      }
    },
    60_000,
  );

  const pgUrl = process.env.LOCAL_MCP_TEST_DATABASE_URL?.trim();
  const pgIt = pgUrl ? it : it.skip;
  pgIt(
    'runs complete local MCP flow end-to-end on real PostgreSQL (PostgresCapabilityAdmissionStore)',
    async () => {
      execFileSync(
        'pnpm',
        [
          '--dir',
          'packages/prisma',
          'exec',
          'node',
          'core/runner/core-migration-runner.mjs',
        ],
        {
          cwd: repoRoot,
          env: {
            ...process.env,
            DATABASE_URL: pgUrl!,
            CORE_MIGRATION_DIALECT: 'postgresql',
          },
          stdio: 'pipe',
        },
      );
      await runLocalMcpEndToEndSuite({
        dialect: 'postgresql',
        databaseUrl: pgUrl!,
      });
    },
    60_000,
  );
});
