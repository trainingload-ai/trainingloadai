export type AthleteMemoryPreference = {
  available: boolean;
  enabled: boolean;
  effectiveEnabled: boolean;
  updatedAt: string | null;
  consentRequired: boolean;
  /** Explicitly returned on PUT /athlete-memory/preference to confirm whether clear executed. */
  cleared?: boolean;
  /** Resulting athlete.md version after a clear operation. */
  documentVersion?: number;
};

export type AthleteMemoryDocument = {
  name: "athlete.md";
  markdown: string;
  version: number;
  updatedAt: string;
  maxLength: number;
};
