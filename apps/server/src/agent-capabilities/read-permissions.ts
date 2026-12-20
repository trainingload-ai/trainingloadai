export function readPermissions(scopes: readonly string[]) {
  const has = (scope: string) => scopes.includes(scope + ':read');
  return {
    activity: has('activity'),
    training: has('training'),
    plan: has('plan'),
    profile: has('profile'),
    memory: has('memory'),
    health: has('health'),
    delivery: has('plan') && has('profile'),
  };
}
