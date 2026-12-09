export type AthleteMemoryPreference = {
  available: boolean;
  enabled: boolean;
  effectiveEnabled: boolean;
  updatedAt: string | null;
  consentRequired: boolean;
};

export type AthleteMemoryDocument = {
  name: "athlete.md";
  markdown: string;
  version: number;
  updatedAt: string;
  maxLength: number;
};
