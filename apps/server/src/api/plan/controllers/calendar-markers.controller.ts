import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CalendarDayMarkerType,
  PlanWorkoutCommentAuthorRole,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { OAuthHybridAuthGuard } from '@/oauth/oauth-hybrid-auth.guard';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { isCalendarDate } from '@shared/plan-calendar';

const VALID_MARKER_TYPES = new Set<string>(
  Object.values(CalendarDayMarkerType),
);
export const MAX_CALENDAR_MARKER_BATCH_DAYS = 60;

function parseDateOnly(raw: string): Date {
  if (!isCalendarDate(raw)) {
    throw new BadRequestException('Invalid calendar date');
  }
  return new Date(`${raw}T00:00:00.000Z`);
}

function formatDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

@Controller('plans')
@UseGuards(OAuthHybridAuthGuard)
export class CalendarMarkersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planWorkouts: PlanWorkoutRepository,
  ) {}

  @Get('calendar/day-markers')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.TRAINING_READ)
  async listDayMarkers(
    @CurrentUserId() userId: string,
    @Query('start') start?: string,
    @Query('end') end?: string,
  ) {
    const where: {
      userId: string;
      date?: { gte?: Date; lte?: Date };
    } = { userId };

    if (start !== undefined || end !== undefined) {
      where.date = {};
      if (start !== undefined) where.date.gte = parseDateOnly(start);
      if (end !== undefined) where.date.lte = parseDateOnly(end);
      if (start && end && start > end) {
        throw new BadRequestException('Invalid calendar date range');
      }
    }

    const rows = await this.prisma.calendarDayMarker.findMany({
      where,
      orderBy: { date: 'asc' },
    });

    return {
      markers: rows.map((row) => ({
        id: row.id,
        date: formatDateOnly(row.date),
        type: row.type,
        note: row.note,
        source: row.source,
      })),
    };
  }

  @Put('calendar/day-markers/batch')
  async upsertDayMarkersBatch(
    @CurrentUserId() userId: string,
    @Body()
    body: {
      dates?: string[];
      type?: CalendarDayMarkerType | null;
      note?: string | null;
      source?: string;
    },
  ) {
    const rawDates = Array.isArray(body?.dates) ? body.dates : [];
    const uniqueDates = Array.from(new Set(rawDates));
    if (uniqueDates.length === 0) {
      return { markers: [], cleared: 0 };
    }
    if (uniqueDates.length > MAX_CALENDAR_MARKER_BATCH_DAYS) {
      throw new BadRequestException(
        `Too many dates in one batch (max ${MAX_CALENDAR_MARKER_BATCH_DAYS})`,
      );
    }

    const parsedDates = uniqueDates
      .map(parseDateOnly)
      .sort((left, right) => left.getTime() - right.getTime());

    if (body.type === null) {
      const result = await this.prisma.$transaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        return tx.calendarDayMarker.deleteMany({
          where: {
            userId,
            date: { in: parsedDates },
          },
        });
      });
      return { markers: [], cleared: result.count };
    }

    if (!body.type || !VALID_MARKER_TYPES.has(body.type)) {
      throw new BadRequestException(
        `Invalid marker type: ${String(body.type)}`,
      );
    }

    const note =
      typeof body.note === 'string' && body.note.trim().length > 0
        ? body.note.trim()
        : null;
    const values = {
      type: body.type,
      note,
      source: body.source === 'AI_COACH' ? 'AI_COACH' : 'MANUAL',
      externalProvider: null,
      externalEventId: null,
    };

    const saved = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      if (parsedDates.length === 1) {
        const [date] = parsedDates;
        return [
          await tx.calendarDayMarker.upsert({
            where: { userId_date: { userId, date } },
            create: { userId, date, ...values },
            update: values,
          }),
        ];
      }

      // Preserve existing IDs and avoid one round trip per day under the lock.
      const created = await tx.calendarDayMarker.createManyAndReturn({
        data: parsedDates.map((date) => ({ userId, date, ...values })),
        skipDuplicates: true,
      });
      const inserted = new Set(created.map((row) => row.date.getTime()));
      const existing = parsedDates.filter(
        (date) => !inserted.has(date.getTime()),
      );
      const updated = existing.length
        ? await tx.calendarDayMarker.updateManyAndReturn({
            where: { userId, date: { in: existing } },
            data: values,
          })
        : [];
      return [...created, ...updated].sort(
        (left, right) => left.date.getTime() - right.date.getTime(),
      );
    });

    return {
      markers: saved.map((row) => ({
        id: row.id,
        date: formatDateOnly(row.date),
        type: row.type,
        note: row.note,
        source: row.source,
      })),
      cleared: 0,
    };
  }

  /**
   * Atomically replaces a day-marker range in a single transaction (C02):
   * verifies optional old-range precondition, deletes vacated dates, and upserts
   * new dates together so a failure never leaves the athlete with lost markers.
   */
  @Put('calendar/day-markers/replace')
  async replaceDayMarkersRange(
    @CurrentUserId() userId: string,
    @Body()
    body: {
      previousDates?: string[];
      previousType?: CalendarDayMarkerType;
      previousNote?: string | null;
      dates?: string[];
      type?: CalendarDayMarkerType | null;
      note?: string | null;
      source?: string;
    },
  ) {
    const previousUnique = Array.from(
      new Set(Array.isArray(body?.previousDates) ? body.previousDates : []),
    );
    const nextUnique = Array.from(
      new Set(Array.isArray(body?.dates) ? body.dates : []),
    );
    if (previousUnique.length > MAX_CALENDAR_MARKER_BATCH_DAYS) {
      throw new BadRequestException(
        `Too many previous dates in one replace (max ${MAX_CALENDAR_MARKER_BATCH_DAYS})`,
      );
    }
    if (nextUnique.length > MAX_CALENDAR_MARKER_BATCH_DAYS) {
      throw new BadRequestException(
        `Too many dates in one replace (max ${MAX_CALENDAR_MARKER_BATCH_DAYS})`,
      );
    }
    if (nextUnique.length > 0 && body.type !== null) {
      if (!body.type || !VALID_MARKER_TYPES.has(body.type)) {
        throw new BadRequestException(
          `Invalid marker type: ${String(body.type)}`,
        );
      }
    }

    const parsedPrevious = previousUnique
      .map(parseDateOnly)
      .sort((a, b) => a.getTime() - b.getTime());
    const parsedNext = nextUnique
      .map(parseDateOnly)
      .sort((a, b) => a.getTime() - b.getTime());
    const nextSet = new Set(parsedNext.map((d) => d.getTime()));
    const toClear =
      body.type === null
        ? Array.from(
            new Map(
              [...parsedPrevious, ...parsedNext].map((d) => [d.getTime(), d]),
            ).values(),
          )
        : parsedPrevious.filter((d) => !nextSet.has(d.getTime()));

    const normalizedNote =
      typeof body.note === 'string' && body.note.trim().length > 0
        ? body.note.trim()
        : null;
    const normalizedPreviousNote =
      body.previousNote === undefined
        ? undefined
        : typeof body.previousNote === 'string' &&
            body.previousNote.trim().length > 0
          ? body.previousNote.trim()
          : null;

    const result = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);

      if (parsedPrevious.length > 0 && body.previousType) {
        const existingPrev = await tx.calendarDayMarker.findMany({
          where: { userId, date: { in: parsedPrevious } },
        });
        const byTime = new Map(
          existingPrev.map((row) => [row.date.getTime(), row]),
        );
        for (const prevDate of parsedPrevious) {
          const row = byTime.get(prevDate.getTime());
          if (
            !row ||
            row.type !== body.previousType ||
            (normalizedPreviousNote !== undefined &&
              (row.note ?? null) !== normalizedPreviousNote)
          ) {
            throw new ConflictException({
              code: 'CALENDAR_MARKER_CHANGED',
              message: 'Calendar day marker changed; refresh and retry',
            });
          }
        }
      }

      const deleted = toClear.length
        ? await tx.calendarDayMarker.deleteMany({
            where: { userId, date: { in: toClear } },
          })
        : { count: 0 };

      if (body.type === null || parsedNext.length === 0) {
        return { markers: [], cleared: deleted.count };
      }

      const values = {
        type: body.type!,
        note: normalizedNote,
        source: body.source === 'AI_COACH' ? 'AI_COACH' : 'MANUAL',
        externalProvider: null,
        externalEventId: null,
      };
      const created = await tx.calendarDayMarker.createManyAndReturn({
        data: parsedNext.map((date) => ({ userId, date, ...values })),
        skipDuplicates: true,
      });
      const inserted = new Set(created.map((row) => row.date.getTime()));
      const existing = parsedNext.filter((date) => !inserted.has(date.getTime()));
      const updated = existing.length
        ? await tx.calendarDayMarker.updateManyAndReturn({
            where: { userId, date: { in: existing } },
            data: values,
          })
        : [];
      const saved = [...created, ...updated].sort(
        (left, right) => left.date.getTime() - right.date.getTime(),
      );
      return { markers: saved, cleared: deleted.count };
    });

    return {
      markers: result.markers.map((row) => ({
        id: row.id,
        date: formatDateOnly(row.date),
        type: row.type,
        note: row.note,
        source: row.source,
      })),
      cleared: result.cleared,
    };
  }

  @Get('workouts/:workoutId/comments')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.TRAINING_READ)
  async listWorkoutComments(
    @CurrentUserId() userId: string,
    @Param('workoutId') workoutId: string,
  ) {
    const workout = await this.planWorkouts.findFirst({
      where: { id: workoutId, userId },
      select: { id: true },
    });
    if (!workout) {
      throw new NotFoundException('Workout not found');
    }

    const comments = await this.prisma.planWorkoutComment.findMany({
      where: { workoutId, userId },
      orderBy: { createdAt: 'asc' },
    });

    return {
      comments: comments.map((c) => ({
        id: c.id,
        workoutId: c.workoutId,
        authorRole: c.authorRole,
        content: c.content,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  }

  @Post('workouts/:workoutId/comments')
  async createWorkoutComment(
    @CurrentUserId() userId: string,
    @Param('workoutId') workoutId: string,
    @Body()
    body: {
      content?: string;
      authorRole?: PlanWorkoutCommentAuthorRole;
    },
  ) {
    const content = typeof body?.content === 'string' ? body.content.trim() : '';
    if (!content) {
      throw new BadRequestException('Comment content is required');
    }
    if (content.length > 4000) {
      throw new BadRequestException('Comment content too long');
    }

    const workout = await this.planWorkouts.findFirst({
      where: { id: workoutId, userId },
      select: { id: true },
    });
    if (!workout) {
      throw new NotFoundException('Workout not found');
    }

    const authorRole =
      body.authorRole === PlanWorkoutCommentAuthorRole.COACH
        ? PlanWorkoutCommentAuthorRole.COACH
        : PlanWorkoutCommentAuthorRole.USER;

    const created = await this.prisma.planWorkoutComment.create({
      data: {
        workoutId,
        userId,
        authorRole,
        content,
      },
    });

    return {
      comment: {
        id: created.id,
        workoutId: created.workoutId,
        authorRole: created.authorRole,
        content: created.content,
        createdAt: created.createdAt.toISOString(),
      },
    };
  }

  @Delete('workouts/:workoutId/comments/:commentId')
  async deleteWorkoutComment(
    @CurrentUserId() userId: string,
    @Param('workoutId') workoutId: string,
    @Param('commentId') commentId: string,
  ) {
    const deleted = await this.prisma.planWorkoutComment.deleteMany({
      where: { id: commentId, workoutId, userId },
    });
    return { deleted: deleted.count > 0 };
  }
}
