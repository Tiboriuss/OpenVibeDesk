import { createContext, useContext, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Check, Copy, ImageOff } from 'lucide-react';
import ReactMarkdown, { type Components, type UrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getExternalChatUrl } from '../shared/chat-links';
import { useUiLocale } from './locale';
import { isResultHref, resultHref, type ChatResultReference } from '../shared/chat-results';
import { markdownText } from './assistant-copy';
import './chat-markdown.css';

type LinkError = { kind: 'missingSection' | 'resultUnavailable' } | { kind: 'linkFailed'; href: string };
type MarkdownControls = { prefix: string; results: ReadonlyMap<string, ChatResultReference>; openResult(key: string): Promise<void>; copied?: string; onCopy(id: string, text: string): Promise<void>; onLinkError(error?: LinkError): void };
const MarkdownContext = createContext<MarkdownControls | null>(null);

// Only generated Markdown nodes reach this tree; raw HTML is never parsed.
type MarkdownNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: MarkdownNode[] };
function textContent(node: MarkdownNode): string { return node.value ?? node.children?.map(textContent).join('') ?? ''; }
function namespaceAnchors({ prefix }: { prefix: string }) {
  return (tree: MarkdownNode) => {
    const usedIds = new Set<string>();
    const reserveIds = (node: MarkdownNode) => { if (typeof node.properties?.id === 'string') usedIds.add(node.properties.id); node.children?.forEach(reserveIds); };
    reserveIds(tree);
    const visit = (node: MarkdownNode) => {
      if (node.type === 'element') {
        const properties = node.properties ?? (node.properties = {});
        if (/^h[1-6]$/.test(node.tagName ?? '') && !properties.id) {
          const slug = textContent(node).toLocaleLowerCase().trim().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, '').replace(/\s/g, '-') || 'abschnitt';
          let id = slug, count = 0;
          while (usedIds.has(id)) id = `${slug}-${++count}`;
          usedIds.add(id);
          properties.id = id;
        }
        if (typeof properties.id === 'string') properties.id = prefix + properties.id;
        if (typeof properties.href === 'string' && properties.href.startsWith('#')) properties.href = '#' + prefix + properties.href.slice(1);
        if (Array.isArray(properties.ariaDescribedBy)) properties.ariaDescribedBy = properties.ariaDescribedBy.map(id => prefix + String(id));
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

const transformUrl: UrlTransform = (url, key) => {
  if (key === 'href' && (url.startsWith('#') || isResultHref(url))) return url;
  const external = getExternalChatUrl(url);
  return key === 'src' && !/^https?:/i.test(external ?? '') ? undefined : external ?? undefined;
};

function MarkdownLink({ href, children, node: _node, ...props }: React.ComponentProps<'a'> & { node?: unknown }) {
  const labels = markdownText[useUiLocale()];
  const controls = useContext(MarkdownContext);
  if (!href) return <span title={labels.unsupported}>{children}</span>;
  if (isResultHref(href)) {
    const result = controls?.results.get(href);
    if (!result || !controls) return <span>{children}</span>;
    const openResult = (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.type === 'auxclick' && event.button !== 1) return;
      event.preventDefault();
      void controls.openResult(result.key);
    };
    return <a href={href} aria-description={result.description} title={result.description || result.title} onClick={openResult} onAuxClick={openResult}>{result.title}</a>;
  }
  const local = href.startsWith('#');
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.type === 'auxclick' && event.button !== 1) return;
    event.preventDefault();
    controls?.onLinkError();
    if (local) {
      const message = event.currentTarget.closest('.chat-markdown');
      const fragment = href.slice(1), prefix = controls?.prefix ?? '';
      let id = fragment;
      try { id = fragment.startsWith(prefix) ? prefix + decodeURIComponent(fragment.slice(prefix.length)) : decodeURIComponent(fragment); } catch { /* Keep malformed fragment literal. */ }
      const destination = document.getElementById(href.slice(1)) ?? document.getElementById(id);
      if (!destination || !message?.contains(destination)) { controls?.onLinkError({ kind: 'missingSection' }); return; }
      destination.tabIndex = -1;
      destination.focus({ preventScroll: true });
      destination.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    void window.workspace.openExternalLink(href).catch(() => controls?.onLinkError({ kind: 'linkFailed', href }));
  };
  return <a {...props} href={href} target={local ? undefined : '_blank'} title={local ? props.title || labels.jump : [props.title, href].filter(Boolean).join('\n')} rel={local ? undefined : 'noopener noreferrer'} onClick={open} onAuxClick={open}>{children}</a>;
}

function MarkdownImage({ src, alt, title }: React.ComponentProps<'img'>) {
  const labels = markdownText[useUiLocale()];
  const [loadedSource, setLoadedSource] = useState<string>();
  const [failedSource, setFailedSource] = useState<string>();
  const source = typeof src === 'string' ? src : undefined;
  const allowedSource = source && /^https?:/i.test(source) ? source : undefined;
  let host = '';
  if (allowedSource) { try { host = new URL(allowedSource).host; } catch { /* The URL transform already rejected malformed URLs. */ } }
  if (allowedSource && loadedSource === allowedSource && failedSource !== allowedSource) return <img className="markdown-image" src={allowedSource} alt={alt || labels.image} title={title} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedSource(allowedSource)}/>;
  return <span className="markdown-image-placeholder"><ImageOff size={17} aria-hidden="true"/><span><strong>{alt || labels.image}</strong><small>{failedSource === allowedSource && allowedSource ? labels.failedImage : host || labels.unsupportedImage}</small></span>{allowedSource && <button type="button" onClick={event => { event.preventDefault(); event.stopPropagation(); setFailedSource(undefined); setLoadedSource(allowedSource); }}>{failedSource === allowedSource ? labels.retry : labels.loadImage}</button>}</span>;
}

