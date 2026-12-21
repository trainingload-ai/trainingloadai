import type { CSSProperties } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Activity01Icon,
  AiBrain01Icon,
  AiChat02Icon,
  BandageIcon,
  BatteryCharging01Icon,
  BatteryFullIcon,
  BedDoubleIcon,
  Bicycle01Icon,
  BubbleChatIcon,
  Calendar03Icon,
  ChartBarLineIcon,
  Clock01Icon,
  DashboardSpeed01Icon,
  Dumbbell01Icon,
  FavouriteIcon,
  FireIcon,
  Flag01Icon,
  FlashIcon,
  HealthIcon,
  Moon02Icon,
  MountainIcon,
  Note01Icon,
  RepeatIcon,
  Route02Icon,
  RunningShoesIcon,
  ShipWheelIcon,
  SwimmingIcon,
  ThermometerIcon,
  TradeUpIcon,
  TreePalmIcon,
  WavesIcon,
} from "@hugeicons/core-free-icons";
import { BarbellIcon } from "@phosphor-icons/react/dist/ssr/Barbell";
import { MedalIcon } from "@phosphor-icons/react/dist/ssr/Medal";
import { PersonSimpleBikeIcon } from "@phosphor-icons/react/dist/ssr/PersonSimpleBike";
import { PersonSimpleRunIcon } from "@phosphor-icons/react/dist/ssr/PersonSimpleRun";
import { PersonSimpleSwimIcon } from "@phosphor-icons/react/dist/ssr/PersonSimpleSwim";

type IconProps = { className?: string; size?: number; style?: CSSProperties };

// Match apps/client's HugeIcon and keep decorative glyphs out of accessible names.
function clientIcon(icon: IconSvgElement) {
  return function ClientIcon(props: IconProps) {
    return (
      <HugeiconsIcon
        {...props}
        icon={icon}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    );
  };
}

// Sport categories follow sportTypeUtils. Triathlon uses the home preset medal.
function sportIcon(
  Icon: typeof PersonSimpleRunIcon,
  weight: "fill" | "regular" = "fill",
) {
  return function SportIcon(props: IconProps) {
    return <Icon {...props} weight={weight} aria-hidden="true" />;
  };
}

export const RunIcon = sportIcon(PersonSimpleRunIcon);
export const RideIcon = sportIcon(PersonSimpleBikeIcon);
export const SwimIcon = sportIcon(PersonSimpleSwimIcon);
export const StrengthIcon = sportIcon(BarbellIcon);
export const TriathlonIcon = sportIcon(MedalIcon, "regular");

export const sportIcons = {
  running: RunIcon,
  cycling: RideIcon,
  swimming: SwimIcon,
  strength: StrengthIcon,
  triathlon: TriathlonIcon,
};

// Activity cards and the calendar use the activity-summary-card glyphs.
export const RunningActivityIcon = clientIcon(RunningShoesIcon);
export const CyclingActivityIcon = clientIcon(Bicycle01Icon);
export const SwimmingActivityIcon = clientIcon(SwimmingIcon);
export const HikingIcon = clientIcon(MountainIcon);
export const RowingIcon = clientIcon(ShipWheelIcon);
export const WorkoutIcon = clientIcon(Dumbbell01Icon);
export const ActivityIcon = clientIcon(Activity01Icon);
export const RaceIcon = clientIcon(Flag01Icon);
export const PlanIcon = clientIcon(Calendar03Icon);
export const ChatIcon = clientIcon(BubbleChatIcon);
export const CoachIcon = clientIcon(AiChat02Icon);
export const MemoryIcon = clientIcon(AiBrain01Icon);

export const RestIcon = clientIcon(Moon02Icon);
export const SickIcon = clientIcon(ThermometerIcon);
export const InjuredIcon = clientIcon(BandageIcon);
export const VacationIcon = clientIcon(TreePalmIcon);
export const NoteIcon = clientIcon(Note01Icon);

// HealthOverviewSection, fitness-status-model and RightColumnStatWidget.
export const HeartRateIcon = clientIcon(HealthIcon);
export const HrvIcon = clientIcon(WavesIcon);
export const BodyBatteryIcon = clientIcon(BatteryCharging01Icon);
export const LoadIcon = clientIcon(ChartBarLineIcon);
export const PowerIcon = clientIcon(FlashIcon);
export const FormIcon = clientIcon(BatteryFullIcon);
export const Vo2Icon = clientIcon(FavouriteIcon);
export const TrendIcon = clientIcon(TradeUpIcon);
export const StrainIcon = clientIcon(FireIcon);
export const RestDaysIcon = clientIcon(BedDoubleIcon);
export const MonotonyIcon = clientIcon(RepeatIcon);
export const DurationIcon = clientIcon(Clock01Icon);
export const PaceIcon = clientIcon(DashboardSpeed01Icon);
export const DistanceIcon = clientIcon(Route02Icon);
export {
  HikingIcon as ClimbIcon,
  WorkoutIcon as FitnessIcon,
  RestIcon as SleepIcon,
};
