import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request = require('supertest');
import { ApiThrottlerGuard } from '@/guard/api-throttler.guard';
import { CoachBranchingController } from '../coach-branching.controller';
import { CoachBranchingService } from '../coach-branching.service';
import { CoachAssessmentCaseService } from '../athlete-state/coach-assessment-case.service';
import { TodaySuggestionGuidanceService } from '../today-suggestion/today-suggestion-guidance.service';

jest.mock('@thallesp/nestjs-better-auth', () => ({ AuthService: class {} }));
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

describe('pending course reads through the global throttle guard', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 10 },
          { name: 'ai', ttl: 60_000, limit: 20 },
          { name: 'aiCoachRead', ttl: 60_000, limit: 120 },
        ]),
      ],
      controllers: [CoachBranchingController],
      providers: [
        { provide: APP_GUARD, useClass: ApiThrottlerGuard },
        {
          provide: CoachBranchingService,
          useValue: {
            listPendingDecisions: async () => ({ decisions: [] }),
            openBranch: async () => ({ id: 'branch' }),
          },
        },
        { provide: CoachAssessmentCaseService, useValue: {} },
        { provide: TodaySuggestionGuidanceService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.use((req, _res, next) => {
      req.user = { id: 'test-reader' };
      next();
    });
    // Keep one loopback listener for the entire polling burst. Otherwise
    // Supertest starts and closes a new ephemeral listener on every request.
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each(['pending-course-changes', 'pending-decisions'])(
    'allows normal polling of %s while retaining the read limit',
    async (path) => {
      for (let i = 0; i < 120; i++)
        await request(app.getHttpServer()).get(`/ai/coach/${path}`).expect(200);
      await request(app.getHttpServer()).get(`/ai/coach/${path}`).expect(429);
    },
  );

  it('keeps the stricter limit for branch writes', async () => {
    for (let i = 0; i < 10; i++)
      await request(app.getHttpServer())
        .post('/ai/coach/contexts/context/branches')
        .send({})
        .expect(201);
    await request(app.getHttpServer())
      .post('/ai/coach/contexts/context/branches')
      .send({})
      .expect(429);
  });
});
