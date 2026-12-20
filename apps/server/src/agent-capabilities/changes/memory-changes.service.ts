import { hasEditableSection, missingSection } from '../memory-recovery';
import { CapabilityPolicyService } from '../capability-policy.service';
import { Interval } from '@nestjs/schedule';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type McpMemoryChange as Change } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { MemoryDocumentConflictError } from '@/athlete-memory/domain/memory-document';
import { editMemorySection } from '@/athlete-memory/domain/memory-section';
import {
  AGENT_OAUTH_ACCESS_LOCK,
  type AgentOAuthAccessLockPort,
} from '../ports/agent-capabilities-extensions.port';
import { prismaPhysicalTable } from '../prisma-physical-table';
import { settingsMcpTokensUrl } from '../auth/mcp-access-token.constants';
import {
  CapabilityError,
  CapabilityInputError,
  CapabilityNotFoundError,
  type AgentCapabilityExecutionContext as Context,
} from '../capability.types';
import { editInput, type MemoryRequest } from './memory-change.contract';
import { lockMemoryAccess } from './memory-change-access';

const hash = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('base64url');
const stale = () =>
  new CapabilityError(
    'STALE_PREVIEW',
    'Read the updated memory and retry the edit.',
  );
function subject(context: Context) {
  const { userId, clientId, authMethod, credentialVersion } = context;
  if (!clientId || !authMethod || !credentialVersion)
    throw new CapabilityNotFoundError('Request unavailable.');
  return { userId, clientId, authMethod, credentialVersion };
}

function summary(row: Omit<Change, 'edit'>) {
  if (row.status === 'pending' && row.expiresAt <= new Date())
    row = { ...row, status: 'expired' };
  return {
    changeId: row.id,
    status: row.status,
    operation: row.operation,
    baseVersion: row.baseVersion,
    ...(row.status === 'pending'
      ? {
          reviewUrl: settingsMcpTokensUrl() + '?changeId=' + row.id,
          expiresAt: row.expiresAt.toISOString(),
        }
      : {}),
    ...(row.receiptId
      ? {
          receipt: {
            id: row.receiptId,
            version: row.savedVersion!,
            appliedAt: row.decidedAt!.toISOString(),
          },
        }
      : {}),
  };
}

