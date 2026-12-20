"use client";

import { sectionHeaderClassName, sectionStackClassName } from "@/components/ui/section-header";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { usePathname, useRouter } from "@/i18n/navigation";
import { localeNativeLabel, routing, type Locale } from "@/i18n/routing";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updatePreferredLocale } from "@/api/settings";
import {
  useStore,
  type ChartXaxis,
  type PowerUnit,
  type Theme,
  type TimeFormat,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  useCalendarWeekStartPreference,
  type CalendarWeekStart,
} from "@/lib/calendar-week-start";
import { persistLocalePreference } from "@/lib/locale-preference";
import {
  ArrowRight02Icon,
  Calendar03Icon,
  ChartHistogramIcon,
  Clock01Icon,
  ColorsIcon,
  DashboardSpeed01Icon,
  FloppyDiskIcon,
  Globe02Icon,
  RulerIcon,
  TranslateIcon,
  Wallet02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { SelfHostAiSettings } from "./SelfHostAiSettings";
import { McpSettingsEntryCard } from "@/components/mcp/McpSettingsEntryCard";

function SettingsPanel({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon: HugeIconData;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0", className)}>
      <div className={sectionHeaderClassName}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-foreground dark:bg-muted/45">
          <HugeIcon icon={icon} className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {description ? (
            <p className="mt-1 text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function SettingRow({
  icon,
  label,
  description,
  children,
  value,
}: {
  icon: HugeIconData;
  label: string;
  description: string;
  children: ReactNode;
  value?: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-md bg-neutral-100 px-3 py-3 dark:bg-muted/45 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
          <HugeIcon icon={icon} className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium text-foreground">{label}</h3>
            {value ? (
              <span className="rounded-badge bg-muted px-2 py-1 text-caption font-medium text-muted-foreground">
                {value}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
            {description}
          </p>
        </div>
      </div>
      <div className="w-full shrink-0 sm:w-[280px] lg:w-[320px]">
        {children}
      </div>
    </div>
  );
}

export function SettingsInner() {
  const t = useTranslations("settings");
  const usageT = useTranslations("UsagePage");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const [, startTransition] = useTransition();
  const publicDemo = usePublicDemo();
  const { setTheme: applyTheme } = useTheme();
  const {
    systemUnit,
    powerUnit,
    chartXaxis,
    timeFormat,
    theme,
    updateSetting,
    loadSettings,
  } = useStore();

  const [tempUnitSystem, setTempUnitSystem] = useState<"metric" | "imperial">(
    systemUnit,
  );
  const [tempPowerUnit, setTempPowerUnit] = useState<PowerUnit>(powerUnit);
  const [tempChartXaxis, setTempChartXaxis] = useState<ChartXaxis>(chartXaxis);
  const [tempTimeFormat, setTempTimeFormat] = useState<TimeFormat>(timeFormat);
  const calendarWeekStart = useCalendarWeekStartPreference();
  const [tempWeekStart, setTempWeekStart] = useState(calendarWeekStart);
  const [tempTheme, setTempTheme] = useState<Theme>(theme);
  const [tempLocale, setTempLocale] = useState<Locale>(locale);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!publicDemo.active) void loadSettings();
  }, [loadSettings, publicDemo.active]);

  useEffect(() => {
    setTempUnitSystem(systemUnit);
  }, [systemUnit]);

  useEffect(() => {
    setTempPowerUnit(powerUnit);
  }, [powerUnit]);

  useEffect(() => {
    setTempChartXaxis(chartXaxis);
  }, [chartXaxis]);

  useEffect(() => {
    setTempTimeFormat(timeFormat);
  }, [timeFormat]);

  useEffect(() => {
    setTempWeekStart(calendarWeekStart);
  }, [calendarWeekStart]);

  useEffect(() => {
    setTempTheme(theme);
  }, [theme]);

  useEffect(() => {
    setTempLocale(locale);
  }, [locale]);

  const hasChanges =
    tempUnitSystem !== systemUnit ||
    tempPowerUnit !== powerUnit ||
    tempChartXaxis !== chartXaxis ||
    tempTimeFormat !== timeFormat ||
    tempWeekStart !== calendarWeekStart ||
    tempTheme !== theme ||
    tempLocale !== locale;

  const handleSave = async () => {
    if (publicDemo.active || !hasChanges) return;

    try {
      setIsSaving(true);
      const settingUpdates: Array<Promise<void>> = [];
      if (tempUnitSystem !== systemUnit) {
        settingUpdates.push(updateSetting("unit_system", tempUnitSystem));
      }
      if (tempPowerUnit !== powerUnit) {
        settingUpdates.push(updateSetting("power_unit", tempPowerUnit));
      }
      if (tempChartXaxis !== chartXaxis) {
        settingUpdates.push(updateSetting("chart_xaxis", tempChartXaxis));
      }
      if (tempTimeFormat !== timeFormat) {
        settingUpdates.push(updateSetting("time_format", tempTimeFormat));
      }
      if (tempWeekStart !== calendarWeekStart) {
        settingUpdates.push(updateSetting("calendar_week_start", tempWeekStart));
      }
      if (tempTheme !== theme) {
        settingUpdates.push(updateSetting("theme", tempTheme));
      }
      await Promise.all(settingUpdates);
      if (tempTheme !== theme) applyTheme(tempTheme);

      if (tempLocale && tempLocale !== locale) {
        persistLocalePreference(tempLocale);
        startTransition(() => {
          void updatePreferredLocale(tempLocale).catch((error) => {
            console.warn("Failed to persist preferred locale:", error);
            toast.error(t("failedToUpdateSettings"));
          });
          router.replace(
            // @ts-expect-error current route params match pathname
            { pathname, params },
            { locale: tempLocale },
          );
        });
      }

      toast.success(t("settingsUpdated"));
    } catch (error) {
      console.error("Error saving settings:", error);
      toast.error(t("failedToUpdateSettings"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-4">
      <div className="order-1 flex flex-col gap-2 md:col-start-2 md:row-start-1 md:order-none">
        <Link
          href="/usage"
          className="group flex items-center justify-between gap-3 rounded-md bg-neutral-100 px-3 py-3 transition-colors hover:bg-neutral-200 dark:bg-muted/45 dark:hover:bg-muted"
          aria-label={usageT("open")}
        >
          <span className="flex min-w-0 items-start gap-3">
            <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
              <HugeIcon icon={Wallet02Icon} className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">
                {usageT("navTitle")}
              </span>
              <span className="mt-1 block text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
                {usageT("navDescription")}
              </span>
            </span>
          </span>
          <HugeIcon icon={ArrowRight02Icon} className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </Link>
        <McpSettingsEntryCard />
      </div>

      <main className={cn("order-2 flex min-w-0 flex-col gap-4 md:col-start-1 md:row-start-1 md:order-none md:max-pc:gap-5", sectionStackClassName)}>
        <SettingsPanel
          icon={Globe02Icon}
          title={t("application")}
          description={t("description")}
        >
          <div className="space-y-3">
            <SettingRow
              icon={ColorsIcon}
              label={t("theme")}
              description={t("themeDescription")}
              value={
                tempTheme === "light"
                  ? t("light")
                  : tempTheme === "dark"
                    ? t("dark")
                    : t("system")
              }
            >
              <Select
                disabled={publicDemo.active}
                value={tempTheme}
                onValueChange={(value: Theme) => setTempTheme(value)}
              >
                <SelectTrigger
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue placeholder={t("selectTheme")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">{t("light")}</SelectItem>
                  <SelectItem value="dark">{t("dark")}</SelectItem>
                  <SelectItem value="system">{t("system")}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>

            <SettingRow
              icon={TranslateIcon}
              label={t("language")}
              description={t("languageDescription")}
              value={localeNativeLabel(tempLocale)}
            >
              <Select
                disabled={publicDemo.active}
                value={tempLocale}
                onValueChange={(value) => setTempLocale(value as Locale)}
              >
                <SelectTrigger
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue placeholder={t("selectLanguage")} />
                </SelectTrigger>
                <SelectContent>
                  {routing.locales.map((option) => (
                    <SelectItem key={option} value={option}>
                      {localeNativeLabel(option)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>

            <SettingRow
              icon={ChartHistogramIcon}
              label={t("chartXaxis")}
              description={t("chartXaxisDescription")}
              value={
                tempChartXaxis === "time"
                  ? t("chartXaxisTime")
                  : t("chartXaxisDistance")
              }
            >
              <Select
                disabled={publicDemo.active}
                value={tempChartXaxis}
                onValueChange={(value: ChartXaxis) => setTempChartXaxis(value)}
              >
                <SelectTrigger
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue placeholder={t("selectChartXaxis")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="distance">
                    {t("chartXaxisDistance")}
                  </SelectItem>
                  <SelectItem value="time">{t("chartXaxisTime")}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>

            <SettingRow
              icon={Clock01Icon}
              label={t("timeFormat")}
              description={t("timeFormatDescription")}
              value={
                tempTimeFormat === "12h"
                  ? t("timeFormat12h")
                  : t("timeFormat24h")
              }
            >
              <Select
                disabled={publicDemo.active}
                value={tempTimeFormat}
                onValueChange={(value: TimeFormat) => setTempTimeFormat(value)}
              >
                <SelectTrigger
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue placeholder={t("selectTimeFormat")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="24h">{t("timeFormat24h")}</SelectItem>
                  <SelectItem value="12h">{t("timeFormat12h")}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>

            <SettingRow
              icon={Calendar03Icon}
              label={t("calendarWeekStart")}
              description={t("calendarWeekStartDescription")}
              value={t(`calendarWeekStartOptions.${tempWeekStart}`)}
            >
              <Select
                disabled={publicDemo.active}
                value={tempWeekStart}
                onValueChange={(value: CalendarWeekStart) => setTempWeekStart(value)}
              >
                <SelectTrigger
                  aria-label={t("calendarWeekStart")}
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monday">{t("calendarWeekStartOptions.monday")}</SelectItem>
                  <SelectItem value="sunday">{t("calendarWeekStartOptions.sunday")}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>
          </div>
        </SettingsPanel>

        <SettingsPanel
          icon={RulerIcon}
          title={t("units")}
          description={t("unitSystemDescription")}
        >
          <div className="space-y-3">
            <SettingRow
              icon={RulerIcon}
              label={t("unitSystem")}
              description={t("unitSystemDescription")}
              value={
                tempUnitSystem === "imperial" ? t("imperial") : t("metric")
              }
            >
              <Select
                disabled={publicDemo.active}
                value={tempUnitSystem}
                onValueChange={(value: "metric" | "imperial") =>
                  setTempUnitSystem(value)
                }
              >
                <SelectTrigger
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue placeholder={t("selectUnitSystem")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="metric">{t("metric")}</SelectItem>
                  <SelectItem value="imperial">{t("imperial")}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow
              icon={DashboardSpeed01Icon}
              label={t("powerUnit")}
              description={t("powerUnitDescription")}
              value={
                tempPowerUnit === "watts_per_kg"
                  ? t("wattsPerKilogram")
                  : t("watts")
              }
            >
              <Select
                disabled={publicDemo.active}
                value={tempPowerUnit}
                onValueChange={(value: PowerUnit) => setTempPowerUnit(value)}
              >
                <SelectTrigger
                  size="default"
                  className="w-full bg-background shadow-none dark:bg-black/20"
                >
                  <SelectValue placeholder={t("selectPowerUnit")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="watts">{t("watts")}</SelectItem>
                  <SelectItem value="watts_per_kg">
                    {t("wattsPerKilogram")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>
          </div>
        </SettingsPanel>

        <SelfHostAiSettings />

        <div className="flex justify-end">
          <Button
            onClick={handleSave}
            disabled={publicDemo.active || !hasChanges || isSaving}
          >
            <HugeIcon icon={FloppyDiskIcon} className="h-3.5 w-3.5" />
            {isSaving ? t("updating") : t("update")}
          </Button>
        </div>
      </main>
    </div>
  );
}
