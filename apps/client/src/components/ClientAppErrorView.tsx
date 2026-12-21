"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { McpCopyButton } from "@/components/mcp/McpCopyButton";

type ErrorKind = "not-found" | "server-error";

type ErrorCopy = {
  eyebrow: string;
  title: string;
  description: string;
  primary: string;
  secondary: string;
  reference?: string;
  requestId?: string;
  copy?: string;
  copied?: string;
  copyFailed?: string;
};

type LocaleErrorDictionary = {
  notFound: ErrorCopy;
  serverError: ErrorCopy;
};

const ERROR_COPY_BY_LOCALE: Record<string, LocaleErrorDictionary> = {
  en: {
    notFound: {
      eyebrow: "404 / Page off course",
      title: "This training view is not available",
      description:
        "The link may be outdated, or the workout, plan, or dashboard view no longer exists.",
      primary: "Go to overview",
      secondary: "Back",
    },
    serverError: {
      eyebrow: "500 / Recovery mode",
      title: "Something went wrong",
      description:
        "Something failed while loading this view. Your data is still safe, and a retry usually gets you moving again.",
      primary: "Try again",
      secondary: "Go to overview",
      reference: "Error reference",
      requestId: "Request ID",
      copy: "Copy",
      copied: "Copied",
      copyFailed: "Copy failed",
    },
  },
  zh: {
    notFound: {
      eyebrow: "404 / 路线偏离",
      title: "这个训练页面暂时不可用",
      description:
        "链接可能已经过期，或对应的活动、计划、数据视图已经不存在。",
      primary: "回到概覽",
      secondary: "返回上一页",
    },
    serverError: {
      eyebrow: "500 / 恢复模式",
      title: "页面加载失败",
      description:
        "加载这个页面时出现了异常。你的数据仍然安全，通常重试一次就能继续。",
      primary: "重试",
      secondary: "回到概览",
      reference: "错误参考",
      requestId: "请求 ID",
      copy: "复制",
      copied: "已复制",
      copyFailed: "复制失败",
    },
  },
  "zh-hant": {
    notFound: {
      eyebrow: "404 / 頁面偏航",
      title: "這個訓練頁面暫時不可用",
      description:
        "連結可能已經過期，或對應的活動、計畫、資料檢視已經不存在。",
      primary: "回到概覽",
      secondary: "返回上一頁",
    },
    serverError: {
      eyebrow: "500 / 恢復模式",
      title: "頁面載入失敗",
      description:
        "載入這個頁面時出現了異常。你的資料仍然安全，通常重試一次就能繼續。",
      primary: "重試",
      secondary: "回到概覽",
      reference: "錯誤參考",
      requestId: "請求 ID",
      copy: "複製",
      copied: "已複製",
      copyFailed: "複製失敗",
    },
  },
  ja: {
    notFound: {
      eyebrow: "404 / ページが見つかりません",
      title: "このトレーニング画面は利用できません",
      description:
        "リンクが古いか、該当するアクティビティ、プラン、ダッシュボード表示が存在しない可能性があります。",
      primary: "概要へ",
      secondary: "戻る",
    },
    serverError: {
      eyebrow: "500 / リカバリーモード",
      title: "問題が発生しました",
      description:
        "この画面の読み込み中にエラーが発生しました。データは安全です。通常、再試行で解決します。",
      primary: "再試行",
      secondary: "概要へ",
      reference: "エラー参照",
      requestId: "リクエスト ID",
      copy: "コピー",
      copied: "コピーしました",
      copyFailed: "コピーに失敗しました",
    },
  },
  ko: {
    notFound: {
      eyebrow: "404 / 페이지 없음",
      title: "이 훈련 화면을 사용할 수 없습니다",
      description:
        "링크가 만료되었거나 해당 활동, 계획, 대시보드 보기가 더 이상 존재하지 않을 수 있습니다.",
      primary: "개요로 이동",
      secondary: "뒤로",
    },
    serverError: {
      eyebrow: "500 / 복구 모드",
      title: "문제가 발생했습니다",
      description:
        "이 화면을 불러오는 중 오류가 발생했습니다. 데이터는 안전하며, 다시 시도하면 대부분 해결됩니다.",
      primary: "다시 시도",
      secondary: "개요로 이동",
      reference: "오류 참조",
      requestId: "요청 ID",
      copy: "복사",
      copied: "복사됨",
      copyFailed: "복사에 실패했습니다",
    },
  },
  de: {
    notFound: {
      eyebrow: "404 / Seite nicht gefunden",
      title: "Diese Trainingsansicht ist nicht verfügbar",
      description:
        "Der Link ist möglicherweise veraltet, oder die Aktivität, der Plan oder die Dashboard-Ansicht existiert nicht mehr.",
      primary: "Zur Übersicht",
      secondary: "Zurück",
    },
    serverError: {
      eyebrow: "500 / Wiederherstellungsmodus",
      title: "Etwas ist schiefgelaufen",
      description:
        "Beim Laden dieser Ansicht ist ein Fehler aufgetreten. Ihre Daten sind weiterhin sicher – ein erneuter Versuch hilft meistens.",
      primary: "Erneut versuchen",
      secondary: "Zur Übersicht",
      reference: "Fehlerreferenz",
      requestId: "Anfrage-ID",
      copy: "Kopieren",
      copied: "Kopiert",
      copyFailed: "Kopieren fehlgeschlagen",
    },
  },
  fr: {
    notFound: {
      eyebrow: "404 / Page introuvable",
      title: "Cette vue d'entraînement n'est pas disponible",
      description:
        "Le lien est peut-être obsolète, ou l'activité, le plan ou la vue du tableau de bord n'existe plus.",
      primary: "Aller à l'aperçu",
      secondary: "Retour",
    },
    serverError: {
      eyebrow: "500 / Mode récupération",
      title: "Une erreur s'est produite",
      description:
        "Une erreur s'est produite lors du chargement de cette vue. Vos données sont toujours en sécurité — un nouvel essai suffit généralement.",
      primary: "Réessayer",
      secondary: "Aller à l'aperçu",
      reference: "Référence d'erreur",
      requestId: "ID de requête",
      copy: "Copier",
      copied: "Copié",
      copyFailed: "Échec de la copie",
    },
  },
  es: {
    notFound: {
      eyebrow: "404 / Página no encontrada",
      title: "Esta vista de entrenamiento no está disponible",
      description:
        "El enlace puede estar desactualizado, o la actividad, el plan o la vista del panel ya no existen.",
      primary: "Ir al resumen",
      secondary: "Atrás",
    },
    serverError: {
      eyebrow: "500 / Modo recuperación",
      title: "Algo salió mal",
      description:
        "Algo falló al cargar esta vista. Tus datos siguen seguros y, por lo general, un reintento lo soluciona.",
      primary: "Reintentar",
      secondary: "Ir al resumen",
      reference: "Referencia del error",
      requestId: "ID de solicitud",
      copy: "Copiar",
      copied: "Copiado",
      copyFailed: "No se pudo copiar",
    },
  },
  it: {
    notFound: {
      eyebrow: "404 / Pagina non trovata",
      title: "Questa vista di allenamento non è disponibile",
      description:
        "Il link potrebbe essere obsoleto, oppure l'attività, il piano o la vista della dashboard non esiste più.",
      primary: "Vai alla panoramica",
      secondary: "Indietro",
    },
    serverError: {
      eyebrow: "500 / Modalità recupero",
      title: "Qualcosa è andato storto",
      description:
        "Si è verificato un errore durante il caricamento di questa vista. I tuoi dati sono al sicuro e di solito basta riprovare.",
      primary: "Riprova",
      secondary: "Vai alla panoramica",
      reference: "Riferimento errore",
      requestId: "ID richiesta",
      copy: "Copia",
      copied: "Copiato",
      copyFailed: "Copia non riuscita",
    },
  },
  "pt-BR": {
    notFound: {
      eyebrow: "404 / Página não encontrada",
      title: "Esta visualização de treino não está disponível",
      description:
        "O link pode estar desatualizado, ou a atividade, o plano ou a visualização do painel não existe mais.",
      primary: "Ir para a visão geral",
      secondary: "Voltar",
    },
    serverError: {
      eyebrow: "500 / Modo de recuperação",
      title: "Algo deu errado",
      description:
        "Algo falhou ao carregar esta visualização. Seus dados continuam seguros e, geralmente, uma nova tentativa resolve.",
      primary: "Tentar novamente",
      secondary: "Ir para a visão geral",
      reference: "Referência do erro",
      requestId: "ID da solicitação",
      copy: "Copiar",
      copied: "Copiado",
      copyFailed: "Falha ao copiar",
    },
  },
};