function siteSummary(row: Omit<Change, 'edit'>) {
  return {
    ...summary(row),
    source: row.source,
    sourceName: row.sourceName,
    authMethod: row.authMethod,
    connection: row.clientId.slice(-6),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class MemoryChangesService {
  constructor(
    private readonly policy: CapabilityPolicyService,
    private readonly db: PrismaService,
    private readonly documents: AthleteMemoryDocumentService,
    @Optional()
    @Inject(AGENT_OAUTH_ACCESS_LOCK)
    private readonly oauthAccessLock?: AgentOAuthAccessLockPort,
  ) {}

  async apply(context: Context, input: MemoryRequest) {
    const { requestKey, ...edit } = input;
    const owner = subject(context);
    const keyHash = hash('apply_memory_change', owner.authMethod, requestKey);
    const payloadHash = hash(edit);
    if (!context.tokenId) throw stale();
    const identity = { ...owner, tokenId: context.tokenId };
    let applied = false;
    const result = await this.db.$transaction(async (tx) => {
      const access = await lockMemoryAccess(tx, identity, this.oauthAccessLock);
      if (!access) throw stale();
      const existing = await tx.mcpMemoryChange.findFirst({
        where: { ...owner, keyHash },
      });
      if (existing) {
        if (existing.payloadHash !== payloadHash)
          throw new CapabilityError(
            'KEY_CONFLICT',
            'This request key was already used for a different edit.',
          );
        return this.liveSummary(tx, existing);
      }
      if (!(await this.documents.isEnabled(owner.userId, tx)))
        throw new CapabilityError('MEMORY_DISABLED', 'Memory is disabled.');
      const doc = await this.documents.read(owner.userId, tx);
      if (!hasEditableSection(doc.markdown)) throw missingSection();
      if (doc.version !== edit.baseVersion) throw stale();
      const deadlines =
        'timing' in edit.patch && edit.patch.timing
          ? Object.values(edit.patch.timing).map((date) => Date.parse(date))
          : [];
      if (
        deadlines.some((date) => !Number.isFinite(date) || date <= Date.now())
      )
        throw new CapabilityInputError(
          'Review and expiry times must be in the future.',
        );
      let next;
      try {
        next = editMemorySection(doc, edit.sectionId, edit.patch);
      } catch {
        throw new CapabilityInputError(
          'Choose a unique heading and an exact, unambiguous line within the document limit.',
        );
      }
      const saved = await this.documents
        .saveSection(doc, edit.sectionId, edit.patch, tx)
        .catch((error: unknown) => {
          if (error instanceof MemoryDocumentConflictError) throw stale();
          throw error;
        });
      const id = randomUUID();
      const source = context.source ?? 'mcp';
      const decidedAt = new Date();
      const receiptId = randomUUID();
      const reviewHash = hash(
        id,
        identity,
        source,
        access,
        decidedAt,
        payloadHash,
        doc.markdown,
        doc.timing,
        next,
      );
      const row = await tx.mcpMemoryChange.create({
        data: {
          ...identity,
          id,
          source,
          sourceName: access.label,
          status: 'applied',
          decidedAt,
          expiresAt: decidedAt,
          baseVersion: doc.version,
          operation: edit.patch.op,
          keyHash,
          payloadHash,
          reviewHash,
          edit: Prisma.DbNull,
          receiptId,
          savedVersion: saved.version,
        },
      });
      applied = true;
      return summary(row);
    });
    if (applied)
      await this.documents.notifyChanged(owner.userId).catch(() => undefined);
    return result;
  }

  async propose(context: Context, input: MemoryRequest) {
    const { requestKey, ...edit } = input;
    const owner = subject(context);
    const keyHash = hash('propose_memory_change', owner.authMethod, requestKey);
    const payloadHash = hash(edit);
    if (!context.tokenId) throw stale();
    const identity = { ...owner, tokenId: context.tokenId };
    return this.db.$transaction(async (tx) => {
      const access = await lockMemoryAccess(tx, identity, this.oauthAccessLock);
      if (!access) throw stale();
      const existing = await tx.mcpMemoryChange.findFirst({
        where: { ...owner, keyHash },
      });
      if (existing) {
        if (existing.payloadHash !== payloadHash)
          throw new CapabilityError(
            'KEY_CONFLICT',
            'This request key was already used for a different edit.',
          );
        return this.liveSummary(tx, existing);
      }
      if (!(await this.documents.isEnabled(owner.userId, tx)))
        throw new CapabilityError('MEMORY_DISABLED', 'Memory is disabled.');
      const doc = await this.documents.read(owner.userId, tx);
      if (!hasEditableSection(doc.markdown)) throw missingSection();
      if (doc.version !== edit.baseVersion) throw stale();
      let next;
      try {
        next = editMemorySection(doc, edit.sectionId, edit.patch);
      } catch {
        throw new CapabilityInputError(
          'Choose a unique heading and an exact, unambiguous line within the document limit.',
        );
      }
      const id = randomUUID();
      const source = context.source ?? 'mcp';
      const deadlines =
        'timing' in edit.patch && edit.patch.timing
          ? Object.values(edit.patch.timing).map((date) => Date.parse(date))
          : [];
      if (
        deadlines.some((date) => !Number.isFinite(date) || date <= Date.now())
      )
        throw new CapabilityInputError(
          'Review and expiry times must be in the future.',
        );
      const expiresAt = new Date(
        Math.min(
          Date.now() + 15 * 60_000,
          access.expiresAt?.getTime() ?? Infinity,
          ...deadlines,
        ),
      );
      const reviewHash = hash(
        id,
        identity,
        source,
        access,
        expiresAt,
        payloadHash,
        doc.markdown,
        doc.timing,
        next,
      );
      const row = await tx.mcpMemoryChange.create({
        data: {
          ...identity,
          id,
          source,
          sourceName: access.label,
          expiresAt,
          baseVersion: doc.version,
          operation: edit.patch.op,
          keyHash,
          payloadHash,
          reviewHash,
          edit,
        },
      });
      return summary(row);
    });
  }

  async status(context: Context, id: string) {
    if (!context.scopes.includes('memory:read')) {
      throw new CapabilityNotFoundError('Request unavailable.');
    }
    return this.db.$transaction(async (tx) => {
      const row = await tx.mcpMemoryChange.findUnique({
        where: { id, ...subject(context) },
      });
      if (!row) throw new CapabilityNotFoundError('Request unavailable.');
      return this.liveSummary(tx, row);
    });
  }

  private async liveSummary(tx: Prisma.TransactionClient, row: Change) {
    const result = summary(row);
    if (result.status !== 'pending') return result;
    const preview = await this.preview(tx, row);
    return {
      ...result,
      status:
        row.expiresAt <= new Date() ? 'expired' : preview ? 'pending' : 'stale',
    };
  }
  @Interval(60_000)
  async expire() {
    await this.db.mcpMemoryChange.updateMany({
      where: { status: 'pending', expiresAt: { lte: new Date() } },
      data: { status: 'expired', edit: Prisma.DbNull, decidedAt: new Date() },
    });
  }

  async list(userId: string) {
    const changes = this.db.mcpMemoryChange;
    const recent = {
      orderBy: { createdAt: 'desc' },
      omit: { edit: true },
    } as const;
    const [pending, history] = await this.db.$transaction(
      [
        changes.findMany({ ...recent, where: { userId, status: 'pending' } }),
        changes.findMany({
          ...recent,
          where: { userId, status: { not: 'pending' } },
          take: 50,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    // Keep this polling endpoint independent of the number of access grants.
    // Full authorization and content checks run on detail and again on POST.
    const version =
      pending.length && (await this.documents.isEnabled(userId))
        ? (await this.documents.read(userId)).version
        : null;
    const items = pending.map((row) => {
      const item = siteSummary(row);
      if (
        item.status === 'pending' &&
        (version !== row.baseVersion ||
          !this.policy.featureEnabled({ name: 'apply_memory_change' }, row))
      )
        item.status = 'stale';
      return item;
    });
    return { items: [...items, ...history.map(siteSummary)] };
  }

  private async preview(tx: Prisma.TransactionClient, row: Change) {
    if (!this.policy.featureEnabled({ name: 'apply_memory_change' }, row))
      return;
    const {
      id,
      userId,
      clientId,
      authMethod,
      credentialVersion,
      tokenId,
      source,
      expiresAt,
      payloadHash,
    } = row;
    const identity = {
      userId,
      clientId,
      authMethod,
      credentialVersion,
      tokenId,
    };
    const access = await lockMemoryAccess(tx, identity, this.oauthAccessLock);
    if (
      !access ||
      access.label !== row.sourceName ||
      !(await this.documents.isEnabled(userId, tx))
    )
      return;
    const input = editInput.safeParse(row.edit);
    if (!input.success || hash(input.data) !== payloadHash) return;
    const { baseVersion, sectionId, patch } = input.data;
    const doc = await this.documents.read(userId, tx);
    if (
      doc.version !== baseVersion ||
      baseVersion !== row.baseVersion ||
      row.operation !== patch.op
    )
      return;
    try {
      const next = editMemorySection(doc, sectionId, patch);
      if (
        hash(
          id,
          identity,
          source,
          access,
          expiresAt,
          payloadHash,
          doc.markdown,
          doc.timing,
          next,
        ) !== row.reviewHash
      )
        return;
      const note = (text: string, timing: typeof doc.timing) => ({
        ...timing.find((rule) => rule.text.trim() === text.trim()),
        text,
      });
      return {
        doc,
        sectionId,
        patch,
        before: 'before' in patch ? note(patch.before, doc.timing) : null,
        after:
          patch.op === 'delete'
            ? null
            : note(
                patch.op === 'timing' ? patch.before : patch.after,
                next.timing,
              ),
      };
    } catch {
      return;
    }
  }

  async review(
    userId: string,
    id: string,
    submission?: { decision: 'approve' | 'reject'; reviewHash: string },
  ) {
    let applied = false;
    const result = await this.db.$transaction(async (tx) => {
      if (submission) {
        const memoryChangeTable = prismaPhysicalTable(
          'McpMemoryChange',
          't_mcp_memory_change',
        );
        await tx.$queryRaw`SELECT id FROM ${memoryChangeTable} WHERE id=${id} AND user_id=${userId} FOR UPDATE`;
      }
      const row = await tx.mcpMemoryChange.findUnique({
        where: { id, userId },
      });
      if (!row) throw new NotFoundException();
      if (row.status !== 'pending') return siteSummary(row);
      if (submission && row.reviewHash !== submission.reviewHash)
        throw new ConflictException();
      const preview =
        row.expiresAt > new Date() ? await this.preview(tx, row) : undefined;
      const state =
        row.expiresAt <= new Date()
          ? 'expired'
          : !preview
            ? 'stale'
            : 'pending';
      if (!submission) {
        if (!preview || state !== 'pending')
          return { ...siteSummary(row), status: state };
        const { sectionId, before, after } = preview;
        return {
          ...siteSummary(row),
          reviewHash: row.reviewHash,
          sectionId,
          before,
          after,
        };
      }
      if (state === 'pending' && preview && submission.decision === 'approve') {
        const saved = await this.documents
          .saveSection(preview.doc, preview.sectionId, preview.patch, tx)
          .catch((error: unknown) => {
            if (error instanceof MemoryDocumentConflictError)
              throw new ConflictException('STALE_PREVIEW');
            throw error;
          });
        const decidedAt = new Date();
        if (decidedAt >= row.expiresAt)
          throw new ConflictException('STALE_PREVIEW');
        const updated = await tx.mcpMemoryChange.update({
          where: { id },
          data: {
            decidedAt,
            edit: Prisma.DbNull,
            status: 'applied',
            receiptId: randomUUID(),
            savedVersion: saved.version,
          },
        });
        applied = true;
        return siteSummary(updated);
      }
      return siteSummary(
        await tx.mcpMemoryChange.update({
          where: { id },
          data: {
            decidedAt: new Date(),
            edit: Prisma.DbNull,
            status: state === 'pending' ? 'rejected' : state,
          },
        }),
      );
    });
    if (applied)
      await this.documents.notifyChanged(userId).catch(() => undefined);
    return result;
  }
}
