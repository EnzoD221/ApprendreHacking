import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent font-medium text-accent-ink enabled:hover:bg-accent-hi',
  secondary: 'border border-line text-ink enabled:hover:border-ink-3 enabled:hover:bg-panel-2',
  ghost: 'text-ink-2 enabled:hover:bg-panel-2 enabled:hover:text-ink',
  danger: 'border border-line text-danger enabled:hover:border-danger',
};
const SIZES = { md: 'min-h-8 px-3 py-1 text-sm', sm: 'min-h-6 px-2 py-0.5 text-xs' };

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
    />
  );
}

/** Onglet souligné, partagé par tous les « tablist » du cockpit. */
export const tabClass = (active: boolean, extra = 'px-2.5 py-2 text-sm') =>
  `-mb-px shrink-0 border-b-2 whitespace-nowrap transition-colors ${extra} ${active ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`;

/** Bloc de page : un titre, un filet, le contenu. Pas de boîte. */
export function Section({ title, children, className = '', actions }: { title: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={className}>
      <header className="mb-3 flex min-h-8 items-end justify-between gap-2 border-b border-line pb-1.5">
        <h2 className="font-semibold">{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function PageHeader({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children && <p className="mt-1.5 max-w-[60ch] text-ink-2">{children}</p>}
      </div>
      {actions}
    </header>
  );
}

type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'info';
const TONES: Record<Tone, string> = {
  neutral: 'text-ink-2',
  accent: 'text-accent',
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
  info: 'text-ink-2',
};

/** Statut : texte coloré précédé d'un point pour ok / warn / danger ; simple mention sinon. */
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  const dot = tone === 'ok' || tone === 'warn' || tone === 'danger';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>
      {dot && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-sm bg-panel-2 px-1 py-px font-mono text-xs whitespace-nowrap text-ink-2">{children}</kbd>;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-md border border-danger/50 px-3 py-2 text-sm text-danger">
      {message}
    </div>
  );
}

export function Loading({ label = 'Chargement…' }: { label?: string }) {
  return <p className="p-4 text-sm text-ink-3">{label}</p>;
}

/** Barre de progression simple (une seule série : pas de légende, valeur en texte). */
export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="h-1 w-full overflow-hidden bg-panel-2" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Gabarit des pages hors cockpit : la zone défile sur toute la largeur, le contenu reste borné. */
export function Page({ children, width = 'max-w-5xl' }: { children: ReactNode; width?: string }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className={`mx-auto px-4 pt-7 pb-16 sm:px-8 sm:pt-10 ${width}`}>{children}</div>
    </div>
  );
}
