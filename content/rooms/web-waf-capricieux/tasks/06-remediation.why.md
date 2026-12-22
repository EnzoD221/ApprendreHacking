### Correctif de référence (Node.js)

```ts
import { resolve, sep } from 'node:path';
import { realpath } from 'node:fs/promises';

const BASE = '/var/www/invoicehub/invoices';

export async function safeInvoicePath(file: string): Promise<string> {
  const candidate = resolve(BASE, file);                 // canonicalise . et ..
  if (!candidate.startsWith(BASE + sep)) throw new Error('chemin interdit');
  const real = await realpath(candidate);                 // résout les liens symboliques
  if (!real.startsWith(BASE + sep)) throw new Error('chemin interdit');
  return real;
}
```

Il faut aussi supprimer le second `decodeURIComponent` « de compatibilité ». Le WAF reste utile en **défense en profondeur**, mais il ne doit pas être la seule barrière.
