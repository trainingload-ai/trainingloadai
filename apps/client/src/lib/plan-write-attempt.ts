import {
  createPlanTemplatePreview,
  instantiatePlanTemplate,
} from "@/api/plan-templates";

type PlanTemplateInstantiateResult = Awaited<
  ReturnType<typeof instantiatePlanTemplate>
>;

export type TemplateImportAttemptInput = {
  slug: string;
  startDate: string;
  preferredWeekdays: number[];
  locale: string;
  variantId?: string;
  longRunWeekday?: number;
  targetRaceEventId?: string;
  accountScope?: string;
};

type StoredTemplateAttempt = {
  previewToken: string;
  effectiveStartDate: string;
  firstWorkoutDate: string | null;
  createdAt: number;
};

const STORAGE_PREFIX = "tl:web:template-import-attempt:v1:";
const ATTEMPT_TTL_MS = 23 * 60 * 60 * 1000;
const memoryAttempts = new Map<string, StoredTemplateAttempt>();

export function generateIdempotencyKey(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
  return null;
}

export function buildTemplateImportAttemptKey(
  input: TemplateImportAttemptInput,
): string {
  const sortedDays = [...input.preferredWeekdays].sort((a, b) => a - b);
  return `${STORAGE_PREFIX}${JSON.stringify({
    scope: input.accountScope ?? "default",
    slug: input.slug,
    variantId: input.variantId ?? null,
    startDate: input.startDate,
    preferredWeekdays: sortedDays,
    longRunWeekday: input.longRunWeekday ?? null,
    targetRaceEventId: input.targetRaceEventId ?? null,
  })}`;
}

function readStoredAttempt(key: string): StoredTemplateAttempt | null {
  const fromMemory = memoryAttempts.get(key);
  if (fromMemory) {
    if (Date.now() - fromMemory.createdAt > ATTEMPT_TTL_MS) {
      memoryAttempts.delete(key);
    } else {
      return fromMemory;
    }
  }
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTemplateAttempt;
    if (
      !parsed?.previewToken ||
      typeof parsed.createdAt !== "number" ||
      Date.now() - parsed.createdAt > ATTEMPT_TTL_MS
    ) {
      storage.removeItem(key);
      return null;
    }
    memoryAttempts.set(key, parsed);
    return parsed;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

function writeStoredAttempt(key: string, attempt: StoredTemplateAttempt) {
  memoryAttempts.set(key, attempt);
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(attempt));
  } catch {
    // Ignore quota errors; in-memory store still deduplicates retries in the active tab.
  }
}

function clearStoredAttempt(key: string) {
  memoryAttempts.delete(key);
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

export function clearPendingTemplateImportAttempts() {
  memoryAttempts.clear();
  const storage = getStorage();
  if (!storage) return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k?.startsWith(STORAGE_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) storage.removeItem(k);
  } catch {
    // Ignore storage errors.
  }
}

function isPreviewGoneError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { status?: number; statusCode?: number; message?: string };
  if (record.status === 410 || record.statusCode === 410) return true;
  if (typeof record.message === "string") {
    return /no longer available|expired|410/i.test(record.message);
  }
  return false;
}

export async function executeIdempotentTemplateImport(
  input: TemplateImportAttemptInput,
  deps?: {
    createPreview?: typeof createPlanTemplatePreview;
    instantiate?: typeof instantiatePlanTemplate;
  },
): Promise<{
  result: PlanTemplateInstantiateResult;
  effectiveStartDate: string;
  firstWorkoutDate: string | null;
}> {
  const createPreviewFn = deps?.createPreview ?? createPlanTemplatePreview;
  const instantiateFn = deps?.instantiate ?? instantiatePlanTemplate;
  const sortedDays = [...input.preferredWeekdays].sort((a, b) => a - b);
  const key = buildTemplateImportAttemptKey({
    ...input,
    preferredWeekdays: sortedDays,
  });

  const createFreshAttempt = async (): Promise<StoredTemplateAttempt> => {
    const preview = await createPreviewFn(input.slug, {
      startDate: input.startDate,
      preferredWeekdays: sortedDays,
      locale: input.locale,
      variantId: input.variantId,
      longRunWeekday: input.longRunWeekday,
      targetRaceEventId: input.targetRaceEventId,
    });
    if (!preview?.previewToken) {
      throw new Error("PLAN_TEMPLATE_PREVIEW_UNAVAILABLE");
    }
    const next: StoredTemplateAttempt = {
      previewToken: preview.previewToken,
      effectiveStartDate: preview.startDate || input.startDate,
      firstWorkoutDate: preview.calendar?.[0]?.date ?? preview.startDate ?? null,
      createdAt: Date.now(),
    };
    writeStoredAttempt(key, next);
    return next;
  };

  let attempt = readStoredAttempt(key);
  let reusedStored = Boolean(attempt);
  if (!attempt) {
    attempt = await createFreshAttempt();
  }

  try {
    const result = await instantiateFn(input.slug, attempt.previewToken);
    clearStoredAttempt(key);
    return {
      result,
      effectiveStartDate: attempt.effectiveStartDate,
      firstWorkoutDate: attempt.firstWorkoutDate,
    };
  } catch (error) {
    if (reusedStored && isPreviewGoneError(error)) {
      clearStoredAttempt(key);
      const fresh = await createFreshAttempt();
      const result = await instantiateFn(input.slug, fresh.previewToken);
      clearStoredAttempt(key);
      return {
        result,
        effectiveStartDate: fresh.effectiveStartDate,
        firstWorkoutDate: fresh.firstWorkoutDate,
      };
    }
    throw error;
  }
}
