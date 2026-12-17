import { useState, type ReactNode } from 'react';
import type { User } from '../types';

/**
 * A small, safe Markdown subset (never uses innerHTML):
 *   **bold**  *italic*  _italic_  __underline__  ~~strike~~  ||spoiler||
 *   `code`  ```code blocks```  > quotes  links  @mentions  \* (a backslash shows the next symbol as is)
 */
export interface MdContext {
  usersByName: Map<string, User>;
  meUsername?: string;
  onMention?: (user: User, el: HTMLElement) => void;
}

const INLINE =
  /(`+)([^`]+?)\1|\|\|([\s\S]+?)\|\||\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*(?!\s)([^*]+?)\*|(?<![\p{L}\p{N}])_(?!\s)([^_]+?)_(?![\p{L}\p{N}])|~~([\s\S]+?)~~|(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])|@([a-z0-9_.]{2,32}|everyone|here)|\\([\\*_~`|>@#-])/gu;

function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={open ? 'spoiler open' : 'spoiler'} onClick={() => setOpen(true)} role="button" aria-label="Spoiler">
      {children}
    </span>
  );
}

function inline(text: string, ctx: MdContext, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const start = m.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    const k = `${key}.${i++}`;
    if (m[2] !== undefined) out.push(<code key={k}>{m[2]}</code>);
    else if (m[3] !== undefined) out.push(<Spoiler key={k}>{inline(m[3], ctx, k)}</Spoiler>);
    else if (m[4] !== undefined) out.push(<strong key={k}>{inline(m[4], ctx, k)}</strong>);
    else if (m[5] !== undefined) out.push(<u key={k}>{inline(m[5], ctx, k)}</u>);
    else if (m[6] !== undefined) out.push(<em key={k}>{inline(m[6], ctx, k)}</em>);
    else if (m[7] !== undefined) out.push(<em key={k}>{inline(m[7], ctx, k)}</em>);
    else if (m[8] !== undefined) out.push(<s key={k}>{inline(m[8], ctx, k)}</s>);
    else if (m[9] !== undefined)
      out.push(
        <a key={k} href={m[9]} target="_blank" rel="noreferrer noopener">
          {m[9]}
        </a>,
      );
    else if (m[11] !== undefined) out.push(m[11]);
    else if (m[10] !== undefined) {
      const name = m[10].toLowerCase();
      if (name === 'everyone' || name === 'here') out.push(<span key={k} className="mention">@{name}</span>);
      else {
        const user = ctx.usersByName.get(name);
        if (user)
          out.push(
            <span
              key={k}
              className={user.username === ctx.meUsername ? 'mention me' : 'mention'}
              role="button"
              onClick={(e) => ctx.onMention?.(user, e.currentTarget)}
            >
              @{user.displayName}
            </span>,
          );
        else out.push(m[0]);
      }
    }
    last = start + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function lines(text: string, ctx: MdContext, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const rows = text.split('\n');
  let quote: string[] = [];
  const flushQuote = (k: string) => {
    if (!quote.length) return;
    out.push(
      <blockquote key={k}>
        {quote.flatMap((q, j) => (j ? [<br key={`${k}br${j}`} />, ...inline(q, ctx, `${k}q${j}`)] : inline(q, ctx, `${k}q${j}`)))}
      </blockquote>,
    );
    quote = [];
  };
  rows.forEach((row, j) => {
    const k = `${key}l${j}`;
    if (row.startsWith('> ') || row === '>') {
      quote.push(row.slice(2));
      return;
    }
    flushQuote(`${k}bq`);
    if (j > 0 && out.length && !(rows[j - 1].startsWith('> ') || rows[j - 1] === '>')) out.push(<br key={`${k}br`} />);
    out.push(...inline(row, ctx, k));
  });
  flushQuote(`${key}bqEnd`);
  return out;
}

export function renderMarkdown(text: string, ctx: MdContext): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /```(?:([a-zA-Z0-9+#-]*)\n)?([\s\S]*?)```/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    const before = text.slice(last, start).replace(/\n$/, '');
    if (before) out.push(...lines(before, ctx, `t${i}`));
    out.push(
      <pre key={`c${i}`} className="codeblock" data-lang={m[1] || undefined}>
        <code>{m[2].replace(/\n$/, '')}</code>
      </pre>,
    );
    last = start + m[0].length;
    if (text[last] === '\n') last++;
    i++;
  }
  const rest = text.slice(last);
  if (rest) out.push(...lines(rest, ctx, `t${i}`));
  return out;
}
