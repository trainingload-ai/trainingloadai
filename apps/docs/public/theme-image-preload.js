// Kept in sync with ThemedImage inline preload for legacy cached HTML references.
(() => {
  const script = document.currentScript;
  if (!script) return;
  let theme;
  try {
    theme = localStorage.getItem("theme");
  } catch {
    // Storage can be unavailable in restricted browsing contexts.
  }
  const dark =
    theme === "dark" ||
    (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const mobile = matchMedia("(max-width: 639px)").matches;
  const source =
    script.dataset[
      `${mobile ? "mobile" : "desktop"}${dark ? "Dark" : "Light"}`
    ];
  if (!source) return;
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  const priority = script.dataset.fetchPriority || "high";
  if (priority === "high" || priority === "low") {
    link.fetchPriority = priority;
  }
  link.imageSrcset = source;
  const sizes = script.dataset[`${mobile ? "mobile" : "desktop"}Sizes`];
  if (sizes) {
    link.imageSizes = sizes;
  }
  link.href = source.split(",")[0].trim().split(/\s+/)[0];
  document.head.append(link);
})();