function MarkdownCode({ children }: { children?: ReactNode }) {
  const labels = markdownText[useUiLocale()];
  const controls = useContext(MarkdownContext);
  const id = useId(), code = useRef<HTMLPreElement>(null);
  return <div className="code-block"><button type="button" title={labels.copyCode} aria-label={labels.copyCode} onClick={() => void controls?.onCopy(id, code.current?.textContent ?? '')}>{controls?.copied === id ? <><Check size={12} aria-hidden="true"/>{labels.copied}</> : <><Copy size={12} aria-hidden="true"/>{labels.copy}</>}</button><pre ref={code} tabIndex={0} aria-label={labels.codeBlock}>{children}</pre></div>;
}

function MarkdownTable({ children }: { children?: ReactNode }) {
  const labels = markdownText[useUiLocale()];
  return <div className="markdown-table-scroll" tabIndex={0} role="region" aria-label={labels.table}><table>{children}</table></div>;
}

// Stable component identities preserve keyboard focus and feedback as the response streams.
const components: Components = { a: MarkdownLink, img: MarkdownImage, pre: MarkdownCode, table: MarkdownTable };
const remarkPlugins = [remarkGfm];

// Inspect parsed anchors so examples in code blocks never hide an actual result.
function showUnlinkedResults({ results, label, streaming }: { results: ReadonlyMap<string, ChatResultReference>; label: string; streaming: boolean }) {
  return (tree: MarkdownNode) => {
    if (streaming || !results.size) return;
    const remaining = new Map(results);
    function visit(node: MarkdownNode) {
      if (node.tagName === 'a' && typeof node.properties?.href === 'string') remaining.delete(node.properties.href);
      node.children?.forEach(visit);
    }
    visit(tree);
    if (!remaining.size) return;
    const text = (value: string): MarkdownNode => ({ type: 'text', value });
    const element = (tagName: string, children: MarkdownNode[], properties: Record<string, unknown> = {}): MarkdownNode => ({ type: 'element', tagName, children, properties });
    const rows = [...remaining].map(([href, result]) => element('li', [
      element('a', [text(result.title)], { href }),
      ...(result.description ? [text(' · ' + result.description)] : [])
    ]));
    const list = element('ul', rows, { className: ['chat-result-list'] });
    tree.children?.push(rows.length === 1 ? list : element('details', [
      element('summary', [text(`${label} (${rows.length})`)]), list
    ], { className: ['chat-result-collection'] }));
  };
}

export function ChatMarkdown({ text, messageId, sessionId, resultReferences, streaming, copied, onCopy }: { text: string; messageId: string; sessionId: string; resultReferences?: ChatResultReference[]; streaming: boolean; copied?: string; onCopy(id: string, text: string): Promise<void> }) {
  const labels = markdownText[useUiLocale()];
  const [linkError, setLinkError] = useState<LinkError>();
  const results = new Map(resultReferences?.map(item => [resultHref(item.key), item]));
  async function openResult(key: string) {
    setLinkError(undefined);
    try { await window.workspace.openChatResult({ sessionId, messageId, key }); }
    catch { setLinkError({ kind: 'resultUnavailable' }); }
  }
  const prefix = `chat-${encodeURIComponent(messageId)}-`;
  return <MarkdownContext.Provider value={{ prefix, copied, results, openResult, onCopy, onLinkError: setLinkError }}>
    <div className="message-text chat-markdown">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={[[namespaceAnchors, { prefix }], [showUnlinkedResults, { results, label: labels.results, streaming }]]}
        remarkRehypeOptions={{
          footnoteLabel: labels.footnotes,
          footnoteBackLabel: (index, count) => `${labels.backFootnote} ${index + 1}${count > 1 ? `-${count}` : ''}`
        }}
        urlTransform={transformUrl}
        components={components}
      >{text}</ReactMarkdown>
      {linkError && <div className="markdown-link-error" role="alert">
        {labels[linkError.kind]}{linkError.kind === 'linkFailed' && ` ${linkError.href}`}
      </div>}
    </div>
  </MarkdownContext.Provider>;
}
