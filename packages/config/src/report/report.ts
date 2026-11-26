export type ReportLocale = 'ru';

export const reportConfig = {
  version: 'report@1',
  defaultLocale: 'ru' as ReportLocale,
  brand: {
    /** Neutral placeholder brand — replaced when the product gets its real name. */
    name: 'Scanner',
    productName: 'SEO Audit',
  },
  /**
   * Доля штрафа композитной оценки, начиная с которой отчёт обязан объяснить читателю, из чего
   * оценка сложилась. Ниже неё состав штрафа разнороден, и объяснение было бы шумом.
   */
  scoreCompositionShare: 0.6,
  page: {
    format: 'A4' as const,
    margin: { top: '18mm', right: '14mm', bottom: '18mm', left: '14mm' },
    printBackground: true,
    displayHeaderFooter: true,
  },
};
