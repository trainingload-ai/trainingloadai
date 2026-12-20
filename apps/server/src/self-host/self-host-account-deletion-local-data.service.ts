import { Injectable } from '@nestjs/common';

import type { AccountDeletionLocalData } from '@/account-lifecycle/account-deletion-local-data.port';
import { SelfHostBootstrapService } from './self-host-bootstrap.service';

@Injectable()
export class SelfHostAccountDeletionLocalDataService
  implements AccountDeletionLocalData
{
  constructor(private readonly bootstrap: SelfHostBootstrapService) {}

  async revokeLocalCredentials(
    args: Parameters<AccountDeletionLocalData['revokeLocalCredentials']>[0],
  ) {
    await args.tx.mcpAccessToken.updateMany({
      where: { userId: args.userId, revokedAt: null },
      data: { revokedAt: args.requestedAt },
    });
  }

  async beforeUserDeletion(
    args: Parameters<AccountDeletionLocalData['beforeUserDeletion']>[0],
  ) {
    await this.bootstrap.resetForLocalOwnerDeletion(args.tx, args.userId);
  }
}
