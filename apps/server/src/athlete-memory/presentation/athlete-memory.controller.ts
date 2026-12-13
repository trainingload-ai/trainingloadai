import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { AthleteMemoryDocumentService } from '../application/athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from '../application/athlete-memory-preference.service';
import { MemoryValidationError } from '../domain/memory-time';
import { MEMORY_DOCUMENT_MAX_LENGTH } from '../domain/memory-document';
import {
  SaveAthleteMemoryDocumentDto,
  UpdateAthleteMemoryPreferenceDto,
} from './dto/athlete-memory.dto';

@Controller('athlete-memory')
export class AthleteMemoryController {
  constructor(
    private readonly documents: AthleteMemoryDocumentService,
    private readonly preferences: AthleteMemoryPreferenceService,
  ) {}

  @Get('document')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ)
  async document(@CurrentUserId() userId: string) {
    return this.visible(await this.documents.read(userId));
  }

  @Put('document')
  async save(
    @CurrentUserId() userId: string,
    @Body() body: SaveAthleteMemoryDocumentDto,
  ) {
    try {
      return this.visible(
        await this.documents.save({
          userId,
          markdown: body.markdown,
          expectedVersion: body.expectedVersion,
        }),
      );
    } catch (error) {
      if (error instanceof MemoryValidationError) {
        if (error.message.includes('version conflict'))
          throw new ConflictException(
            'Memory document changed; reload before saving',
          );
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  @Get('preference')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ)
  preference(@CurrentUserId() userId: string) {
    return this.preferences.get(userId);
  }

  @Put('preference')
  async setPreference(
    @CurrentUserId() userId: string,
    @Body() body: UpdateAthleteMemoryPreferenceDto,
  ) {
    if (
      body.clear !== undefined &&
      body.clearHistory !== undefined &&
      body.clear !== body.clearHistory
    ) {
      throw new BadRequestException(
        'Conflicting clear and clearHistory values',
      );
    }
    const shouldClear = body.clear === true || body.clearHistory === true;
    if (shouldClear) {
      const clearResult = await this.documents.clear(userId, {
        enabled: body.enabled,
      });
      const preference =
        clearResult?.preference ?? (await this.preferences.get(userId));
      return {
        ...preference,
        cleared: true,
        ...(typeof clearResult?.version === 'number'
          ? { documentVersion: clearResult.version }
          : {}),
      };
    }
    const preference = await this.preferences.set(userId, body.enabled);
    return {
      ...preference,
      cleared: false,
    };
  }

  @Post('background-updates/:jobId/undo')
  async undoBackgroundUpdate(
    @CurrentUserId() userId: string,
    @Param('jobId') jobId: string,
  ) {
    try {
      return this.visible(
        await this.documents.undoBackgroundUpdate({ userId, jobId }),
      );
    } catch (error) {
      if (error instanceof MemoryValidationError) {
        if (error.message.includes('version conflict')) {
          throw new ConflictException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  private visible(
    document: Awaited<ReturnType<AthleteMemoryDocumentService['read']>>,
  ) {
    return {
      name: 'athlete.md' as const,
      markdown: document.markdown,
      version: document.version,
      updatedAt: document.updatedAt.toISOString(),
      maxLength: Math.max(MEMORY_DOCUMENT_MAX_LENGTH, document.markdown.length),
    };
  }
}
