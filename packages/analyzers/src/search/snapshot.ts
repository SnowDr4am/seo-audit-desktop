import type { PageRecord } from '@scanner/report-schema';

/**
 * The snapshot the semantic layer reads. The raw HTML every time it names the page, the rendered
 * one only when the raw carries neither a Title nor an H1: which few pages the render sample
 * managed to load differs between two runs of one site, and reading whichever snapshot happened
 * to exist moved landings and topics between runs over identical content.
 */
export function stableSnapshotOf(page: PageRecord): PageRecord['raw'] {
  const raw = page.raw;
  if (raw !== null && ((raw.title ?? '').trim() !== '' || (raw.h1 ?? '').trim() !== '')) {
    return raw;
  }
  return page.rendered ?? raw;
}
