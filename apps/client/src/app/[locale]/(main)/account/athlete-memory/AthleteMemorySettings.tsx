"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  fetchAthleteMemoryDocument,
  fetchAthleteMemoryPreference,
  saveAthleteMemoryDocument,
  updateAthleteMemoryPreference,
} from "@/api/athlete-memory";
import { ApiFetchError } from "@/lib/api-error";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const preferenceKey = ["athlete-memory", "preference"] as const;
const documentKey = ["athlete-memory", "document"] as const;

export function AthleteMemorySettings() {
  const t = useTranslations("AthleteMemory");
  const consentT = useTranslations("AiDataConsent");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [clearOpen, setClearOpen] = useState(false);
  const [draft, setDraft] = useState<{
    markdown: string;
    version: number;
  } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const preference = useQuery({
    queryKey: preferenceKey,
    queryFn: fetchAthleteMemoryPreference,
  });
  const documentQuery = useQuery({
    queryKey: documentKey,
    queryFn: fetchAthleteMemoryDocument,
  });
  const current = documentQuery.data;
  const conflict = Boolean(
    draft && current && draft.version !== current.version,
  );
  const preferenceMutation = useMutation({
    mutationFn: async (input: { enabled: boolean; clear?: boolean }) => {
      const result = await updateAthleteMemoryPreference(input);
      if (input.clear && result?.cleared !== true) {
        throw new Error("Memory clear was not confirmed by server");
      }
      return result;
    },
    onSuccess: async (result, input) => {
      queryClient.setQueryData(preferenceKey, result);
      if (input.clear) {
        setDraft(null);
        setClearOpen(false);
        // AS05: Cancel any in-flight GET and purge cached markdown/export source
        // BEFORE re-fetching so a subsequent GET failure cannot revive old text.
        await queryClient.cancelQueries({ queryKey: documentKey });
        queryClient.removeQueries({ queryKey: documentKey });
        void queryClient.refetchQueries({ queryKey: documentKey });
      }
      // AS06: Memory preference/clear changes affect today suggestion & home summary.
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
      void queryClient.invalidateQueries({ queryKey: ["v2-home"] });
      toast.success(
        t(
          input.clear
            ? "memoriesCleared"
            : input.enabled
              ? "preferenceEnabled"
              : "preferenceDisabled",
        ),
      );
    },
    onError: () => toast.error(t("saveError")),
  });
  const saveMutation = useMutation({
    mutationFn: saveAthleteMemoryDocument,
    onSuccess: (result) => {
      queryClient.setQueryData(documentKey, result);
      setDraft(null);
      setSaveError(null);
      // AS06: Saved athlete.md changes invalidate today suggestion & home summary.
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
      void queryClient.invalidateQueries({ queryKey: ["v2-home"] });
      toast.success(t("updated"));
    },
    onError: async (error) => {
      setSaveError(
        error instanceof ApiFetchError && error.status === 409
          ? t("documentConflict")
          : t("saveError"),
      );
      await documentQuery.refetch();
    },
  });
  const busy = preferenceMutation.isPending || saveMutation.isPending;
  const download = () => {
    if (!current) return;
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: "text/markdown;charset=utf-8" }),
    );
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = "athlete.md";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-surface bg-muted/45 p-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{t("toggleTitle")}</h2>
            <p className="mt-1 max-w-2xl text-mobile-caption leading-relaxed text-muted-foreground pc:text-xs">
              {t("toggleDescription")}
            </p>
          </div>
          <Switch
            aria-label={t("toggleTitle")}
            checked={preference.data?.enabled === true}
            disabled={
              preference.isLoading ||
              busy ||
              preference.data?.available !== true
            }
            onCheckedChange={(enabled) =>
              preferenceMutation.mutate({ enabled })
            }
          />
        </div>
        {preference.isError ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {t("loadErrorDescription")}
          </p>
        ) : null}
        {preference.data?.consentRequired ? (
          <div className="mt-3 flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">
              {t("consentRequired")}
            </p>
            <Button asChild type="button" variant="outline" size="sm">
              <Link href="/account/privacy-ai">
                {consentT("settingsTitle")}
              </Link>
            </Button>
          </div>
        ) : null}
      </section>

      <section className="min-w-0 rounded-surface bg-surface p-4">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="athlete-document-title" className="text-base font-semibold">
              athlete.md
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {t("documentDescription")}
            </p>
            {/* A document that has never been saved has the Unix epoch as its timestamp. */}
            {current && Date.parse(current.updatedAt) > 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("updatedAt", {
                  date: new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(current.updatedAt)),
                })}
              </p>
            ) : null}
          </div>
          {current && !draft ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={download}
              >
                <HugeIcon icon={Download01Icon} aria-hidden="true" />
                {t("export")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setDraft({
                    markdown: current.markdown,
                    version: current.version,
                  });
                  setSaveError(null);
                }}
              >
                <HugeIcon icon={PencilEdit02Icon} aria-hidden="true" />
                {t("edit")}
              </Button>
            </div>
          ) : null}
        </div>
        {documentQuery.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("loading")}
          </p>
        ) : documentQuery.isError && !current ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="text-sm">
              {t("loadErrorDescription")}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => documentQuery.refetch()}
            >
              {t("retry")}
            </Button>
          </div>
        ) : draft && current ? (
          <form
            aria-labelledby="athlete-document-title"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && !conflict) {
                setSaveError(null);
                saveMutation.mutate({
                  markdown: draft.markdown,
                  expectedVersion: draft.version,
                });
              }
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(saveError)}>
                <FieldLabel htmlFor="athlete-document">
                  {t("documentLabel")}
                </FieldLabel>
                <FieldDescription id="athlete-document-help">
                  {t("documentHelp", { count: current.maxLength })}
                </FieldDescription>
                <Textarea
                  id="athlete-document"
                  name="markdown"
                  rows={18}
                  maxLength={current.maxLength}
                  className="min-h-80 resize-y bg-card text-base hover:bg-card/90"
                  value={draft.markdown}
                  disabled={busy}
                  aria-describedby="athlete-document-help athlete-document-status"
                  aria-invalid={Boolean(saveError)}
                  onChange={(event) => {
                    setDraft({ ...draft, markdown: event.target.value });
                    setSaveError(null);
                  }}
                />
              </Field>
              <div
                id="athlete-document-status"
                role="status"
                className="text-sm text-destructive"
              >
                {conflict ? t("documentConflict") : saveError}
              </div>
              {conflict ? (
                <div className="flex flex-col items-start gap-3">
                  <h3 className="text-sm font-medium">{t("latestDocument")}</h3>
                  <pre className="w-full min-w-0 whitespace-pre-wrap font-mono text-sm leading-relaxed [overflow-wrap:anywhere]">
                    {current.markdown}
                  </pre>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setDraft({ ...draft, version: current.version });
                      setSaveError(null);
                    }}
                  >
                    {t("reviewedLatest")}
                  </Button>
                </div>
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                    setSaveError(null);
                  }}
                >
                  {t("cancel")}
                </Button>
                <Button type="submit" disabled={busy || conflict}>
                  {saveMutation.isPending ? t("saving") : t("save")}
                </Button>
              </div>
            </FieldGroup>
          </form>
        ) : current?.markdown.trim() ? (
          <article aria-label="athlete.md" className="min-w-0">
            <pre className="whitespace-pre-wrap font-mono text-sm leading-relaxed [overflow-wrap:anywhere]">
              {current.markdown}
            </pre>
          </article>
        ) : (
          <p className="flex min-h-[120px] items-center justify-center p-4 text-center text-body leading-6 text-muted-foreground">
            {t("emptyDescription")}
          </p>
        )}
      </section>

      {current?.markdown.trim() ? (
        <section className="flex flex-col items-start gap-2 px-1">
          <p className="text-sm text-muted-foreground">
            {t("clearDescription")}
          </p>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() => setClearOpen(true)}
          >
            {t("clearAction")}
          </Button>
        </section>
      ) : null}
      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("clearConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("clearConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() =>
                preferenceMutation.mutate({ enabled: false, clear: true })
              }
            >
              {t("clearAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
