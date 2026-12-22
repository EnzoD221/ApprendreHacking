'use client';

import { createElement, type FormEvent, type ReactNode } from 'react';

/**
 * Rendu « navigateur simplifié » d'une page HTML renvoyée par une cible simulée.
 * La page est analysée avec DOMParser (aucun script n'est exécuté) puis reconstruite en éléments
 * React à partir d'une liste blanche de balises : pas de dangerouslySetInnerHTML, pas de styles,
 * pas d'attributs d'événement. Les liens et formulaires sont relayés au proxy.
 */

const BLOCK: Record<string, string> = {
  h1: 'mb-2 text-xl font-bold',
  h2: 'mb-2 mt-3 text-lg font-semibold',
  h3: 'mb-1 mt-2 font-semibold',
  p: 'my-2',
  ul: 'my-2 list-disc pl-5',
  ol: 'my-2 list-decimal pl-5',
  li: 'my-0.5',
  header: 'mb-3 border-b border-neutral-300 pb-2 text-sm',
  footer: 'mt-4 border-t border-neutral-300 pt-2 text-xs text-neutral-600',
  main: '',
  section: 'my-2',
  article: 'my-2',
  nav: 'my-2',
  div: '',
  span: '',
  strong: 'font-semibold',
  b: 'font-semibold',
  em: 'italic',
  small: 'text-xs',
  code: 'rounded bg-neutral-200 px-1 font-mono text-xs',
  pre: 'my-2 overflow-x-auto rounded bg-neutral-100 p-2 font-mono text-xs',
  table: 'my-2 border-collapse text-sm',
  thead: '',
  tbody: '',
  tr: '',
  th: 'border border-neutral-300 px-2 py-1 text-left',
  td: 'border border-neutral-300 px-2 py-1',
  label: 'my-1 block',
  br: '',
  hr: 'my-3',
};

export interface FormSubmission {
  method: 'GET' | 'POST';
  action: string;
  fields: [string, string][];
}

interface Props {
  html: string;
  onNavigate: (href: string) => void;
  onSubmit: (form: FormSubmission) => void;
}

export function SafeHtml({ html, onNavigate, onSubmit }: Props) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let key = 0;

  const render = (node: Node): ReactNode => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const k = key++;
    const children = () => Array.from(el.childNodes).map(render);
    if (
      ['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'head'].includes(tag)
    )
      return null;
    if (tag === 'a') {
      const href = el.getAttribute('href') ?? '';
      return (
        <a
          key={k}
          href={href}
          className="text-blue-700 underline"
          onClick={(e) => {
            e.preventDefault();
            if (href) onNavigate(href);
          }}
        >
          {children()}
        </a>
      );
    }
    if (tag === 'form') {
      const method = (el.getAttribute('method') ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
      const action = el.getAttribute('action') ?? '';
      const submit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const fields: [string, string][] = [];
        new FormData(e.currentTarget).forEach((v, name) =>
          fields.push([name, typeof v === 'string' ? v : v.name]),
        );
        onSubmit({ method, action, fields });
      };
      return (
        <form
          key={k}
          onSubmit={submit}
          className="my-2 space-y-1 rounded border border-neutral-300 p-2"
        >
          {children()}
        </form>
      );
    }
    if (tag === 'input') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      const allowed = [
        'text',
        'email',
        'password',
        'number',
        'hidden',
        'search',
        'submit',
        'checkbox',
      ];
      const name = el.getAttribute('name') ?? undefined;
      const value = el.getAttribute('value') ?? '';
      if (type === 'submit')
        return (
          <button key={k} type="submit" className="rounded bg-blue-700 px-2 py-0.5 text-white">
            {value || 'Envoyer'}
          </button>
        );
      return (
        <input
          key={k}
          name={name}
          type={allowed.includes(type) ? type : 'text'}
          defaultValue={type === 'checkbox' ? undefined : value}
          defaultChecked={type === 'checkbox' ? el.hasAttribute('checked') : undefined}
          className="ml-1 rounded border border-neutral-400 px-1 py-0.5"
        />
      );
    }
    if (tag === 'textarea') {
      return (
        <textarea
          key={k}
          name={el.getAttribute('name') ?? undefined}
          defaultValue={el.textContent ?? ''}
          className="block w-full rounded border border-neutral-400 p-1"
        />
      );
    }
    if (tag === 'select') {
      return (
        <select
          key={k}
          name={el.getAttribute('name') ?? undefined}
          className="ml-1 rounded border border-neutral-400"
        >
          {Array.from(el.querySelectorAll('option')).map((o, i) => (
            <option key={i} value={o.getAttribute('value') ?? o.textContent ?? ''}>
              {o.textContent}
            </option>
          ))}
        </select>
      );
    }
    if (tag === 'button') {
      const type = el.getAttribute('type') === 'button' ? 'button' : 'submit';
      return (
        <button key={k} type={type} className="rounded bg-blue-700 px-2 py-0.5 text-white">
          {children()}
        </button>
      );
    }
    if (tag === 'img')
      return (
        <span key={k} className="text-xs text-neutral-500">
          [image : {el.getAttribute('alt') ?? 'sans texte alternatif'}]
        </span>
      );
    if (tag in BLOCK) {
      const role = el.getAttribute('role');
      return createElement(
        tag === 'br' || tag === 'hr' ? tag : tag,
        {
          key: k,
          className: BLOCK[tag] || undefined,
          role: role === 'alert' ? 'alert' : undefined,
        },
        tag === 'br' || tag === 'hr' ? undefined : children(),
      );
    }
    return <span key={k}>{children()}</span>;
  };

  return (
    <div className="text-sm leading-relaxed">
      {doc.title && <p className="mb-2 text-xs text-neutral-500">Titre : {doc.title}</p>}
      {Array.from(doc.body.childNodes).map(render)}
    </div>
  );
}
