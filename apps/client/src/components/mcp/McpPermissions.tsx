"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowDown01Icon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  allPermissions,
  allowedTokenScopes,
  basicAnalysis,
  defaultTokenScopes,
  identityScopes,
  readOnly,
} from "@shared/mcp-permissions";

export type McpScopeNamespace = "OAuthConsent" | "McpHub";

const cloudPresets = {
  basic: basicAnalysis,
  readOnly,
  all: allPermissions,
  custom: null,
};

const patReadOnlyScopes = readOnly.filter((scope) => scope !== "offline_access");

const patPresets = {
  basic: defaultTokenScopes,
  readOnly: patReadOnlyScopes,
  all: allowedTokenScopes,
  custom: null,
};

const sections = [
  ["connection", [...identityScopes, "profile:read", "offline_access"]],
  ["basic", ["training:read", "activity:read", "competition:read"]],
  ["plan", ["plan:read", "plan:propose", "delivery:propose"]],
  ["sensitiveGroup", ["health:read", "memory:read", "memory:propose"]],
] as const;

export function permissionPreset(
  value: string[],
  options?: { patOnly?: boolean },
) {
  const table = options?.patOnly ? patPresets : cloudPresets;
  return Object.entries(table).find(
    ([, scopes]) =>
      scopes?.every((s) => value.includes(s)) &&
      value.every((s) => scopes.includes(s) || s === "openid"),
  )?.[0];
}

export function useScopeName(scopeNamespace: McpScopeNamespace = "OAuthConsent") {
  const c = useTranslations(scopeNamespace);
  return (scope: string) => {
    const key = `scopes.${scope}.title`;
    return c.has && !c.has(key) ? scope : c(key);
  };
}

export function ScopeRisks({ value }: { value: string[] }) {
  const t = useTranslations("McpHub.permissions");
  const hasPlanWrite =
    value.includes("plan:propose") || value.includes("delivery:propose");
  const hasMemoryWrite = value.includes("memory:propose");
  const risks = [
    value.some((s) => s.startsWith("memory:") || s === "health:read") &&
      t("sensitive"),
    hasPlanWrite && hasMemoryWrite
      ? t("allWrite")
      : hasPlanWrite
        ? t("planWrite")
        : hasMemoryWrite
          ? t("write")
          : false,
  ].filter(Boolean);
  if (!risks.length) return null;
  return (
    <p className="flex items-start gap-2 text-xs leading-5">
      <HugeIcon
        icon={InformationCircleIcon}
        className="mt-1 size-4 shrink-0"
        aria-hidden
      />
      <span>{risks.join(" ")}</span>
    </p>
  );
}

type Selection = { value: string[]; onChange: (next: string[]) => void };

