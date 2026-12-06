import type { ReactNode } from "react";

/**
 * Emits Cloudflare's `<!--email_off-->` HTML comments around children so
 * Cloudflare Email Address Obfuscation does not rewrite `mailto:` links or
 * support emails into `/cdn-cgi/l/email-protection` (which returns 404 to
 * crawlers and creates site-wide broken internal links).
 */
export function EmailOff({ children }: { children: ReactNode }) {
  return (
    <>
      <span
        hidden
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: "<!--email_off-->" }}
      />
      {children}
      <span
        hidden
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: "<!--/email_off-->" }}
      />
    </>
  );
}
