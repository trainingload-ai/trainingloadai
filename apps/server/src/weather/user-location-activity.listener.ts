import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  AI_DATA_CONSENT_CHANGED_EVENT,
  type AiDataConsentChangedEvent,
} from '@/ai-data-consent/ai-data-consent.events';
import {
  ACTIVITY_READY_EVENT,
  type ActivityReadyEvent,
} from '@/analyze/activity-ready.events';
import { PrismaService } from '@/prisma/prisma.service';
import {
  evaluateOutdoorActivityLocation,
  USER_LOCATION_TTL_MS,
} from './outdoor-activity-location.policy';
import { UserLocationContextService } from './user-location-context.service';

@Injectable()
export class UserLocationActivityListener {
  private readonly logger = new Logger(UserLocationActivityListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly userLocationContext: UserLocationContextService,
  ) {}

  /**
   * Batch-inspect newly READY activities for a trusted outdoor GPS coordinate
   * and persist the newest eligible one before T2's 75s debounced Today
   * Suggestion refresh fires.
   */
  @OnEvent(ACTIVITY_READY_EVENT, { suppressErrors: true })
  async handleActivityReady(event: ActivityReadyEvent): Promise<void> {
    if (!event?.userId || !event.activityIds?.length) return;
    const now = new Date();
    if (
      event.latestActivityStartTime instanceof Date &&
      Number.isFinite(event.latestActivityStartTime.getTime()) &&
      now.getTime() - event.latestActivityStartTime.getTime() >
        USER_LOCATION_TTL_MS
    ) {
      return;
    }

    const uniqueIds = Array.from(
      new Set(
        event.activityIds.filter(
          (id): id is number => typeof id === 'number' && Number.isInteger(id),
        ),
      ),
    );
    if (uniqueIds.length === 0) return;

    try {
      const activities = await this.prisma.activity.findMany({
        where: {
          id: { in: uniqueIds },
          userId: event.userId,
          state: 1,
          mergedIntoActivityId: null,
          processingStatus: 'READY',
        },
        select: {
          id: true,
          state: true,
          mergedIntoActivityId: true,
          processingStatus: true,
          sportDefinitionCode: true,
          subSport: true,
          startLat: true,
          startLng: true,
          distance: true,
          startTime: true,
          activitySources: {
            select: {
              metadata: true,
              fileName: true,
            },
          },
        },
        orderBy: [{ startTime: 'desc' }, { id: 'desc' }],
      });

      for (const activity of activities) {
        const decision = evaluateOutdoorActivityLocation(activity, now);
        if (!decision.eligible) continue;
        await this.userLocationContext.upsertFromActivity({
          userId: event.userId,
          activityId: decision.activityId,
          latitude: decision.latitude,
          longitude: decision.longitude,
          observedAt: decision.observedAt,
          now,
        });
        return;
      }
    } catch (error) {
      this.logger.warn(
        `Failed to update user location context from READY activities userId=${event.userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Immediately erase stored user location when AI data consent is revoked.
   */
  @OnEvent(AI_DATA_CONSENT_CHANGED_EVENT, { suppressErrors: true })
  async handleAiDataConsentChanged(
    event: AiDataConsentChangedEvent,
  ): Promise<void> {
    if (!event?.userId || event.granted !== false) return;
    try {
      await this.userLocationContext.deleteForUser(event.userId);
    } catch (error) {
      this.logger.warn(
        `Failed to delete user location context on consent revocation userId=${event.userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
