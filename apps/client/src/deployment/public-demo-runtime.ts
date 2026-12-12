export function configuredPublicDemoHost() {
  return "";
}

export function isPublicDemoBrowser() {
  return false;
}

export function isPublicDemoRequestHeaders(
  _headers: Pick<Headers, "get">,
): boolean {
  return false;
}
