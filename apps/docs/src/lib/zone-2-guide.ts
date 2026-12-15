import messages from "@trainingloadai/messages/docs/en.json";
import { isEnglishOnlyIndexedPath, ZONE_2_GUIDE_PATH } from "./locale-url";

export const zone2Guide = messages.zone2TrainingGuide;

export function zone2GuideLink(lang: string) {
  if (lang !== "en" || !isEnglishOnlyIndexedPath(ZONE_2_GUIDE_PATH))
    return null;
  return { href: ZONE_2_GUIDE_PATH, ...zone2Guide.related };
}
