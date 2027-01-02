export const PRODUCT_SCREENSHOT_SEARCH = "?v=20270102";

/** @param {string} path */
export function productScreenshotUrl(path) {
  return `${path}${PRODUCT_SCREENSHOT_SEARCH}`;
}
