/**
 * Print stylesheet. Inlined into the document because the PDF renderer runs with the
 * network switched off (REPORTING.md § 2), so no external stylesheet can be fetched.
 */
export const printStyles = `
  /* Page margins come from page.pdf({margin}) — declaring them here too would override it
     and let the body run under the Chromium header and footer. */
  @page {
    size: A4;
  }

  :root {
    --ink: #14171f;
    --ink-soft: #4a5164;
    --line: #dfe3ec;
    --line-soft: #eef1f7;
    --accent: #1f4fd8;
    --surface: #f6f8fc;
    --warn-bg: #fff7e6;
    --warn-line: #f0c67a;
  }

  * { box-sizing: border-box; }

  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: var(--ink);
    font-family: "Inter", "Segoe UI", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif;
    font-size: 10.5pt;
    line-height: 1.5;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .page { padding: 0; }

  .cover {
    border-bottom: 2px solid var(--ink);
    padding-bottom: 14pt;
    margin-bottom: 18pt;
  }

  .cover__brand {
    font-size: 8.5pt;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-soft);
    margin-bottom: 10pt;
  }

  .cover__title {
    font-size: 24pt;
    line-height: 1.15;
    font-weight: 700;
    margin: 0 0 4pt;
  }

  .cover__subtitle {
    font-size: 11pt;
    color: var(--ink-soft);
    margin: 0 0 14pt;
  }

  .cover__target {
    font-size: 14pt;
    font-weight: 600;
    overflow-wrap: anywhere;
    margin-bottom: 12pt;
  }

  .cover__meta {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6pt 24pt;
    font-size: 9pt;
    color: var(--ink-soft);
  }

  .cover__meta div { overflow-wrap: anywhere; }
  .cover__meta b { color: var(--ink); font-weight: 600; }

  .badge {
    display: inline-block;
    padding: 2pt 8pt;
    border-radius: 999px;
    font-size: 8.5pt;
    font-weight: 600;
    background: var(--surface);
    border: 1px solid var(--line);
  }

  .badge--ok { background: #e9f6ed; border-color: #9ed5b0; }
  .badge--pending { background: var(--surface); color: var(--ink-soft); }
  .badge--failed { background: #fdeaea; border-color: #e9a3a3; }

  section {
    margin-bottom: 20pt;
    /* Sections may be longer than a page. Their rows and cards below remain indivisible; the
       section wrapper itself must not push all following content onto a fresh sheet. */
    break-inside: auto;
  }

  /* A long status table is allowed to flow onto the next page; individual rows are not. */
  section.flowing { break-inside: auto; }
  section.flowing tbody tr { break-inside: avoid; }

  h2 {
    font-size: 12pt;
    margin: 0 0 8pt;
    padding-bottom: 4pt;
    border-bottom: 1px solid var(--line);
    /* A heading at the very bottom of a page belongs to the next one. */
    break-after: avoid;
  }

  h3, h4 { break-after: avoid; }

  /* A section explanation is part of its heading. Keep the first substantive block with both. */
  section > h2 + .disclaimer { break-inside: avoid; break-after: avoid; }

  /* A heading and its first block travel together; see KeepWithFirst. */
  .keep-with-next { break-inside: avoid; }
  .subhead + .finding--after-heading { break-before: avoid; }

  /* Short column labels («Уверенность», «Приоритет», «Статус») never split inside the word. */
  .nowrap { white-space: nowrap; }

  table thead { break-after: avoid; display: table-header-group; }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10pt;
  }

  td, th { text-align: left; vertical-align: top; padding: 5pt 0; }

  tbody tr { border-bottom: 1px solid var(--line-soft); }
  tbody tr:last-child { border-bottom: none; }

  .field__label {
    width: 38%;
    color: var(--ink-soft);
    padding-right: 12pt;
  }

  .field__value { overflow-wrap: anywhere; white-space: pre-wrap; }
  .field__value--emphasis { font-weight: 600; }

  .coverage__reason { color: var(--ink-soft); font-size: 9pt; }

  .warnings li {
    background: var(--warn-bg);
    border: 1px solid var(--warn-line);
    border-radius: 4pt;
    padding: 6pt 8pt;
    margin-bottom: 6pt;
    font-size: 9.5pt;
    overflow-wrap: anywhere;
  }

  .warnings ul { list-style: none; margin: 0; padding: 0; }
  .warnings code { font-size: 8.5pt; color: var(--ink-soft); }

  .subhead {
    font-size: 10.5pt;
    font-weight: 600;
    margin: 12pt 0 5pt;
    color: var(--ink-soft);
    break-after: avoid;
  }

  /* A tile row is one reading unit: values on one page and their labels on the next say nothing. */
  .metrics {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8pt;
    margin-bottom: 12pt;
    break-inside: avoid;
  }
  .metric__label, .metric__hint { overflow-wrap: break-word; }

  .metric {
    border: 1px solid var(--line);
    border-radius: 5pt;
    padding: 7pt 8pt;
    background: var(--surface);
  }

  .metric__value { font-size: 15pt; font-weight: 700; line-height: 1.1; }
  .metric__label { font-size: 8pt; color: var(--ink-soft); margin-top: 2pt; }
  .metric__hint { font-size: 7.5pt; color: var(--ink-soft); }

  .finding-group { break-inside: auto; }

  .finding {
    border: 1px solid var(--line);
    border-left: 3px solid var(--line);
    border-radius: 4pt;
    padding: 8pt 10pt;
    margin-bottom: 8pt;
    break-inside: avoid;
  }

  .finding__head {
    display: flex;
    gap: 8pt;
    align-items: center;
    font-size: 8pt;
    color: var(--ink-soft);
    margin-bottom: 4pt;
  }

  .finding__affected { margin-left: auto; font-variant-numeric: tabular-nums; }

  .sev {
    display: inline-block;
    padding: 1pt 6pt;
    border-radius: 999px;
    font-weight: 600;
    font-size: 7.5pt;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .sev--error { background: #fdeaea; color: #9b2c22; }
  .sev--warn { background: var(--warn-bg); color: #7a5510; }
  .sev--info { background: var(--surface); color: var(--ink-soft); }

  .finding__title { font-size: 11pt; margin: 0 0 3pt; font-weight: 600; }
  .finding__text { margin: 0 0 5pt; font-size: 9.5pt; color: var(--ink-soft); }

  .finding__urls {
    list-style: none;
    margin: 0 0 5pt;
    padding: 0;
    font-size: 8.5pt;
    overflow-wrap: anywhere;
  }
  .finding__urls li { color: var(--accent); }

  .finding__evidence {
    font-size: 8pt;
    background: var(--surface);
    border-radius: 3pt;
    padding: 5pt 6pt;
    margin-bottom: 5pt;
    overflow-wrap: anywhere;
  }
  /* One observation per line: the value is a list of measurements, not a paragraph. */
  .finding__evidence code { color: var(--ink-soft); white-space: pre-line; }

  .finding__inference,
  .finding__recommendation {
    margin: 0 0 4pt;
    font-size: 9pt;
    padding-left: 8pt;
    border-left: 2px solid var(--line);
  }
  .finding__recommendation { border-left-color: var(--accent); }

  .finding__code { font-size: 7.5pt; color: var(--ink-soft); }

  /**
   * A fixed table layout with columns that sum to 100% is what keeps a wide table inside the
   * page. The previous sheet declared five 7% numeric columns next to a 34% URL column and
   * let the header cells overflow without wrapping, which is why "Кластеров" and "Появлений"
   * printed on top of each other and "≈ 1.95 ₽ (оценка по прайсу)" broke one letter per line.
   * Headers wrap like any other cell now, and only cells that really hold a URL are allowed
   * to break inside a word.
   */
  table.grid { font-size: 8.5pt; table-layout: fixed; }
  table.grid th {
    font-size: 8pt;
    color: var(--ink-soft);
    border-bottom: 1px solid var(--line);
    padding: 0 6pt 3pt 0;
    overflow-wrap: break-word;
    word-break: normal;
    hyphens: none;
  }
  table.grid td {
    padding: 4pt 6pt 4pt 0;
    overflow-wrap: break-word;
    word-break: normal;
    hyphens: none;
  }
  /* Only a URL may break mid-token; a status phrase must wrap on its spaces. */
  table.grid .cell--url { overflow-wrap: anywhere; }
  table.grid td:last-child, table.grid th:last-child { padding-right: 0; }

  /* A second line under the main value: the cluster's head query, a page's template, … */
  .cell__sub {
    display: block;
    font-size: 7.5pt;
    color: var(--ink-soft);
    margin-top: 1.5pt;
    overflow-wrap: break-word;
  }
  .cell__sub--url { overflow-wrap: anywhere; }

  .tag {
    display: inline-block;
    padding: 0.5pt 4pt;
    border-radius: 3pt;
    border: 1px solid var(--line);
    background: var(--surface);
    font-size: 7.5pt;
    color: var(--ink-soft);
    white-space: nowrap;
  }
  .tag + .tag { margin-left: 3pt; }

  .exec {
    border: 1px solid var(--line);
    border-radius: 5pt;
    padding: 12pt 14pt;
    background: var(--surface);
    margin-bottom: 16pt;
    /* Unbreakable, a summary taller than the rest of the cover page pushed itself whole onto page
       two and left the cover empty; its tiles and its two columns keep together instead. */
    break-inside: auto;
  }
  .exec__columns { break-inside: avoid; }
  .exec .metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 10pt; }
  .exec .metric { background: #ffffff; }
  .exec__columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10pt 18pt;
  }
  .exec__head {
    font-size: 9pt;
    font-weight: 600;
    margin: 0 0 4pt;
  }
  .exec__list { margin: 0; padding-left: 13pt; font-size: 9pt; }
  .exec__list li { margin-bottom: 3pt; }
  .exec__action b { font-weight: 600; }
  .exec__action span { color: var(--ink-soft); }

  .dev-task {
    border: 1px solid var(--line);
    border-radius: 5pt;
    padding: 9pt 12pt;
    margin-bottom: 8pt;
    break-inside: avoid;
  }
  .dev-task__title {
    font-size: 10pt;
    font-weight: 600;
    margin-bottom: 6pt;
  }
  .dev-task__rank {
    display: inline-block;
    min-width: 14pt;
    margin-right: 6pt;
    padding: 0.5pt 4pt;
    border-radius: 3pt;
    background: var(--surface);
    border: 1px solid var(--line);
    text-align: center;
    font-size: 8.5pt;
  }
  .dev-task__body {
    display: grid;
    grid-template-columns: 68pt minmax(0, 1fr);
    gap: 3pt 10pt;
    margin: 0;
    font-size: 9pt;
  }
  .dev-task__body dt { color: var(--ink-soft); }
  .dev-task__body dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }

  .card__body {
    display: grid;
    grid-template-columns: 118pt minmax(0, 1fr);
    gap: 3pt 10pt;
    margin: 4pt 0 0;
    font-size: 9pt;
  }
  .card__body dt { color: var(--ink-soft); }
  .card__body dd { margin: 0; }

  /* CP5. The AI narrative is visually separated from the measured report on purpose: a
     reader has to be able to tell an interpretation from a measurement at a glance. */
  .analyst__badge {
    display: inline-block;
    padding: 1.5pt 5pt;
    border-radius: 3pt;
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    color: #3730a3;
    font-size: 7.5pt;
    font-weight: 600;
    margin-bottom: 6pt;
  }
  /* The badge is what marks the assessment as interpretation; alone at the foot of a page it
     marks nothing, so the two open the section together. */
  .analyst__lede { break-inside: avoid; }
  .analyst__assessment {
    border-left: 3pt solid #c7d2fe;
    padding: 2pt 0 2pt 10pt;
    margin-bottom: 10pt;
    font-size: 9.5pt;
    /* The readiness line only means anything next to the summary it qualifies. */
    break-inside: avoid;
  }
  .analyst__constraint { color: var(--ink-soft); font-size: 9pt; margin: 4pt 0 0; }
  .analyst__item { margin-bottom: 8pt; break-inside: avoid; }
  .analyst__title { font-size: 9.5pt; font-weight: 600; margin: 0 0 2pt; }
  .analyst__body { font-size: 9pt; margin: 0 0 3pt; }
  .analyst__meta { font-size: 8pt; color: var(--ink-soft); margin: 0; }
  .analyst__rank {
    display: inline-block;
    min-width: 13pt;
    font-weight: 700;
    color: #3730a3;
  }
  .analyst__note { font-size: 9pt; color: var(--ink-soft); }
  .analyst__caution {
    border: 1px solid var(--line);
    border-radius: 4pt;
    padding: 8pt 10pt;
    margin-top: 8pt;
    background: var(--surface);
  }

  /* The divider that separates the readable report from the developer evidence. */
  .appendix-divider {
    border-top: 2px solid var(--ink);
    padding-top: 10pt;
    margin-top: 8pt;
    /* Use the space left after the last work card. The heading already stays with its hint. */
    break-inside: avoid;
  }
  .appendix-divider h2 { border-bottom: none; margin-bottom: 4pt; }

  .table-note { font-size: 8pt; color: var(--ink-soft); margin: 4pt 0 0; }

  .field__label--narrow { width: 12%; text-align: right; }

  .disclaimer {
    font-size: 9pt;
    color: var(--ink-soft);
    border-left: 3px solid var(--line);
    padding-left: 10pt;
  }

  /* CP2 */
  .finding__scope {
    font-size: 7pt;
    letter-spacing: 0.06em;
    color: var(--ink-soft);
    border: 1px solid var(--line);
    border-radius: 3pt;
    padding: 1pt 4pt;
  }

  table.grid--tight { margin: 4pt 0 6pt; }

  .template {
    border: 1px solid var(--line);
    border-radius: 4pt;
    padding: 10pt 12pt;
    margin-bottom: 10pt;
    break-inside: avoid;
  }
  .template__head {
    display: flex;
    align-items: baseline;
    gap: 8pt;
    margin-bottom: 6pt;
  }
  .template__title { font-size: 11pt; margin: 0; }
  .template__type { font-size: 8.5pt; color: var(--accent); }
  .template__coverage { font-size: 8.5pt; color: var(--ink-soft); margin-left: auto; }
  .template__list { font-size: 9pt; margin: 2pt 0 6pt 14pt; }
  .template__fingerprint {
    font-size: 7pt;
    color: var(--ink-soft);
    margin-top: 6pt;
    overflow-wrap: anywhere;
  }

  .score { display: flex; align-items: baseline; gap: 10pt; margin-bottom: 6pt; }
  .score__value { font-size: 34pt; font-weight: 600; line-height: 1; }
  .score__meta { font-size: 8.5pt; color: var(--ink-soft); }

  .shots { display: flex; flex-wrap: wrap; gap: 10pt; }
  .shot { width: 47%; margin: 0; break-inside: avoid; }
  .shot img { width: 100%; border: 1px solid var(--line); border-radius: 3pt; }
  .shot figcaption {
    font-size: 7.5pt;
    color: var(--ink-soft);
    margin-top: 3pt;
    overflow-wrap: anywhere;
  }

  /* Column widths sum to 100% per table; a fixed layout distributes any remainder evenly. */
  .col--url { width: 34%; }
  .col--type { width: 15%; }
  .col--num { width: 9%; }
  .col--num-wide { width: 13%; }

  /* Search clusters: five columns, extra properties as a second line inside the first. */
  .grid--clusters .col-cluster { width: 34%; }
  .grid--clusters .col-freq { width: 13%; }
  .grid--clusters .col-landing { width: 25%; }
  .grid--clusters .col-position { width: 14%; }
  .grid--clusters .col-opportunity { width: 14%; }

  /* Pages appendix: paths, not absolute URLs, so the columns keep their proportions. */
  .grid--pages .col-path { width: 40%; }
  .grid--pages .col-type { width: 16%; }
  .grid--pages .col-template { width: 16%; }
  .grid--pages .col-status { width: 10%; }
  .grid--pages .col-index { width: 18%; }

  .grid--domains .col-domain { width: 40%; }
  .grid--domains .col-n { width: 15%; }

  .grid--providers .col-op { width: 34%; }
  .grid--providers .col-n { width: 13%; }
  .grid--providers .col-cost { width: 14%; }

  .grid--render .col-url { width: 30%; }
  .grid--render .col-reason { width: 18%; }
  .grid--render .col-side { width: 14%; }
  .grid--render .col-diff { width: 24%; }

  .methodology { font-size: 9pt; color: var(--ink-soft); margin-left: 14pt; }
  .methodology li { margin-bottom: 4pt; break-inside: avoid; }

  /* ── Main part: cover, findings, verdict ───────────────────────────────────── */
  .cover--main { border-bottom: none; }
  .cover__intro { font-size: 10pt; color: var(--ink-soft); margin: 0 0 12pt; }
  .diagnosis {
    font-size: 15pt;
    line-height: 1.3;
    font-weight: 700;
    margin: 0 0 12pt;
  }
  .scores {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10pt;
    margin-bottom: 8pt;
    break-inside: avoid;
  }
  .score-card {
    border: 1px solid var(--line);
    border-radius: 5pt;
    padding: 10pt 12pt;
    background: var(--surface);
  }
  .score-card__value { font-size: 30pt; font-weight: 700; line-height: 1; }
  .score-card__caption { font-size: 8.5pt; color: var(--ink-soft); }
  .score-card__label { font-size: 10.5pt; font-weight: 600; margin-top: 4pt; }
  .scores__note { font-size: 8.5pt; color: var(--ink-soft); margin: 0 0 10pt; }
  .metrics--cover { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .lead { font-size: 10pt; margin: 0 0 8pt; }
  .conclusion {
    font-size: 10pt;
    border-left: 3px solid var(--accent);
    padding: 4pt 0 4pt 10pt;
    margin: 8pt 0 0;
    break-inside: avoid;
  }
  td.num, th.num { text-align: right; padding-right: 4pt; font-variant-numeric: tabular-nums; }
  .grid--compare td, .grid--compare th { font-size: 9pt; }
  .main-finding {
    border-top: 1px solid var(--line);
    padding: 8pt 0 6pt;
    break-inside: avoid;
  }
  .main-finding__title {
    display: flex;
    gap: 10pt;
    align-items: baseline;
    font-size: 11.5pt;
    margin: 0 0 4pt;
    font-weight: 700;
  }
  .main-finding__number {
    font-size: 16pt;
    font-weight: 700;
    color: var(--accent);
    min-width: 18pt;
  }
  .main-finding__urgent {
    font-size: 9pt;
    font-weight: 600;
    color: #9b2c22;
    margin: 0 0 4pt 28pt;
  }
  .main-finding__part { font-size: 9.5pt; margin: 0 0 4pt 28pt; }
  .main-finding__fact {
    font-size: 9pt;
    background: var(--surface);
    border-left: 3px solid var(--line);
    padding: 4pt 8pt;
    margin: 0 0 4pt 28pt;
    overflow-wrap: anywhere;
  }
  .main-finding__fact p { margin: 0 0 2pt; }
  .questions { font-size: 10pt; margin: 0 0 8pt 14pt; }
  .questions li { margin-bottom: 3pt; }
  .verdict {
    border: 1px solid var(--line);
    border-radius: 5pt;
    padding: 10pt 12pt;
    background: var(--surface);
    font-size: 9.5pt;
  }
  .verdict p { margin: 0 0 6pt; }
  .verdict ul { margin: 0 0 6pt 14pt; padding: 0; }
  .verdict__head { font-size: 12pt; font-weight: 700; }
  .steps { font-size: 10pt; margin: 0 0 8pt 16pt; padding: 0; }
  .steps li { margin-bottom: 5pt; }
`;
