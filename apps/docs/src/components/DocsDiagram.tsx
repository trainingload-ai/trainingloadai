"use client";

import { useLocale } from "next-intl";
import { ZoomableImage } from "@/components/ZoomableImage";
import { resolveDocsDiagram } from "@/lib/docs-diagram";

type DocsDiagramProps = {
  id: string;
  title: string;
  description?: string;
  imageAlt?: string;
};

/** Theme-aware, zoomable visual diagrams for documentation guides. */
export function DocsDiagram({
  id,
  title,
  description,
  imageAlt,
}: DocsDiagramProps) {
  const locale = useLocale();
  const diagram = resolveDocsDiagram({ id, locale });

  if (!diagram) return null;

  const alt = imageAlt ?? title;

  return (
    <figure className="not-prose my-8" data-docs-diagram={diagram.id}>
      <div className="overflow-hidden rounded-surface bg-card ring-1 ring-border">
        <ZoomableImage
          src={diagram.lightSrc}
          alt={alt}
          width={diagram.width}
          height={diagram.height}
          containerClassName="w-full rounded-surface dark:hidden"
          className="block h-auto w-full rounded-surface"
        />
        <ZoomableImage
          src={diagram.darkSrc}
          alt={alt}
          width={diagram.width}
          height={diagram.height}
          containerClassName="hidden w-full rounded-surface dark:block"
          className="block h-auto w-full rounded-surface"
        />
      </div>
      {description ? (
        <figcaption className="mt-3 text-center text-sm leading-6 text-muted-foreground">
          <p>{description}</p>
        </figcaption>
      ) : null}
    </figure>
  );
}
