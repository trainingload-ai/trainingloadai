import type {
  AthleteMemoryDocument,
  AthleteMemoryPreference,
} from "@shared/athlete-memory";
import { apiFetch } from "@/lib/api";

export function fetchAthleteMemoryPreference() {
  return apiFetch<AthleteMemoryPreference>("/athlete-memory/preference");
}

export function updateAthleteMemoryPreference(input: {
  enabled: boolean;
  clear?: boolean;
}) {
  return apiFetch<AthleteMemoryPreference>("/athlete-memory/preference", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function fetchAthleteMemoryDocument() {
  return apiFetch<AthleteMemoryDocument>("/athlete-memory/document");
}

export function saveAthleteMemoryDocument(input: {
  markdown: string;
  expectedVersion: number;
}) {
  return apiFetch<AthleteMemoryDocument>("/athlete-memory/document", {
    method: "PUT",
    body: JSON.stringify(input),
    suppressErrorToast: true,
  });
}
