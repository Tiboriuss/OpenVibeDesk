import { parentPort, workerData } from 'node:worker_threads';
import path from 'node:path';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';

export type PdfQuery = { kind: 'inspect' } | { kind: 'read'; page: number; offset: number } | { kind: 'search'; startPage: number; query: string };
export type PdfTextResult =
  | { kind: 'inspect'; pageCount: number }
  | { kind: 'read'; pageCount: number; page: number; text: string; hasMore: boolean; nextOffset?: number; hasText: boolean }
  | { kind: 'search'; pageCount: number; hits: { page: number; excerpt: string }[]; pagesWithoutText: number[]; hasMore: boolean; nextPage?: number };

const READ_CHARS = 4_000;
const SEARCH_PAGES = 12;

async function pageText(doc: PDFDocumentProxy, pageNumber: number) {
  const page = await doc.getPage(pageNumber);
  try {
    const content = await page.getTextContent();
    // PDF.js includes geometric word gaps as text items. Adjacent runs can be parts of one word or amount.
    return content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim();
  } finally { page.cleanup(); }
}

async function parsePdf(): Promise<PdfTextResult> {
  const { getDocument, VerbosityLevel } = require('pdfjs-dist/legacy/build/pdf.mjs') as typeof import('pdfjs-dist');
  const { bytes, query } = workerData as { bytes: Uint8Array; query: PdfQuery };
  const assets = path.dirname(require.resolve('pdfjs-dist/package.json'));
  // All auxiliary data comes from the installed library. The parser receives bytes, never a document URL.
  const loading = getDocument({ data: bytes, useWorkerFetch: false, useWasm: false, useSystemFonts: false,
    cMapUrl: path.join(assets, 'cmaps') + path.sep, standardFontDataUrl: path.join(assets, 'standard_fonts') + path.sep,
    verbosity: VerbosityLevel.ERRORS });
  try {
    const doc = await loading.promise;
    const pageCount = doc.numPages;
    if (query.kind === 'inspect') return { kind: 'inspect', pageCount };
    const start = query.kind === 'read' ? query.page : query.startPage;
    if (start < 1 || start > pageCount) throw new Error('page');
    if (query.kind === 'read') {
      const content = await pageText(doc, query.page);
      if (query.offset > content.length) throw new Error('offset');
      let end = Math.min(query.offset + READ_CHARS, content.length);
      if (end < content.length && content.charCodeAt(end - 1) >= 0xd800 && content.charCodeAt(end - 1) <= 0xdbff) end--;
      return { kind: 'read', pageCount, page: query.page, text: content.slice(query.offset, end),
        hasText: !!content, hasMore: end < content.length, ...(end < content.length ? { nextOffset: end } : {}) };
    }
    const hits: { page: number; excerpt: string }[] = [];
    const pagesWithoutText: number[] = [];
    const endPage = Math.min(pageCount, start + SEARCH_PAGES - 1);
    const needle = query.query.toLowerCase().replace(/\s+/gu, ' ');
    for (let page = start; page <= endPage; page++) {
      const text = (await pageText(doc, page)).replace(/\s+/gu, ' ');
      if (!text) pagesWithoutText.push(page);
      const index = text.toLowerCase().indexOf(needle);
      if (index >= 0) hits.push({ page, excerpt: text.slice(Math.max(0, index - 75), index + needle.length + 100) });
    }
    return { kind: 'search', pageCount, hits, pagesWithoutText, hasMore: endPage < pageCount, ...(endPage < pageCount ? { nextPage: endPage + 1 } : {}) };
  } finally { await loading.destroy(); }
}

void parsePdf().then(result => parentPort!.postMessage({ result })).catch((error: unknown) => {
  const key = error instanceof Error && error.name === 'PasswordException' ? 'encrypted'
    : error instanceof Error && ['page', 'offset'].includes(error.message) ? error.message : 'invalid';
  parentPort!.postMessage({ error: key });
});
