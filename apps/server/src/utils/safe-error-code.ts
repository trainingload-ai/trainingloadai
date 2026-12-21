/** Only Prisma-style codes are safe here. Error names can contain user input. */
export function formatSafeErrorCode(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error ? error.code : null;
  return typeof code === 'string' && /^P\d{4}$/.test(code) ? code : 'UNKNOWN';
}
