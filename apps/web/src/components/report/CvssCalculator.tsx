'use client';

import { useMemo, useState } from 'react';
import {
  buildCvss4Vector,
  CVSS4_METRICS,
  CVSS4_SEVERITY_LABELS,
  parseCvss4,
  tryScoreCvss4,
  type Cvss4Severity,
} from '@mjh/shared';

export const SEVERITY_TONE: Record<Cvss4Severity, string> = {
  None: 'text-ink-3',
  Low: 'text-ink-2',
  Medium: 'text-warn',
  High: 'text-danger',
  Critical: 'bg-danger px-1 text-well',
};

export function SeverityBadge({ severity, score }: { severity: Cvss4Severity; score?: number }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm text-xs font-semibold ${SEVERITY_TONE[severity]}`}
    >
      {score !== undefined && <span className="font-mono">{score.toFixed(1)}</span>}
      {CVSS4_SEVERITY_LABELS[severity]}
    </span>
  );
}

const GROUP_LABELS = {
  base: 'Métriques de base (obligatoires)',
  threat: 'Menace (facultatif)',
  environmental: 'Environnement (facultatif)',
  supplemental: 'Supplémentaires (sans effet sur le score)',
} as const;

/**
 * Calculateur CVSS 4.0 (moteur officiel porté dans @mjh/shared, vérifié sur 600 vecteurs de référence).
 * Contrôlé : la valeur est le vecteur, chaque clic produit un nouveau vecteur normalisé.
 */
export function CvssCalculator({
  vector,
  onChange,
}: {
  vector: string;
  onChange: (v: string) => void;
}) {
  const [showOptional, setShowOptional] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const metrics = useMemo(() => {
    try {
      return parseCvss4(vector);
    } catch {
      return {} as Record<string, string>;
    }
  }, [vector]);
  const result = tryScoreCvss4(vector);

  const set = (key: string, value: string) => {
    const next = { ...metrics, [key]: value };
    if (value === 'X') delete next[key];
    onChange(buildCvss4Vector(next));
  };

  const groups = (
    showOptional ? ['base', 'threat', 'environmental', 'supplemental'] : ['base']
  ) as (keyof typeof GROUP_LABELS)[];

  return (
    <div className="space-y-2 text-xs" aria-label="Calculateur CVSS 4.0">
      <div className="flex flex-wrap items-center gap-2">
        {result ? (
          <SeverityBadge severity={result.severity} score={result.score} />
        ) : (
          <span className="text-danger">Vecteur incomplet ou invalide</span>
        )}
        {result && (
          <span className="text-ink-3">
            {result.nomenclature} · macro-vecteur {result.macroVector}
          </span>
        )}
      </div>
      <input
        aria-label="Vecteur CVSS 4.0"
        value={text ?? vector}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== null && tryScoreCvss4(text.trim()))
            onChange(tryScoreCvss4(text.trim())!.vector);
          setText(null);
        }}
        spellCheck={false}
        className={`w-full rounded-md border bg-panel px-2 py-1 font-mono ${text !== null && !tryScoreCvss4(text.trim()) ? 'border-danger' : 'border-line'}`}
      />
      {groups.map((g) => (
        <fieldset key={g} className="border-t border-line pt-2">
          <legend className="pr-2 text-ink-3">{GROUP_LABELS[g]}</legend>
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {CVSS4_METRICS.filter((m) => m.group === g).map((m) => {
              const current = metrics[m.key] ?? 'X';
              return (
                <div key={m.key} role="radiogroup" aria-label={`${m.label} (${m.key})`}>
                  <span className="mb-0.5 block text-ink-2">
                    {m.label} <span className="font-mono text-ink-3">{m.key}</span>
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {m.values.map((v) => (
                      <button
                        key={v.v}
                        type="button"
                        role="radio"
                        aria-checked={current === v.v}
                        onClick={() => set(m.key, v.v)}
                        className={`rounded-md border px-1.5 py-0.5 ${current === v.v ? 'border-accent bg-accent text-accent-ink' : 'border-line text-ink-2 hover:border-ink-3 hover:text-ink'}`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="text-accent hover:underline"
        onClick={() => setShowOptional(!showOptional)}
      >
        {showOptional ? 'Masquer' : 'Afficher'} les métriques facultatives
      </button>
    </div>
  );
}
