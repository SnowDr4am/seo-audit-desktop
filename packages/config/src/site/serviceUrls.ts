/**
 * Addresses a site does not want found in search: sign-in, the account, the working screen of
 * the product, a query-string state of another page. A structure, wording or hygiene finding on
 * them asks for work that changes nothing in search, and on a SaaS site they are exactly where
 * such findings pile up (`/studio?tab=animation` without a self hreflang). Indexing and
 * rendering findings still see them: a login page that answers 500 is a real defect.
 */
export const serviceUrlPolicy = {
  segment:
    /^(login|signin|sign-in|signup|sign-up|register|auth|logout|account|profile|password|reset|cart|checkout|basket|dashboard|studio|admin|cabinet|lk)$/i,
  /** SEO levels (`SEO_TIERS`) whose findings leave service addresses out. */
  minTier: 3,
};
