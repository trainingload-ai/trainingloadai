"use client";

import { createContext, useContext } from "react";

export type CoachConsentGate = {
  /**
   * Returns true if consent is missing and the consent dialog was opened to
   * defer the send; returns false if the caller may send immediately.
   */
  requestConsentIfNeeded: (resume?: () => void) => boolean;
};

export const CoachConsentGateContext = createContext<CoachConsentGate | null>(
  null,
);

export function useCoachConsentGate() {
  return useContext(CoachConsentGateContext);
}
