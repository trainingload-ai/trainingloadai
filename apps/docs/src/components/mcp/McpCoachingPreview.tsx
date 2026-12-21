"use client";

import {
  useId,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from "react";
import Image from "next/image";
import { ArrowLeftRight, Check, RotateCcw } from "lucide-react";
import { PlanIcon } from "@/components/icons/client-icons";
import type messages from "@trainingloadai/messages/docs/en.json";
import type { McpClientPageConfig } from "@/lib/mcp-client-pages";
import type { McpDiagramSourceId } from "@/lib/mcp-landing";
import {
  McpClientBrandGlyph,
  McpClientIconStrip,
  McpSourceBrandIcon,
} from "./McpBrandIcons";
import { McpCopyAction } from "./McpCopyAction";
import styles from "./mcp-client-page.module.css";

type Demo = typeof messages.mcpClientPages.common.demo;

function ChangePreview({
  copy,
  scene,
  confirmLabel,
}: {
  copy: Demo;
  scene: Demo["scenes"][number];
  confirmLabel?: string;
}) {
  const [choice, setChoice] = useState<"pending" | "confirmed" | "skipped">(
    "pending",
  );
  const confirm = useRef<HTMLButtonElement>(null);
  const pending = choice === "pending";
  const Icon = choice === "confirmed" ? Check : PlanIcon;
  return (
    <div className={styles.change}>
      <div role="status">
        <Icon size={16} aria-hidden="true" />
        {copy.pending} ·{" "}
        {pending
          ? scene.change
          : choice === "confirmed"
            ? scene.done
            : copy.skipped}
      </div>
      <div className="flex items-center justify-end gap-4">
        {pending && (
          <button
            type="button"
            onClick={() => {
              confirm.current?.focus({ preventScroll: true });
              setChoice("skipped");
            }}
          >
            {copy.skip}
          </button>
        )}
        <button
          type="button"
          ref={confirm}
          className={styles.confirm}
          onClick={() => setChoice(pending ? "confirmed" : "pending")}
        >
          {!pending && <RotateCcw size={13} aria-hidden="true" />}
          {pending ? (confirmLabel ?? copy.confirm) : copy.reset}
        </button>
      </div>
    </div>
  );
}

export function McpCoachingPreview({
  copy,
  client,
  icon,
  sourceIconId,
  sourceLabel,
  sourceSublabel,
  confirmLabel,
  replies,
  scenes,
  visuals,
}: {
  copy: Demo;
  client: string;
  icon: McpClientPageConfig["iconId"];
  sourceIconId?: McpDiagramSourceId;
  sourceLabel?: string;
  sourceSublabel?: string;
  confirmLabel?: string;
  replies: string[];
  scenes?: Demo["scenes"];
  visuals: ReactNode[];
}) {
  const id = useId();
  const [active, setActive] = useState(0);
  const activeScenes = scenes ?? copy.scenes;
  const count = activeScenes.length;
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next;
    switch (event.key) {
      case "ArrowLeft":
        next = (index + count - 1) % count;
        break;
      case "ArrowRight":
        next = (index + 1) % count;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setActive(next);
    document.getElementById(id + "-tab-" + next)?.focus();
  }
  return (
    <div className={styles.canvas}>
      <div className={styles.toolbar}>
        <div className={styles.bridge}>
          {sourceIconId ? (
            <>
              <McpSourceBrandIcon id={sourceIconId} className="size-6" />
              <div>
                {sourceLabel}
                <small>{sourceSublabel}</small>
              </div>
            </>
          ) : (
            <>
              <Image
                src="/LOGO.png"
                width={22}
                height={22}
                alt=""
                className="rounded-md"
              />
              <div>
                {copy.product}<small>{copy.sources}</small>
              </div>
            </>
          )}
          <ArrowLeftRight
            className="mx-2 text-muted-foreground"
            size={16}
            aria-hidden="true"
          />
          {sourceIconId ? (
            <McpClientIconStrip overlap />
          ) : (
            <McpClientBrandGlyph id={icon} className="size-5" />
          )}
          {client}
        </div>
        <div className={styles.tabs} role="tablist" aria-label={copy.tabs}>
          {activeScenes.map(({ label }, i) => (
            <button
              key={label}
              type="button"
              role="tab"
              id={id + "-tab-" + i}
              aria-selected={active === i}
              aria-controls={id + "-scene-" + i}
              tabIndex={active === i ? 0 : -1}
              onKeyDown={(event) => navigate(event, i)}
              onClick={() => setActive(i)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {activeScenes.map((scene, i) => (
        <div
          key={scene.label}
          role="tabpanel"
          hidden={active !== i}
          className={styles.panel}
          id={id + "-scene-" + i}
          aria-labelledby={id + "-tab-" + i}
        >
          <div className={styles.turn}>
            <div className="flex items-center justify-between">
              <strong>{copy.you}</strong>
              <McpCopyAction
                variant="ghost"
                copyLabel={copy.copy}
                copiedLabel={copy.copied}
                failedLabel={copy.copyFailed}
                value={scene.question}
              />
            </div>
            <p>{scene.question}</p>
            <strong className="mt-5 flex items-center gap-2">
              <McpClientBrandGlyph id={icon} className="size-4" />
              {client}
            </strong>
            <p>{replies[i]}</p>
            <ChangePreview
              copy={copy}
              scene={scene}
              confirmLabel={confirmLabel}
            />
          </div>
          <div className={styles.telemetry}>{visuals[i]}</div>
        </div>
      ))}
    </div>
  );
}
