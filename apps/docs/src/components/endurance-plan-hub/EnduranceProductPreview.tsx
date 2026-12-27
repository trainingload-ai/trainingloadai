"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Maximize2, X } from "lucide-react";
import { DocsScreenshotVisual } from "@/components/DocsScreenshotVisual";
import {
  buildLocalizedProductMedia,
  type LocalizedProductSurface,
} from "@/components/endurance-hub/EnduranceHubPrimitives";
import { getSurfaceAddress, type HubUiMicroCopy } from "./sport-profile";
import styles from "./endurance-plan-hub.module.css";

export function EnduranceProductPreview({
  lang,
  surfaces,
  webLabel,
  mobileLabel,
  ui,
}: {
  lang: string;
  surfaces: readonly LocalizedProductSurface[];
  webLabel: string;
  mobileLabel: string;
  ui: HubUiMicroCopy;
}) {
  const baseId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const [modalMode, setModalMode] = useState<"mobile" | "web">("web");
  const [modalOpen, setModalOpen] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);

  const safeIndex =
    surfaces.length > 0 ? Math.min(activeIndex, surfaces.length - 1) : 0;
  const activeSurface = surfaces[safeIndex];

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    panelRefs.current.forEach((node, index) => {
      if (!node) return;
      const handleBeforeMatch = () => setActiveIndex(index);
      node.addEventListener("beforematch", handleBeforeMatch);
      cleanups.push(() =>
        node.removeEventListener("beforematch", handleBeforeMatch),
      );
    });
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [surfaces.length]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      setModalOpen(false);
    };
    dialog.addEventListener("close", handleClose);

    // Fallback outside-click light-dismiss for browsers without native closedby="any" (Safari).
    const supportsClosedBy =
      typeof HTMLDialogElement !== "undefined" &&
      "closedBy" in HTMLDialogElement.prototype;
    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutsideRef.current = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutsideRef.current && isOutside(event) && dialog.open) {
        dialog.close();
      }
      pressedOutsideRef.current = false;
    };

    if (!supportsClosedBy) {
      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      if (!supportsClosedBy) {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      }
    };
  }, []);

  if (surfaces.length === 0) return null;

  const selectSurface = (index: number, moveFocus = false) => {
    setActiveIndex(index);
    const tab = tabRefs.current[index];
    if (tab) {
      if (moveFocus) tab.focus();
      if (typeof tab.scrollIntoView === "function") {
        tab.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
  };

  const onTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const last = surfaces.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;

    if (next !== null) {
      event.preventDefault();
      selectSurface(next, true);
    }
  };

  const openModal = (initialMode: "mobile" | "web" = "web") => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    setModalMode(initialMode);
    setModalOpen(true);
    if (!dialog.open && typeof dialog.showModal === "function") {
      dialog.showModal();
    }
  };

  const closeModal = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    } else {
      setModalOpen(false);
    }
  };

  const activeMedia = buildLocalizedProductMedia(activeSurface, lang);
  const activeAlt = `Trainingload.ai — ${ui.surfaceLabels[activeSurface]}`;
  const dialogTitleId = `${baseId}-preview-dialog-title`;

  return (
    <div className={styles.productPreviewWrap} data-product-preview="true">
      <div>
        <div
          role="tablist"
          aria-label={ui.productTabsAria}
          className={styles.surfaceTabList}
        >
          {surfaces.map((surface, index) => {
            const isSelected = index === safeIndex;
            return (
              <button
                key={surface}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`${baseId}-surface-tab-${surface}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                className={styles.surfaceTab}
                onClick={() => selectSurface(index)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {ui.surfaceLabels[surface]}
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.panelHost}>
        {surfaces.map((surface, index) => {
          const isSelected = index === safeIndex;
          const surfaceAlt = `Trainingload.ai — ${ui.surfaceLabels[surface]}`;
          const media = buildLocalizedProductMedia(surface, lang);
          const address = getSurfaceAddress(surface);

          return (
            <div
              key={surface}
              ref={(el) => {
                panelRefs.current[index] = el;
              }}
              role="tabpanel"
              id={`${baseId}-surface-panel-${surface}`}
              aria-labelledby={`${baseId}-surface-tab-${surface}`}
              tabIndex={isSelected ? 0 : undefined}
              {...(!isSelected
                ? ({ hidden: "until-found" } as Record<string, string>)
                : {})}
              className={styles.panelSlot}
            >
              {/* Desktop (>= 768px): paired Web + Mobile stage */}
              <div className={`${styles.stageFrame} ${styles.desktopStage}`}>
                <DocsScreenshotVisual
                  desktop={media.desktop}
                  mobile={media.mobile}
                  address={address}
                  imageAlt={surfaceAlt}
                  webLabel={webLabel}
                  mobileLabel={mobileLabel}
                  preload={false}
                  imageWidth={960}
                />
              </div>

              {/* Mobile (< 768px): legible mobile-first phone preview + tap-to-zoom full view */}
              <div className={styles.mobileStage} data-mobile-preview="true">
                <div className={styles.mobilePhoneWrap}>
                  <button
                    type="button"
                    className={styles.mobilePhoneTrigger}
                    aria-label={`${ui.zoomPreviewLabel}: ${surfaceAlt}`}
                    onClick={() => openModal("mobile")}
                  >
                    <div className={styles.stageFrame}>
                      <DocsScreenshotVisual
                        mobile={media.mobile}
                        address={address}
                        imageAlt={surfaceAlt}
                        webLabel={webLabel}
                        mobileLabel={mobileLabel}
                        preload={false}
                        imageWidth={420}
                      />
                    </div>
                  </button>
                </div>
                <div className={styles.mobilePreviewActions}>
                  <button
                    type="button"
                    className={styles.zoomButton}
                    data-preview-zoom-btn="true"
                    onClick={() => openModal("web")}
                  >
                    <Maximize2
                      className="size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {ui.zoomPreviewLabel} · {webLabel}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Native top-layer modal dialog per modern-web-guidance `dialog` */}
      <dialog
        ref={dialogRef}
        aria-labelledby={dialogTitleId}
        {...({ closedby: "any" } as Record<string, string>)}
        className={styles.previewDialog}
      >
        {modalOpen ? (
          <div className={styles.previewDialogBody}>
            <div className={styles.previewDialogHeader}>
              <h2 id={dialogTitleId} className={styles.previewDialogTitle}>
                {activeAlt}
              </h2>
              <div className={styles.previewDialogControls}>
                <div className={styles.previewModeSwitch}>
                  <button
                    type="button"
                    aria-pressed={modalMode === "mobile"}
                    data-active={modalMode === "mobile" ? "true" : undefined}
                    className={styles.previewModeBtn}
                    onClick={() => setModalMode("mobile")}
                  >
                    {mobileLabel}
                  </button>
                  <button
                    type="button"
                    aria-pressed={modalMode === "web"}
                    data-active={modalMode === "web" ? "true" : undefined}
                    className={styles.previewModeBtn}
                    onClick={() => setModalMode("web")}
                  >
                    {webLabel}
                  </button>
                </div>
                <button
                  type="button"
                  autoFocus
                  aria-label={ui.closePreviewLabel}
                  className={styles.previewCloseBtn}
                  onClick={closeModal}
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className={styles.previewDialogScroll}>
              {modalMode === "web" ? (
                <div className={styles.previewDialogWebFrame}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeMedia.desktop.imageSrc}
                    alt={`${activeAlt} — ${webLabel}`}
                    width={activeMedia.desktop.width}
                    height={activeMedia.desktop.height}
                    decoding="sync"
                    className="block h-auto w-full rounded-card dark:hidden"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      activeMedia.desktop.darkImageSrc ??
                      activeMedia.desktop.imageSrc
                    }
                    alt={`${activeAlt} — ${webLabel}`}
                    width={activeMedia.desktop.width}
                    height={activeMedia.desktop.height}
                    decoding="sync"
                    className="hidden h-auto w-full rounded-card dark:block"
                  />
                </div>
              ) : (
                <div className={styles.previewDialogPhoneFrame}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeMedia.mobile.imageSrc}
                    alt={`${activeAlt} — ${mobileLabel}`}
                    width={activeMedia.mobile.width}
                    height={activeMedia.mobile.height}
                    decoding="sync"
                    className="block h-auto w-full rounded-surface dark:hidden"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      activeMedia.mobile.darkImageSrc ??
                      activeMedia.mobile.imageSrc
                    }
                    alt={`${activeAlt} — ${mobileLabel}`}
                    width={activeMedia.mobile.width}
                    height={activeMedia.mobile.height}
                    decoding="sync"
                    className="hidden h-auto w-full rounded-surface dark:block"
                  />
                </div>
              )}
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
