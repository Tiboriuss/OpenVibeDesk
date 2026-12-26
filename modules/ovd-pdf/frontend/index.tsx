import { useEffect, useRef, useState } from 'react';
import { pageRef } from '../page-reference';
import { ChevronLeft, ChevronRight, Link2 } from 'lucide-react';
import { AnnotationMode, getDocument, PDFWorker, TextLayer, VerbosityLevel } from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useUiLocale } from '../../../src/locale';
import './pdf.css';

const strings = {
  en: { attach: 'Add this page to chat', failed: 'Could not add this page to chat.', page: 'Page', previous: 'Previous page', next: 'Next page', invalid: 'This PDF page could not be displayed.', loading: 'Opening PDF…', empty: 'Open a PDF from a document or a chat source.' },
  de: { attach: 'Diese Seite im Chat verwenden', failed: 'Die Seite konnte nicht angehängt werden.', page: 'Seite', previous: 'Vorherige Seite', next: 'Nächste Seite', invalid: 'Diese PDF-Seite konnte nicht angezeigt werden.', loading: 'PDF wird geöffnet …', empty: 'Öffne ein PDF aus einem Dokument oder einer Chatquelle.' }
};

class LocalPdfAssets {
  async fetch({ kind, filename }: { kind: string; filename: string }) {
    return (await import('./assets')).binaryAsset(kind, filename);
  }
}
type OpenDocument = { documentId: string; worker: PDFWorker; port: Worker; task: PDFDocumentLoadingTask; doc?: PDFDocumentProxy; title: string; page: number };

