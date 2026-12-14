import { cn } from "@/lib/utils";
import { TradeDownIcon, TradeUpIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

interface ChangePercentageProps {
  current: number;
  previous: number;
  reverseColor?: boolean;
}

const ChangePercentage = ({
  current,
  previous,
  reverseColor,
}: ChangePercentageProps) => {
  const change = ((current - previous) / previous) * 100;

  if (previous === 0) {
    if (current === 0) {
      return <div className="text-sm">0%</div>;
    }
    return <div className="text-sm">+999%</div>;
  }

  if (change === 0) {
    return <div className="text-sm">0%</div>;
  }

  return (
    <div
      className={cn(
        "text-mobile-caption pc:text-xs flex items-center gap-1",
        (reverseColor ? -change : change) > 0
          ? "text-emerald-400"
          : "text-red-400"
      )}
    >
      {change > 0 ? (
        <HugeIcon icon={TradeUpIcon} className="w-4 h-4" />
      ) : (
        <HugeIcon icon={TradeDownIcon} className="w-4 h-4" />
      )}
      {Math.abs(change).toFixed(1)}%
    </div>
  );
};

export default ChangePercentage;
