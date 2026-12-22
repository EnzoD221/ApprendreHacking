'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { HintResult, SolutionResult, SubmitResult, TaskView } from '@mjh/shared';
import { Markdown } from '@/components/Markdown';
import { Badge, Button } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

export interface TaskCardHandle {
  focusAnswer: () => void;
  nextHint: () => void;
}

interface Props {
  task: TaskView;
  active: boolean;
  onActivate: () => void;
  onChanged: () => void;
}

export const TaskCard = forwardRef<TaskCardHandle, Props>(function TaskCard({ task, active, onActivate, onChanged }, ref) {
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'ko' | 'decoy' | 'error'; text: string } | null>(null);
  const [confirmSolution, setConfirmSolution] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const solved = task.status === 'solved';

  const submit = async () => {
    if (!answer.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.post<SubmitResult>(`/tasks/${task.id}/submit`, { answer });
      setFeedback({
        tone: r.correct ? 'ok' : r.decoy ? 'decoy' : 'ko',
        text: r.correct ? `${r.message} +${r.xpEarned} XP` : r.message,
      });
      if (r.correct) {
        setAnswer('');
        onChanged();
      }
    } catch (e) {
      setFeedback({ tone: 'error', text: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const hint = async () => {
    if (task.nextHintCost === null || busy) return;
    setBusy(true);
    try {
      await api.post<HintResult>(`/tasks/${task.id}/hint`);
      onChanged();
    } catch (e) {
      setFeedback({ tone: 'error', text: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const showSolution = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.post<SolutionResult>(`/tasks/${task.id}/solution`);
      setConfirmSolution(false);
      onChanged();
    } catch (e) {
      setFeedback({ tone: 'error', text: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  useImperativeHandle(ref, () => ({ focusAnswer: () => input.current?.focus(), nextHint: () => void hint() }));

  const toneClass = {
    ok: 'bg-ok/10 text-ok',
    ko: 'bg-danger/10 text-danger',
    decoy: 'bg-warn/10 text-warn',
    error: 'bg-danger/10 text-danger',
  };

  return (
    <article
      id={`task-${task.key}`}
      onFocusCapture={onActivate}
      onClick={onActivate}
      className="border-t border-line py-6"
    >
      <header className="mb-2 flex items-baseline gap-2.5">
        <span className={`w-4 shrink-0 font-semibold tabular-nums ${solved ? 'text-ok' : active ? 'text-accent' : 'text-ink-3'}`}>
          {solved ? '✓' : task.position}
        </span>
        <h3 className="flex-1 text-lg font-semibold">{task.title}</h3>
        <Badge tone={solved ? 'ok' : 'neutral'}>{solved ? `${task.xpEarned}/${task.xp} XP` : `${task.xp} XP`}</Badge>
      </header>

      <Markdown>{task.bodyMd}</Markdown>

      {task.hintsRevealed.length > 0 && (
        <ol className="mt-4 max-w-[44rem] space-y-2 border-l border-ink-3 pl-3">
          {task.hintsRevealed.map((h, i) => (
            <li key={i} className="text-sm text-ink-2">
              <span className="mr-1.5 font-medium text-ink">Indice {i + 1} (−{h.xpCost} XP)</span>
              {h.text}
            </li>
          ))}
        </ol>
      )}

      {!solved && task.answerType !== 'none' && (
        <form
          className="mt-4 flex max-w-[44rem] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            ref={input}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.ctrlKey) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={task.answerPlaceholder ?? 'Ta réponse'}
            aria-label={`Réponse à la tâche ${task.position}`}
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-md border border-line bg-well px-3 py-1.5 font-mono text-sm placeholder:text-ink-3"
          />
          <Button type="submit" variant="primary" disabled={busy || !answer.trim()}>
            Valider
          </Button>
        </form>
      )}

      {!solved && (
        <div className="mt-2 flex min-h-6 max-w-[44rem] flex-wrap items-center justify-between gap-x-3 text-sm text-ink-3">
          <span>
            {task.attempts > 0 && `${task.attempts} tentative${task.attempts > 1 ? 's' : ''} · `}
            {task.hintsRevealed.length} sur {task.hintsTotal} indices
          </span>
          {task.nextHintCost !== null && (
            <Button variant="ghost" size="sm" onClick={() => void hint()} disabled={busy} title="Alt+H">
              Indice suivant (−{task.nextHintCost} XP)
            </Button>
          )}
          {task.nextHintCost === null && task.solutionAvailable && !task.solutionRevealed && !confirmSolution && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmSolution(true)} disabled={busy}>
              Voir la solution
            </Button>
          )}
        </div>
      )}

      {!solved && task.hasSolution && !task.solutionAvailable && task.hintsTotal > 0 && (
        <p className="mt-1 text-sm text-ink-3">Le corrigé se débloque après le dernier indice.</p>
      )}

      {confirmSolution && !task.solutionRevealed && (
        <div role="alertdialog" aria-label="Confirmer l'affichage du corrigé" className="mt-3 max-w-[44rem] rounded-md bg-panel-2 p-3 text-sm">
          <p>
            Le corrigé donne la démarche et la réponse. Tu pourras quand même valider la tâche pour avancer, mais elle ne
            rapportera <strong>aucun XP</strong>.
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="primary" onClick={() => void showSolution()} disabled={busy}>
              Afficher le corrigé
            </Button>
            <Button variant="ghost" onClick={() => setConfirmSolution(false)} disabled={busy}>
              Je cherche encore
            </Button>
          </div>
        </div>
      )}

      {feedback && (
        <p role="status" className={`mt-3 rounded-md px-3 py-2 text-sm ${toneClass[feedback.tone]}`}>
          {feedback.tone === 'decoy' && <strong>Piste trompeuse : </strong>}
          {feedback.text}
        </p>
      )}

      {task.solutionMd && (
        <details className="mt-4" open={!solved || active}>
          <summary className="font-medium text-ink-2 hover:text-ink">Corrigé</summary>
          <div className="mt-2">
            <Markdown>{task.solutionMd}</Markdown>
          </div>
        </details>
      )}

      {solved && task.hasSolution && !task.solutionRevealed && (
        <div className="mt-2 -ml-2">
          <Button variant="ghost" size="sm" onClick={() => void showSolution()} disabled={busy}>
            Comparer avec le corrigé
          </Button>
        </div>
      )}

      {solved && task.whyMd && (
        <details className="mt-4" open={active}>
          <summary className="font-medium text-ink-2 hover:text-ink">Comprendre le pourquoi</summary>
          <div className="mt-2">
            <Markdown>{task.whyMd}</Markdown>
          </div>
        </details>
      )}
    </article>
  );
});