export function PdfModuleView() {
  const locale = useUiLocale(), labels = strings[locale];
  const currentLabels = useRef(labels);
  currentLabels.current = labels;
  const holder = useRef<HTMLDivElement>(null);
  const controls = useRef<(page: number) => void>(() => {});
  const [view, setView] = useState({ documentId: '', title: '', page: 0, count: 0 });
  const [pageInput, setPageInput] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  const [attaching, setAttaching] = useState(false);
  const [attachFailure, setAttachFailure] = useState('');
  async function attachPage() {
    const reference = pageRef(view.documentId, view.page);
    setAttaching(true);
    setAttachFailure('');
    try { await window.workspace.referenceModuleResource(reference.moduleId, reference); }
    catch { setAttachFailure(reference.id); }
    finally { setAttaching(false); }
  }

  useEffect(() => {
    let current: OpenDocument | undefined, generation = 0, renderSequence = 0, disposed = false;
    let renderTask: RenderTask | undefined, textLayer: TextLayer | undefined;
    function closeDocument() {
      renderTask?.cancel();
      textLayer?.cancel();
      const last = current;
      current = undefined;
      if (last) {
        const stop = () => { last.worker.destroy(); last.port.terminate(); };
        // A crashed worker may never acknowledge the PDF.js destroy message.
        const timeout = setTimeout(stop, 1_000);
        void last.task.destroy().catch(() => undefined).finally(() => { clearTimeout(timeout); stop(); });
      }
    }

    async function draw(source: OpenDocument, pageNumber: number) {
      const area = holder.current, doc = source.doc;
      if (!area || !doc || pageNumber < 1 || pageNumber > doc.numPages) return false;
      const serial = ++renderSequence;
      const valid = () => !disposed && current === source && renderSequence === serial;
      renderTask?.cancel();
      textLayer?.cancel();
      try {
        const page = await doc.getPage(pageNumber);
        if (!valid()) return false;
        const unit = page.getViewport({ scale: 1 });
        const scale = Math.min(1.7, Math.max(100, area.clientWidth - 24) / unit.width);
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 4096 / Math.max(viewport.width, viewport.height));
        if (!Number.isFinite(dpr) || dpr <= 0) throw new Error(currentLabels.current.invalid);
        const sheet = document.createElement('div');
        sheet.className = 'pdf-sheet';
        sheet.style.width = viewport.width + 'px';
        sheet.style.height = viewport.height + 'px';
        sheet.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', currentLabels.current.page + ' ' + pageNumber);
        const layer = document.createElement('div');
        layer.className = 'pdf-text-layer';
        sheet.append(canvas, layer);
        const painting = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0], annotationMode: AnnotationMode.ENABLE });
        renderTask = painting;
        await painting.promise;
        if (!valid()) return false;
        canvas.dataset.renderedPage = String(pageNumber);
        area.replaceChildren(sheet);
        if (source.page !== pageNumber) area.scrollTop = 0;
        source.page = pageNumber;
        setView({ documentId: source.documentId, title: source.title, page: pageNumber, count: doc.numPages });
        setPageInput(String(pageNumber));
        setBusy(false);
        setError('');
        textLayer = new TextLayer({ viewport, container: layer, textContentSource: page.streamTextContent() });
        void textLayer.render().catch(() => { /* The painted page remains readable when a text layer is unavailable. */ });
        return true;
      } catch {
        if (valid()) { setError(currentLabels.current.invalid); setBusy(false); }
        return false;
      }
    }

    controls.current = number => {
      if (current?.doc && Number.isInteger(number) && number >= 1 && number <= current.doc.numPages) {
        setBusy(true);
        void draw(current, number);
      } else if (current?.doc) setPageInput(String(current.page));
    };

    const unsubscribe = window.workspace.onModuleViewTarget('ovd-pdf', 'pdf', async ({ reference }) => {
      const serial = ++generation;
      renderSequence++;
      closeDocument();
      holder.current?.replaceChildren();
      setView({ documentId: '', title: '', page: 0, count: 0 });
      setError('');
      setAttachFailure('');
      setBusy(true);
      try {
        const data = await window.workspace.pdfViewDocument(reference);
        if (disposed || generation !== serial) return false;
        // An explicitly local worker also works under the host's file:// CSP without a blob worker.
        const port = new Worker(new URL(workerUrl, document.baseURI), { type: 'module' });
        const worker = PDFWorker.create({ port });
        const task = getDocument({ data: data.bytes, worker, BinaryDataFactory: LocalPdfAssets, useWorkerFetch: false,
          // PDF.js imports its packaged JS fallbacks for JPEG 2000 and JBIG2 from this directory.
          wasmUrl: new URL('../node_modules/pdfjs-dist/wasm/', document.baseURI).href,
          disableFontFace: true, useSystemFonts: true, useWasm: false, maxImageSize: 24_000_000, canvasMaxAreaInBytes: 32 * 1024 * 1024, verbosity: VerbosityLevel.ERRORS });
        const source = { documentId: data.documentId, worker, port, task, title: data.title, page: 0 } as OpenDocument;
        current = source;
        const renderFirstPage = async () => {
          source.doc = await task.promise;
          if (disposed || generation !== serial) return false;
          return draw(source, data.page);
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        let failed: (() => void) | undefined;
        // A failed worker import has no document response. A target should still receive an answer.
        const workerFailure = new Promise<never>((_, reject) => {
          failed = () => reject(new Error(currentLabels.current.invalid));
          port.addEventListener('error', failed, { once: true });
          timer = setTimeout(failed, 25_000);
        });
        try { return await Promise.race([renderFirstPage(), workerFailure]); }
        finally { clearTimeout(timer); if (failed) port.removeEventListener('error', failed); }
      } catch (reason) {
        if (!disposed && generation === serial) {
          closeDocument();
          setBusy(false);
          setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : currentLabels.current.invalid);
        }
        return false;
      }
    });

    let width = holder.current?.clientWidth;
    let timer: ReturnType<typeof setTimeout>;
    const resize = new ResizeObserver(() => {
      const next = holder.current?.clientWidth;
      if (!next || next === width) return;
      width = next;
      clearTimeout(timer);
      timer = setTimeout(() => { if (current?.doc && current.page > 0) void draw(current, current.page); }, 100);
    });
    if (holder.current) resize.observe(holder.current);
    return () => { disposed = true; unsubscribe(); clearTimeout(timer); resize.disconnect(); closeDocument(); };
  }, []);

  return <main className="pdf-reader" data-page={view.page || undefined}>
    {view.count > 0 && <div className="pdf-toolbar">
      <strong title={view.title}>{view.title}</strong>
      <button type="button" aria-label={labels.previous} title={labels.previous} disabled={busy || view.page <= 1} onClick={() => controls.current(view.page - 1)}><ChevronLeft size={17} /></button>
      <form onSubmit={event => { event.preventDefault(); controls.current(Number(pageInput)); }}>
        <input aria-label={labels.page} type="number" min={1} max={view.count} value={pageInput} onChange={event => setPageInput(event.target.value)} onBlur={() => { if (pageInput !== String(view.page)) controls.current(Number(pageInput)); }} />
        <span>/ {view.count}</span>
      </form>
      <button type="button" aria-label={labels.next} title={labels.next} disabled={busy || view.page >= view.count} onClick={() => controls.current(view.page + 1)}><ChevronRight size={17} /></button>
      <button type="button" aria-label={labels.attach} title={labels.attach} disabled={busy || attaching || !!error || pageInput !== String(view.page)} onClick={() => void attachPage()}><Link2 size={17} /></button>
    </div>}
    {attachFailure && attachFailure === pageRef(view.documentId, view.page).id && <div className="pdf-notice" role="alert">{labels.failed}</div>}
    {error ? <div className="pdf-notice" role="alert">{error}</div> : !view.count && <div className="pdf-notice" role="status">{busy ? labels.loading : labels.empty}</div>}
    <div className="pdf-pages" ref={holder} aria-busy={busy} />
  </main>;
}
