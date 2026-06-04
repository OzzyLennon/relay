import { useState, useCallback, memo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';

export interface MarkdownRendererProps {
  content: string;
  /**
   * When true, skip syntax highlighting on code blocks.
   * Re-highlighting the whole document on every streaming chunk is expensive
   * and produces visible jank. The content is still rendered as markdown,
   * just without the per-token CSS classes.
   */
  streaming?: boolean;
  className?: string;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const onCopy = useCallback(() => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => { /* clipboard blocked — silently no-op */ });
  }, [text]);
  return (
    <button
      type="button"
      className="md-copy-btn"
      onClick={onCopy}
      title={copied ? '已复制' : '复制代码'}
      aria-label={copied ? '已复制' : '复制代码'}
    >
      {copied ? '✓' : '📋'}
    </button>
  );
}

interface CodeProps {
  inline?: boolean;
  className?: string;
  children?: ReactNode;
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return extractText((node as { props: { children?: ReactNode } }).props.children);
  }
  return '';
}

function MarkdownRendererInner({ content, streaming, className }: MarkdownRendererProps) {
  return (
    <div className={`md-renderer ${className ?? ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={streaming ? [] : [rehypeHighlight]}
        components={{
          code({ inline, className: codeClass, children, ...props }: CodeProps) {
            if (inline) {
              return <code className={codeClass} {...props}>{children}</code>;
            }
            return <code className={codeClass} {...props}>{children}</code>;
          },
          pre({ children, ...props }) {
            const codeText = extractText(children);
            return (
              <div className="md-codeblock">
                <div className="md-codeblock-header">
                  <CopyButton text={codeText} />
                </div>
                <pre {...props}>{children}</pre>
              </div>
            );
          },
          a({ children, href, ...props }) {
            return <a href={href} target="_blank" rel="noopener noreferrer" {...props}>{children}</a>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export const MarkdownRenderer = memo(MarkdownRendererInner, (prev, next) => {
  return prev.content === next.content && prev.streaming === next.streaming && prev.className === next.className;
});
