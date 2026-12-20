import type { Prisma, McpMemoryChange } from '@prisma/client';
import { prismaPhysicalTable } from '../prisma-physical-table';
import type { AgentOAuthAccessLockPort } from '../ports/agent-capabilities-extensions.port';

export type ProposalSubject = Pick<
  McpMemoryChange,
  'userId' | 'clientId' | 'authMethod' | 'credentialVersion' | 'tokenId'
>;
export const proposalScopes = ['memory:read', 'memory:propose'];

// Lock consent before the issued token, matching scope reduction and revocation.
// Never resolve a connection by display name, prefix, or latest valid token.
export async function lockProposalAccess(
  tx: Prisma.TransactionClient,
  subject: ProposalSubject,
  requiredScopes: readonly string[],
  settingCategories: readonly string[] = ['ATHLETE_MEMORY', 'AI_DATA_CONSENT'],
  oauthAccessLock?: AgentOAuthAccessLockPort,
) {
  const permits = (scopes: string[]) =>
    requiredScopes.every((scope) => scopes.includes(scope));
  const { userId, clientId, authMethod, credentialVersion, tokenId } = subject;
  const users = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM t_user WHERE id=${userId} AND account_deletion_requested_at IS NULL FOR UPDATE`;
  if (!users.length) return null;
  let label: string;
  let expiresAt: Date | null;
  let scopes: string[];
  if (authMethod === 'personal_access_token') {
    if (clientId !== 'pat:' + tokenId || credentialVersion !== tokenId)
      return null;
    const tokenTable = prismaPhysicalTable(
      'McpAccessToken',
      't_mcp_access_token',
    );
    await tx.$queryRaw`SELECT id FROM ${tokenTable} WHERE user_id=${userId} AND id=${tokenId} FOR SHARE`;
    const pat = await tx.mcpAccessToken.findUnique({
      where: { id: tokenId, userId },
      select: { name: true, expiresAt: true, revokedAt: true, scopes: true },
    });
    if (!pat || pat.revokedAt || !permits(pat.scopes)) return null;
    label = pat.name;
    expiresAt = pat.expiresAt;
    scopes = pat.scopes;
  } else {
    if (!oauthAccessLock) return null;
    const locked = await oauthAccessLock.lockOAuthProposalAccess(
      tx,
      { userId, clientId, credentialVersion, tokenId },
      requiredScopes,
    );
    if (!locked) return null;
    label = locked.label;
    expiresAt = locked.expiresAt;
    scopes = locked.scopes;
  }
  const settings = settingCategories.length
    ? await tx.$queryRaw<
        { id: string; revision: string }[]
      >`SELECT id, xmin::text AS revision FROM t_user_setting WHERE user_id=${userId} AND category::text = ANY(${[...settingCategories]}::text[]) ORDER BY id FOR SHARE`
    : [];
  if (expiresAt && expiresAt <= new Date()) return null;
  return { label, expiresAt, settings, scopes };
}

export async function lockMemoryAccess(
  tx: Prisma.TransactionClient,
  subject: ProposalSubject,
  oauthAccessLock?: AgentOAuthAccessLockPort,
) {
  const access = await lockProposalAccess(
    tx,
    subject,
    proposalScopes,
    ['ATHLETE_MEMORY', 'AI_DATA_CONSENT'],
    oauthAccessLock,
  );
  if (!access) return null;
  return {
    label: access.label,
    expiresAt: access.expiresAt,
    settings: access.settings,
  };
}
