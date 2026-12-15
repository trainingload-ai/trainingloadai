import messages from "@trainingloadai/messages/docs/en.json";
import { isEnglishOnlyIndexedPath } from "./locale-url";

export const PACE_BAND_PATH = "/pace-band-generator";

export function paceBandLink(lang: string) {
  if (lang !== "en" || !isEnglishOnlyIndexedPath(PACE_BAND_PATH)) return null;
  const { backlink, hub } = messages.paceBandGenerator;
  return { href: PACE_BAND_PATH, label: backlink, ...hub };
}
