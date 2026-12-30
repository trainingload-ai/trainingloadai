import type { HomeWidgetItem, HomeWorkbenchSection } from "@shared/home-workbench";

export type WidgetDrop = {
  sectionId: string;
  anchor?: string;
  edge: "before" | "after";
};

export function widgetPickerSignature(widget: {
  type: string;
  metricKey?: string;
  sportType?: string;
}): string {
  return `${widget.type}:${widget.metricKey ?? ""}:${widget.sportType ?? "all"}`;
}

export function acceptsHomeWidget(section: HomeWorkbenchSection, item: HomeWidgetItem) {
  return !section.lockedPreset && item.type !== "preset_weekly_load" &&
    !section.widgets.some(other =>
      other.id !== item.id && widgetPickerSignature(other) === widgetPickerSignature(item),
    );
}

// Only the current column is in scope. Resolve the anchor against the latest
// draft so a removed destination cannot turn into a drop at the wrong index.
export function moveHomeWidget(
  sections: HomeWorkbenchSection[],
  id: string,
  drop: WidgetDrop,
): HomeWorkbenchSection[] {
  const from = sections.find(s => s.widgets.some(w => w.id === id));
  const to = sections.find(s => s.id === drop.sectionId);
  const item = from?.widgets.find(w => w.id === id);
  if (!from || from.lockedPreset || !to || !item || !acceptsHomeWidget(to, item)) return sections;
  const remaining = from.widgets.filter(w => w !== item);
  const target = from === to ? remaining : [...to.widgets];
  const anchor = target.findIndex(w => w.id === drop.anchor);
  if (anchor < 0 && (drop.anchor !== undefined || to.widgets.length > 0)) return sections;
  const insert = anchor < 0 ? 0 : anchor + Number(drop.edge === "after");
  if (from === to && from.widgets.indexOf(item) === insert) return sections;
  target.splice(insert, 0, item);
  return sections.map(section => {
    if (section === to) return { ...section, widgets: target };
    if (section === from) return { ...section, widgets: remaining };
    return section;
  });
}
