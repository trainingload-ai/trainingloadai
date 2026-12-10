import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

export function CoachTypingDots() {
  return (
    <div className="flex items-center py-1 text-neutral-400 dark:text-neutral-500">
      <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" />
    </div>
  );
}
