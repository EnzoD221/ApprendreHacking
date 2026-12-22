'use client';

import { useState } from 'react';
import { Button, ErrorBox } from '@/components/ui';

type Op =
  'url-enc' | 'url-dec' | 'b64-enc' | 'b64-dec' | 'html-enc' | 'html-dec' | 'hex-enc' | 'hex-dec';

const OPS: { id: Op; label: string }[] = [
  { id: 'url-enc', label: 'URL ↑' },
  { id: 'url-dec', label: 'URL ↓' },
  { id: 'b64-enc', label: 'Base64 ↑' },
  { id: 'b64-dec', label: 'Base64 ↓' },
  { id: 'html-enc', label: 'HTML ↑' },
  { id: 'html-dec', label: 'HTML ↓' },
  { id: 'hex-enc', label: 'Hex ↑' },
  { id: 'hex-dec', label: 'Hex ↓' },
];

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

export function transform(op: Op, input: string): string {
  switch (op) {
    case 'url-enc':
      return encodeURIComponent(input);
    case 'url-dec':
      return decodeURIComponent(input.replace(/\+/g, ' '));
    case 'b64-enc':
      return btoa(String.fromCharCode(...enc.encode(input)));
    case 'b64-dec':
      return dec.decode(
        Uint8Array.from(atob(input.trim().replace(/-/g, '+').replace(/_/g, '/')), (c) =>
          c.charCodeAt(0),
        ),
      );
    case 'html-enc':
      return input.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    case 'html-dec':
      return (
        new DOMParser().parseFromString(
          `<!doctype html><body>${input.replace(/</g, '&lt;')}`,
          'text/html',
        ).body.textContent ?? ''
      );
    case 'hex-enc':
      return Array.from(enc.encode(input), (b) => b.toString(16).padStart(2, '0')).join('');
    case 'hex-dec': {
      const clean = input.replace(/[^0-9a-f]/gi, '');
      if (clean.length % 2) throw new Error('Nombre impair de chiffres hexadécimaux.');
      return dec.decode(Uint8Array.from(clean.match(/../g) ?? [], (h) => Number.parseInt(h, 16)));
    }
  }
}

/** Décodeur / encodeur (URL, Base64, entités HTML, hexadécimal), entièrement local. */
export function Decoder() {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = (op: Op) => {
    try {
      setOutput(transform(op, input));
      setError(null);
    } catch (e) {
      setError(`Conversion impossible : ${(e as Error).message}`);
    }
  };
  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <textarea
        aria-label="Texte à convertir"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        spellCheck={false}
        className="h-28 rounded-md border border-line bg-panel p-2 font-mono text-xs"
      />
      <div className="flex flex-wrap gap-1">
        {OPS.map((o) => (
          <Button
            key={o.id}
            onClick={() => run(o.id)}
            title={o.id.endsWith('enc') ? 'Encoder' : 'Décoder'}
          >
            {o.label}
          </Button>
        ))}
        <Button variant="ghost" onClick={() => setInput(output)} disabled={!output}>
          ⇡ Réutiliser le résultat
        </Button>
      </div>
      {error && <ErrorBox message={error} />}
      <textarea
        aria-label="Résultat"
        readOnly
        value={output}
        className="min-h-28 flex-1 rounded-md border border-line bg-panel p-2 font-mono text-xs"
      />
      <p className="text-xs text-ink-3">↑ encoder · ↓ décoder. Rien ne quitte le navigateur.</p>
    </div>
  );
}
