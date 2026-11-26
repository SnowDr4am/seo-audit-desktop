import { z } from 'zod';

/** One `<img>` as the HTML describes it. Nothing here required downloading the file. */
export const imageObservation = z.object({
  src: z.string(),
  alt: z.string().nullable(),
  /** `alt=""` is a deliberate "decorative" marker, which is why it is not "missing". */
  alt_empty: z.boolean(),
  has_width: z.boolean(),
  has_height: z.boolean(),
  loading: z.string().nullable(),
  srcset: z.boolean(),
  external: z.boolean(),
  data_uri: z.boolean(),
});
export type ImageObservation = z.infer<typeof imageObservation>;

export const imageSummary = z.object({
  total: z.number().int().nonnegative(),
  alt_missing: z.number().int().nonnegative(),
  alt_empty: z.number().int().nonnegative(),
  without_dimensions: z.number().int().nonnegative(),
  lazy: z.number().int().nonnegative(),
  external: z.number().int().nonnegative(),
  data_uri: z.number().int().nonnegative(),
  /** Bounded sample kept as evidence; the counts above cover every image on the page. */
  samples: z.array(imageObservation),
  truncated: z.boolean(),
});
export type ImageSummary = z.infer<typeof imageSummary>;

export const emptyImageSummary: ImageSummary = {
  total: 0,
  alt_missing: 0,
  alt_empty: 0,
  without_dimensions: 0,
  lazy: 0,
  external: 0,
  data_uri: 0,
  samples: [],
  truncated: false,
};

export const headingNode = z.object({
  level: z.number().int().min(1).max(6),
  text: z.string(),
  empty: z.boolean(),
});
export type HeadingNode = z.infer<typeof headingNode>;
