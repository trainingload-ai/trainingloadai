/** Public edition uses only its own catalog. */
export async function loadDeploymentMessages(
  _locale: string,
  core: Record<string, unknown>,
) {
  return core;
}

export function getDeploymentRouteMessagePaths(
  _group: string,
): readonly string[] {
  return [];
}
