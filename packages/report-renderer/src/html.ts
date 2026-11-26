import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { Report } from './components/Report.js';
import { printStyles } from './components/styles.js';
import type { ReportViewModel } from './viewModel.js';

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"]/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      default:
        return '&quot;';
    }
  });

export function renderReportHtml(vm: ReportViewModel): string {
  const body = renderToStaticMarkup(createElement(Report, { vm }));
  return `<!doctype html>
<html lang="${vm.locale}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(`${vm.header.title} — ${vm.header.host}`)}</title>
<style>${printStyles}</style>
</head>
<body>${body}</body>
</html>`;
}

export function renderHeaderTemplate(vm: ReportViewModel): string {
  return `<div style="font-size:7pt;color:#6b7280;width:100%;padding:0 14mm;display:flex;justify-content:space-between;font-family:'DejaVu Sans',Arial,sans-serif;">
  <span>${escapeHtml(vm.brand.name)} · ${escapeHtml(vm.brand.productName)}</span>
  <span>${escapeHtml(vm.header.host)}</span>
</div>`;
}

export function renderFooterTemplate(vm: ReportViewModel): string {
  return `<div style="font-size:7pt;color:#6b7280;width:100%;padding:0 14mm;display:flex;justify-content:space-between;font-family:'DejaVu Sans',Arial,sans-serif;">
  <span>${escapeHtml(vm.footer.generatedBy)} · schema ${escapeHtml(vm.footer.schemaVersion)}</span>
  <span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>`;
}
