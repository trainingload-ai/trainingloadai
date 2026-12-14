/**
 * Shared Web/App scheduling for today suggestion queries:
 * - Steady advice refreshes at server validUntil.
 * - Cooldown / busy responses honor server retryAt instead of re-polling early.
 * - Transient retry budget stays bound across suggestionId flips between
 *   fallback and cooldown responses and resets only on a healthy delivery.
 */
export function createTodaySuggestionRefetchInterval() {
  let updatedAt = 0;
  let transientDeliveries = 0;
  return (query: {
    state: { data?: unknown; dataUpdatedAt: number; status?: string };
  }): number | false => {
    if (query.state.status === "error") return false;
    const data = query.state.data as
      | {
          suggestionId?: string;
          validUntil?: string;
          retryAt?: string;
          delivery?: { state?: string; reasonCode?: string };
          evidence?: Array<{ code: string }>;
        }
      | undefined;
    if (!data?.suggestionId || !data.validUntil) return false;

    const reasonCode = data.delivery?.reasonCode;
    const isCooldownOrBusy =
      reasonCode === "RETRY_COOLDOWN" ||
      reasonCode === "GENERATION_IN_PROGRESS";
    const transient =
      isCooldownOrBusy ||
      data.delivery?.state === "FACT_FALLBACK" ||
      reasonCode === "AI_NOT_CONFIGURED" ||
      data.evidence?.some((item) =>
        ["ACTIVITY_PROCESSING_PENDING", "WAITING_FOR_DATA"].includes(item.code),
      );

    if (!transient) {
      transientDeliveries = 0;
      updatedAt = query.state.dataUpdatedAt;
      const expiry = Date.parse(data.validUntil);
      return Number.isFinite(expiry)
        ? Math.max(1_000, expiry - Date.now())
        : false;
    }

    if (query.state.dataUpdatedAt !== updatedAt) {
      updatedAt = query.state.dataUpdatedAt;
      transientDeliveries += 1;
    }
    if (transientDeliveries >= 5) return false;

    const now = Date.now();
    const retryAt = data.retryAt ? Date.parse(data.retryAt) : Number.NaN;
    const expiry = Date.parse(data.validUntil);
    if (isCooldownOrBusy && Number.isFinite(retryAt)) {
      return Math.max(1_000, retryAt - now);
    }
    if (Number.isFinite(retryAt) && Number.isFinite(expiry)) {
      return Math.max(1_000, Math.max(retryAt, expiry) - now);
    }
    if (Number.isFinite(retryAt)) {
      return Math.max(1_000, retryAt - now);
    }
    return Number.isFinite(expiry) ? Math.max(1_000, expiry - now) : false;
  };
}
