export const PRODUCT_SCREENSHOT_SEARCH = "?v=20261214b";

/** @param {string} path */
export function productScreenshotUrl(path) {
  return `${path}${PRODUCT_SCREENSHOT_SEARCH}`;
}
