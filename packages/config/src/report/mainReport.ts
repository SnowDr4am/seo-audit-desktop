/**
 * Limits of the readable half of the report — what fits before «Приложение» and still reads
 * like a letter from a specialist rather than an export of everything the audit measured.
 */
export type MainReportPolicy = {
  /** Findings printed as full cards; the rest are listed in the appendix. */
  mainFindings: number;
  /** Numbered first steps, all taken from «Сейчас». */
  nextSteps: number;
  /** Demand directions in the table, largest first. */
  directions: number;
  /** Checked queries shown with the site's place. */
  positionRows: number;
  /** Result-page places counted in «кто занимает топ». */
  topPlaces: number;
  comparisonCompetitors: number;
  /**
   * Two confirmed clusters whose head counts differ by less than this share are one Wordstat
   * phrase counted twice, and are shown and summed once.
   */
  sameDemandTolerance: number;
  /** Below this share of the Top median a landing's text volume counts as a gap. */
  volumeGapRatio: number;
  /** «Оформление» at or above this reads as «собран аккуратно». */
  buildHigh: number;
  /** «Содержание и видимость» at or below this reads as «поиску почти не виден». */
  visibilityLow: number;
  /** The own site in this many first places of its brand query counts as found by name. */
  brandTop: number;
  youngDomainDays: number;
  foundations: number;
  maxQuestions: number;
  /** Example addresses printed in a finding's fact line. */
  factPaths: number;
  factLength: number;
  /** A printed address longer than this is cut: past it a path stops helping anyone find it. */
  pathLength: number;
  overlapExamples: number;
  /**
   * «Проверьте сами»: a question is asked only when one of its finding codes is in the audit,
   * so the reader is never sent to look for a problem the audit did not find.
   */
  checkQuestions: readonly { key: string; codes: readonly string[] }[];
};

export const mainReportPolicy: MainReportPolicy = {
  mainFindings: 15,
  nextSteps: 7,
  directions: 12,
  positionRows: 5,
  topPlaces: 10,
  comparisonCompetitors: 3,
  sameDemandTolerance: 0.005,
  volumeGapRatio: 0.75,
  buildHigh: 80,
  visibilityLow: 30,
  brandTop: 3,
  youngDomainDays: 180,
  foundations: 5,
  maxQuestions: 5,
  factPaths: 3,
  factLength: 220,
  pathLength: 70,
  overlapExamples: 3,
  checkQuestions: [
    { key: 'first_screen', codes: ['CONTENT.CTA.MISSING'] },
    {
      key: 'price',
      codes: ['COMMERCIAL.PRICE.NOT_VISIBLE', 'COMMERCIAL.PRICE.ONLY_AFTER_RENDER'],
    },
    {
      key: 'seller',
      codes: [
        'TRUST.LEGAL.OPERATOR_NOT_IDENTIFIED',
        'TRUST.CONTACTS.NOT_FOUND',
        'TRUST.CONTACTS.NO_DIRECT_CHANNEL',
        'GEO.TRUST.NO_ORGANIZATION_IDENTITY',
      ],
    },
    { key: 'terms', codes: ['TRUST.LEGAL.TERMS_NOT_FOUND', 'TRUST.LEGAL.PRIVACY_NOT_FOUND'] },
    { key: 'proof', codes: ['TRUST.SOCIAL_PROOF.NOT_FOUND'] },
    { key: 'preview', codes: ['TECH.SOCIAL.SHARED_OG_IMAGE', 'TECH.SOCIAL.OG_IMAGE_MISSING'] },
  ],
};
