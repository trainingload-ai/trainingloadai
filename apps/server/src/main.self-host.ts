import { loadSelfHostDotEnvFiles } from './bootstrap/desktop-runtime-env';

loadSelfHostDotEnvFiles({ moduleDir: __dirname });

import {
  installBootstrapLoggerOverride,
  startApplication,
} from './bootstrap/bootstrap-application';
import { assertDeploymentEdition } from './bootstrap/deployment-edition';

void (async () => {
  installBootstrapLoggerOverride();
  assertDeploymentEdition('self-host');
  const { SelfHostAppModule } = await import('./self-host-app.module');
  await startApplication(SelfHostAppModule);
})().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
