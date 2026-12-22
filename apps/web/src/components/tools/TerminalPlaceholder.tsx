export function TerminalPlaceholder() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-dashed border-line p-6 text-center">
        <p className="font-mono text-sm text-accent">$ attackbox --status</p>
        <p className="mt-2 text-sm text-ink-2">
          Le terminal Kali (xterm.js ⇄ WebSocket ⇄ conteneur Docker isolé sur <code>lab_net</code>) arrive en <strong>Phase 2</strong>.
        </p>
      </div>
    </div>
  );
}
