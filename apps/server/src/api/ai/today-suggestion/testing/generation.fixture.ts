/** Isolates content policy tests; database coordination has PostgreSQL scenarios. */
export function uncontendedGeneration(prisma: {
  $transaction: (work: (tx: any) => Promise<any>) => Promise<any>;
}) {
  let failures = 0;
  let retryAfter: Date | null = null;
  let fence = 0;
  return {
    contextToken: async () => 'test-context-token',
    claim: async (scope: any) => {
      const now = Date.now();
      if (retryAfter && retryAfter.getTime() > now) {
        return { kind: 'COOLDOWN', retryAt: retryAfter };
      }
      fence += 1;
      return {
        kind: 'ACQUIRED',
        lease: { ...scope, token: `lease-${fence}`, fence },
      };
    },
    bind: async (lease: any, scope: any) => {
      Object.assign(lease, scope);
    },
    publish: (_lease: any, work: (tx: any) => Promise<any>) =>
      prisma.$transaction(work),
    release: async (lease: any) => {
      if (lease?.failure) {
        failures += 1;
        const cooldown =
          failures >= 5
            ? 15 * 60_000
            : [60_000, 120_000, 300_000][Math.min(2, failures - 1)];
        retryAfter = new Date(Date.now() + cooldown);
      } else {
        failures = 0;
        retryAfter = null;
      }
    },
  } as never;
}