export function resolveFallbackErrorLocale(
  pathname: string | null | undefined,
  explicitLocale?: string,
): { locale: string; homeHref: string } {
  if (explicitLocale && explicitLocale in ERROR_COPY_BY_LOCALE) {
    return { locale: explicitLocale, homeHref: `/${explicitLocale}` };
  }
  const firstSegment = pathname?.split("/")[1];
  if (firstSegment && firstSegment in ERROR_COPY_BY_LOCALE) {
    return { locale: firstSegment, homeHref: `/${firstSegment}` };
  }
  return { locale: "en", homeHref: "/" };
}

const primaryActionClass =
  "inline-flex h-8 items-center justify-center rounded-control bg-primary px-3 text-body font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const secondaryActionClass =
  "inline-flex h-8 items-center justify-center rounded-control bg-secondary px-3 text-body font-medium text-secondary-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function FallbackErrorSurface({
  kind,
  digest,
  requestId,
  onRetry,
  locale: explicitLocale,
}: {
  kind: ErrorKind;
  digest?: string;
  requestId?: string;
  onRetry?: () => void;
  locale?: string;
}) {
  const pathname = usePathname();
  const { locale, homeHref } = resolveFallbackErrorLocale(
    pathname,
    explicitLocale,
  );
  const dictionary = ERROR_COPY_BY_LOCALE[locale] ?? ERROR_COPY_BY_LOCALE.en;
  const isNotFound = kind === "not-found";
  const copy = isNotFound ? dictionary.notFound : dictionary.serverError;

  const handleBack = () => {
    if (typeof window === "undefined") return;
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    window.location.assign(homeHref);
  };

  return (
    <main className="flex min-h-screen w-full items-center bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-7xl items-center px-4 py-8 sm:px-6 lg:px-8">
        <section className="max-w-3xl py-6">
          <div className="mb-5 inline-flex items-center rounded-badge bg-brand-soft px-3 py-1 text-caption font-semibold uppercase text-brand-text">
            {copy.eyebrow}
          </div>
          <h1 className="max-w-2xl text-4xl font-semibold leading-tight text-foreground sm:text-5xl">
            {copy.title}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
            {copy.description}
          </p>

          <div className="mt-7 flex flex-col items-start gap-2 sm:flex-row sm:items-center">
            {isNotFound ? (
              <>
                <Link href={homeHref} className={primaryActionClass}>
                  {copy.primary}
                </Link>
                <button
                  type="button"
                  className={secondaryActionClass}
                  onClick={handleBack}
                >
                  {copy.secondary}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={primaryActionClass}
                  onClick={onRetry}
                >
                  {copy.primary}
                </button>
                <Link href={homeHref} className={secondaryActionClass}>
                  {copy.secondary}
                </Link>
              </>
            )}
          </div>

          {!isNotFound && (requestId || digest) ? (
            <div className="mt-6 max-w-xl space-y-2 rounded-surface bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-mobile-caption pc:text-xs font-medium text-muted-foreground">
                  {requestId ? copy.requestId ?? "Request ID" : copy.reference}
                </div>
                <McpCopyButton
                  value={(requestId || digest)!}
                  label={copy.copy ?? "Copy"}
                  copiedLabel={copy.copied ?? "Copied"}
                  failedLabel={copy.copyFailed ?? "Copy failed"}
                  size="xs"
                  variant="ghost"
                />
              </div>
              <div className="break-all font-mono text-mobile-caption pc:text-xs text-foreground">
                {requestId || digest}
              </div>
              {digest && requestId && digest !== requestId ? (
                <div className="pt-1 text-mobile-caption pc:text-xs text-muted-foreground">
                  <span>{copy.reference}: </span>
                  <span className="break-all font-mono text-foreground/80">
                    {digest}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}

export function ClientNotFoundView({ locale }: { locale?: string } = {}) {
  return <FallbackErrorSurface kind="not-found" locale={locale} />;
}

export function ClientErrorView({
  error,
  reset,
  locale,
  requestId,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  locale?: string;
  requestId?: string;
}) {
  return (
    <FallbackErrorSurface
      kind="server-error"
      digest={error.digest}
      requestId={requestId}
      onRetry={reset}
      locale={locale}
    />
  );
}
