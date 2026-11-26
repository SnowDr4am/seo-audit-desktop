import type { PageRecord, SocialReport } from '@scanner/report-schema';

export type SocialInput = {
  pages: PageRecord[];
  normalize: (href: string, base: string) => string | null;
};

const SHARED_IMAGE_MIN = 3;
const SAMPLE = 5;

/**
 * Open Graph completeness (CP2 § 8). Nothing here says a repeated OG image is wrong: the
 * report states how widely one image is reused and leaves the judgement to the reader.
 */
export function analyzeSocial(input: SocialInput): SocialReport {
  const pages = input.pages.filter(
    (page) =>
      page.raw !== null &&
      page.error_code === null &&
      page.http_status >= 200 &&
      page.http_status < 300,
  );

  const report: SocialReport = {
    pages_checked: pages.length,
    og_title_missing: 0,
    og_description_missing: 0,
    og_image_missing: 0,
    og_url_missing: 0,
    og_url_mismatch: 0,
    twitter_card_missing: 0,
    shared_og_images: [],
  };

  const byImage = new Map<string, string[]>();

  for (const page of pages) {
    const social = page.raw!.social;
    if (social.og_title === null || social.og_title === '') report.og_title_missing += 1;
    if (social.og_description === null || social.og_description === '') {
      report.og_description_missing += 1;
    }
    if (social.og_image === null || social.og_image === '') report.og_image_missing += 1;
    else {
      const resolved = input.normalize(social.og_image, page.final_url) ?? social.og_image;
      const bucket = byImage.get(resolved);
      if (bucket === undefined) byImage.set(resolved, [page.normalized_url]);
      else bucket.push(page.normalized_url);
    }
    if (social.og_url === null || social.og_url === '') report.og_url_missing += 1;
    else {
      const resolved = input.normalize(social.og_url, page.final_url);
      const reference = page.canonical.resolved ?? page.normalized_url;
      if (resolved !== null && resolved !== reference) report.og_url_mismatch += 1;
    }
    if (social.twitter_card === null || social.twitter_card === '') {
      report.twitter_card_missing += 1;
    }
  }

  report.shared_og_images = [...byImage.entries()]
    .filter(([, urls]) => urls.length >= SHARED_IMAGE_MIN)
    .map(([image, urls]) => ({
      image,
      count: urls.length,
      urls: [...urls].sort().slice(0, SAMPLE),
    }))
    .sort((a, b) => b.count - a.count || (a.image < b.image ? -1 : 1));

  return report;
}
