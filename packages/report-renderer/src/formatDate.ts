/**
 * The one formatter for every timestamp a client reads. The report is rendered on whatever
 * machine runs the worker, so the host time zone made the cover and the search methodology
 * print the same cache time five hours apart; the zone is fixed and printed with the time.
 */
const REPORT_TIME_ZONE = 'UTC';

export const formatReportDate = (iso: string, locale: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: REPORT_TIME_ZONE,
  }).format(date);
  return `${formatted} ${REPORT_TIME_ZONE}`;
};
