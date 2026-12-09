import {
  BadRequestException,
  Body,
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

const VALID_MARKER_TYPES = new Set<string>(Object.values(CalendarDayMarkerType));
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateOnly(raw: string): Date {
  if (!ISO_DATE_RE.test(raw)) {
    throw new BadRequestException(`Invalid date format: ${raw}`);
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

    if (start || end) {
      where.date = {};
      if (start) where.date.gte = parseDateOnly(start);
      if (end) where.date.lte = parseDateOnly(end);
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
    const uniqueDates = Array.from(
      new Set(rawDates.filter((d) => typeof d === 'string' && ISO_DATE_RE.test(d))),
    );
    if (uniqueDates.length === 0) {
      return { markers: [], cleared: 0 };
    }
    if (uniqueDates.length > 62) {
      throw new BadRequestException('Too many dates in one batch (max 62)');
    }

    const parsedDates = [...uniqueDates].sort().map(parseDateOnly);

    if (body.type === null || body.type === undefined) {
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

    if (!VALID_MARKER_TYPES.has(body.type)) {
      throw new BadRequestException(`Invalid marker type: ${String(body.type)}`);
    }

    const markerType = body.type as CalendarDayMarkerType;
    const note =
      typeof body.note === 'string' && body.note.trim().length > 0
        ? body.note.trim()
        : null;
    const source = body.source === 'AI_COACH' ? 'AI_COACH' : 'MANUAL';

    const saved = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const rows = [];
      for (const date of parsedDates) {
        const row = await tx.calendarDayMarker.upsert({
          where: { userId_date: { userId, date } },
          create: {
            userId,
            date,
            type: markerType,
            note,
            source,
          },
          update: {
            type: markerType,
            note,
            source,
          },
        });
        rows.push(row);
      }
      return rows;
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