export function ScopeGroups({
  scopes,
  value,
  onChange,
  requested,
  granted = [],
  draft,
  scopeNamespace = "OAuthConsent",
}: {
  scopes: readonly string[];
  value: string[];
  onChange?: Selection["onChange"];
  requested?: string[];
  granted?: string[];
  draft?: "connect" | "reduce";
  scopeNamespace?: McpScopeNamespace;
}) {
  const id = useId();
  const c = useTranslations(scopeNamespace);
  const t = useTranslations("McpHub.permissions");
  const name = useScopeName(scopeNamespace);
  const activeGroups = sections
    .map(([key, items]) => ({
      key,
      items: items.filter((scope) => scopes.includes(scope)),
    }))
    .filter((group) => group.items.length);
  // Split only between groups and keep the DOM order identical at every width.
  let split = 1;
  let rows = 0;
  let bestDifference = Infinity;
  for (let index = 0; index < activeGroups.length - 1; index++) {
    rows += activeGroups[index].items.length;
    const difference = Math.abs(scopes.length - 2 * rows);
    if (difference < bestDifference) {
      bestDifference = difference;
      split = index + 1;
    }
  }
  const groups = [
    activeGroups.slice(0, split),
    activeGroups.slice(split),
  ].filter((column) => column.length);
  return (
    <div className="@container">
      <div
        className={cn(
          "grid min-w-0 gap-x-8 gap-y-4",
          groups.length > 1 && "@xl:grid-cols-2",
        )}
      >
        {groups.map((column) => (
          <div key={column[0].key} className="min-w-0 space-y-4">
            {column.map(({ key, items }) => (
              <fieldset key={key} className="min-w-0">
                <legend className="mb-1 text-xs font-medium text-muted-foreground">
                  {key === "basic" || key === "sensitiveGroup"
                    ? t(key)
                    : c(`groups.${key}`)}
                </legend>
                <div className="divide-y divide-divider">
                  {items.map((scope) => {
                    const checked = value.includes(scope);
                    const missing = requested && !requested.includes(scope);
                    const required = scope === "openid";
                    const controlId = `${id}-${scope}`;
                    const hintId = `${controlId}-hint`;
                    const note = missing
                      ? t("missing")
                      : required
                        ? c("required")
                        : draft === "reduce" && !checked
                          ? t("removed")
                          : draft === "connect" && checked
                            ? t("added")
                            : requested && checked && granted.length
                              ? t(granted.includes(scope) ? "kept" : "added")
                              : null;
                    const interactive = !!onChange && !required;
                    const title = (
                      <span className="block text-sm font-medium">
                        {name(scope)}
                      </span>
                    );
                    return (
                      <div
                        key={scope}
                        className="flex min-h-12 items-center gap-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          {interactive ? (
                            <label
                              htmlFor={controlId}
                              className={cn(
                                "block",
                                !missing && "cursor-pointer",
                              )}
                            >
                              {title}
                            </label>
                          ) : (
                            title
                          )}
                          <p
                            id={hintId}
                            className="mt-1 text-xs leading-5 text-muted-foreground"
                          >
                            {c(`scopes.${scope}.description`)}
                            {note && (
                              <span className="ml-1 font-medium text-foreground">
                                · {note}
                              </span>
                            )}
                          </p>
                        </div>
                        {interactive && (
                          <Switch
                            id={controlId}
                            aria-describedby={hintId}
                            checked={checked}
                            disabled={missing}
                            className="relative before:absolute before:-inset-y-3 before:right-0 before:w-11"
                            onCheckedChange={(active) =>
                              onChange(
                                active
                                  ? [...value, scope]
                                  : value.filter((s) => s !== scope),
                              )
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function McpPermissions({
  value,
  onChange,
  requested,
  granted = [],
  patOnly = false,
  scopeNamespace = "OAuthConsent",
}: Selection & {
  requested?: string[];
  granted?: string[];
  patOnly?: boolean;
  scopeNamespace?: McpScopeNamespace;
}) {
  const t = useTranslations("McpHub.permissions");
  const [custom, setCustom] = useState(false);
  const [details, setDetails] = useState(false);
  const detailId = useId();
  const presetTable = patOnly ? patPresets : cloudPresets;
  const available = (s: string) => !requested || requested.includes(s);
  const current = permissionPreset(value, { patOnly });
  const expanded = custom || !!requested;
  const selection = custom || !current ? "custom" : current;
  const baseChoices = patOnly ? allowedTokenScopes : allPermissions;
  const choices = [
    ...identityScopes.filter(
      (s) => requested?.includes(s) || granted.includes(s),
    ),
    ...baseChoices,
  ];
  const summary = [
    t("selected", { count: value.length }),
    current === "all" && t("all"),
    value.some((s) => s.endsWith(":propose"))
      ? t("writable")
      : value.some((s) => s.endsWith(":read")) && t("read"),
    value.includes("offline_access") && t("renew"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <fieldset
      className="@container min-w-0 space-y-3"
      data-expanded={expanded || details}
    >
      <legend className="sr-only">{t("title")}</legend>
      <div className="grid w-full grid-cols-2 gap-1 rounded-control bg-muted p-1 @[18rem]:[&:lang(zh)]:grid-cols-4 @lg:w-fit @lg:grid-cols-4">
        {Object.entries(presetTable).map(([key, scopes]) => {
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selection === key}
              disabled={scopes?.some((s) => !available(s))}
              onClick={() => {
                setCustom(key === "custom");
                setDetails(false);
                if (scopes)
                  onChange(
                    requested?.includes("openid")
                      ? ["openid", ...scopes]
                      : [...scopes],
                  );
              }}
              className="min-h-11 rounded-compact px-1 py-1 @lg:px-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-card forced-colors:aria-pressed:outline pc:min-h-7"
            >
              {t(key)}
            </button>
          );
        })}
      </div>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3">
          <p className="text-sm font-medium" aria-live="polite">
            {summary}
          </p>{" "}
          {!expanded && (
            <button
              type="button"
              aria-expanded={details}
              aria-controls={detailId}
              onClick={() => setDetails(!details)}
              className="flex min-h-6 items-center gap-1 rounded-compact text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              {t("details")}
              <HugeIcon
                icon={ArrowDown01Icon}
                className={cn("size-4", details && "rotate-180")}
                aria-hidden
              />
            </button>
          )}
        </div>
        {!expanded && (
          <p className="text-sm leading-5 text-muted-foreground text-pretty">
            {t(current === "basic" ? "basicSummary" : "moreSummary")}
          </p>
        )}
        {requested && baseChoices.some((s) => !available(s)) && (
          <p className="text-xs leading-5 text-muted-foreground">
            {t("limited")}
          </p>
        )}
        <ScopeRisks value={value} />
      </div>
      <div
        id={detailId}
        className="border-t border-divider pt-4"
        hidden={!expanded && !details}
      >
        {(expanded || details) && (
          <ScopeGroups
            scopes={expanded ? choices : value}
            value={value}
            requested={requested}
            granted={granted}
            scopeNamespace={scopeNamespace}
            onChange={
              expanded
                ? (next) => {
                    setCustom(true);
                    onChange(next);
                  }
                : undefined
            }
          />
        )}
      </div>
    </fieldset>
  );
}
