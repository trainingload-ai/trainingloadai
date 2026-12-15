import { createClientMessagesLayout } from "@/components/ClientMessages";
import { hasPaceReferences } from "./reference-locales";

const standardLayout = createClientMessagesLayout([
  "runningPaceCalculator",
  "calculatorProduct",
]);

const referenceLayout = createClientMessagesLayout([
  "runningPaceCalculator.client",
  "runningPaceCalculator.page.promo",
  "paceReferenceTables.client",
  "calculatorProduct",
]);

export default async function PaceLayout(
  props: Parameters<typeof standardLayout>[0],
) {
  const { lang } = await props.params;
  return hasPaceReferences(lang) ? referenceLayout(props) : standardLayout(props);
}
