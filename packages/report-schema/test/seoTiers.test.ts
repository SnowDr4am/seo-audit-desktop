import { describe, expect, it } from 'vitest';
import { FINDING_CODES, seoTierOf, type FindingCode, type SeoTier } from '../src/index.js';

const tierOf = (code: string): SeoTier => seoTierOf(code as FindingCode);

describe('SEO tiers', () => {
  it('assigns every finding code a tier between 0 and 10', () => {
    for (const code of FINDING_CODES) {
      const tier = seoTierOf(code);
      expect(tier, code).toBeGreaterThanOrEqual(0);
      expect(tier, code).toBeLessThanOrEqual(10);
    }
  });

  it('orders the foundations before content, trust, hygiene and speed', () => {
    expect(tierOf('TECH.ANALYTICS.NOT_DETECTED')).toBe(0);
    expect(tierOf('TECH.INDEXABILITY.NOINDEX')).toBe(1);
    expect(tierOf('SEARCH.VISIBILITY.NOT_FOUND_IN_CHECKED_SERP')).toBe(1);
    expect(tierOf('SEARCH.INDEX.NOT_INDEXED')).toBe(1);
    expect(tierOf('SEARCH.INDEX.PARTIAL')).toBe(1);
    expect(tierOf('TECH.RENDER.CONTENT_ONLY_IN_DOM')).toBe(2);
    expect(tierOf('TECH.CANONICAL.POINTS_TO_OTHER')).toBe(2);
    expect(tierOf('TECH.CANONICAL.TEMPLATE_COLLAPSED')).toBe(2);
    expect(tierOf('TECH.ARCHITECTURE.DEEP_PAGES')).toBe(3);
    expect(tierOf('TECH.HREFLANG.MISSING_SELF')).toBe(3);
    expect(tierOf('SEARCH.INTENT.SHARED_WITH_SEPARATE_LANDINGS')).toBe(4);
    expect(tierOf('SEARCH.WORDING.SCRIPT_MISMATCH')).toBe(4);
    expect(tierOf('SEARCH.LANDING.NO_DEMAND')).toBe(4);
    expect(tierOf('CONTENT.VOLUME.BELOW_TOP')).toBe(5);
    expect(tierOf('TRUST.SOCIAL_PROOF.NOT_FOUND')).toBe(6);
    expect(tierOf('TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED')).toBe(6);
    expect(tierOf('COMMERCIAL.OFFER_SCHEMA.MISSING')).toBe(7);
    expect(tierOf('GEO.PRODUCT_SCHEMA.MISSING')).toBe(7);
    expect(tierOf('GEO.LLMS_TXT.MISSING')).toBe(7);
    expect(tierOf('SEARCH.BRAND.NOT_IN_TOP')).toBe(8);
    expect(tierOf('TECH.META.TITLE_TOO_LONG')).toBe(9);
    expect(tierOf('TECH.SOCIAL.SHARED_OG_IMAGE')).toBe(9);
    expect(tierOf('TECH.DUPLICATES.TRAILING_SLASH_DUPLICATE')).toBe(9);
    expect(tierOf('PERFORMANCE.CLS.HIGH')).toBe(10);
    expect(tierOf('PERFORMANCE.LCP.SLOW')).toBe(10);
  });
});
