import { createRequire } from 'node:module';
import type * as NodeSqlite from 'node:sqlite';
import type { DatabaseSync as DatabaseSyncType, StatementSync, SQLInputValue } from 'node:sqlite';

/**
 * Adaptateur minimal qui expose `node:sqlite` (module intégré à Node ≥ 22.16, AUCUNE compilation
 * native) avec l'interface de `better-sqlite3` attendue par le driver Drizzle :
 * prepare() → run/all/get/raw(), transaction(fn).deferred|immediate|exclusive(), pragma(), close().
 */

// node:sqlite affiche un avertissement « experimental » à son premier chargement : on le masque,
// lui seul, avant de charger le module (createRequire évite aussi le hoisting d'un import statique).
const originalEmitWarning = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
  const text = typeof warning === 'string' ? warning : warning.message;
  if (/SQLite is an experimental feature/i.test(text)) return;
  return (originalEmitWarning as (...a: unknown[]) => void)(warning, ...args);
}) as typeof process.emitWarning;
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof NodeSqlite;

type Params = SQLInputValue[];

class Statement {
  private rawStmt: StatementSync | null = null;

  constructor(
    private readonly db: DatabaseSyncType,
    private readonly sql: string,
    private readonly stmt: StatementSync,
  ) {}

  run(...params: Params): { changes: number | bigint; lastInsertRowid: number | bigint } {
    return this.stmt.run(...params);
  }

  all(...params: Params): unknown[] {
    return this.stmt.all(...params);
  }

  get(...params: Params): unknown {
    return this.stmt.get(...params);
  }

  /** Mode « tableaux » : statement distinct pour ne pas modifier le mode du statement objet. */
  raw(): { all: (...p: Params) => unknown[]; get: (...p: Params) => unknown } {
    if (!this.rawStmt) {
      this.rawStmt = this.db.prepare(this.sql);
      this.rawStmt.setReturnArrays(true);
    }
    const s = this.rawStmt;
    return { all: (...p) => s.all(...p), get: (...p) => s.get(...p) };
  }
}

type TxFn<T> = ((...args: unknown[]) => T) & {
  deferred: (...args: unknown[]) => T;
  immediate: (...args: unknown[]) => T;
  exclusive: (...args: unknown[]) => T;
};

export class NodeSqliteClient {
  readonly db: DatabaseSyncType;
  private depth = 0;
  private savepointSeq = 0;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
  }

  prepare(sql: string): Statement {
    return new Statement(this.db, sql, this.db.prepare(sql));
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  /** Équivalent de better-sqlite3 `db.pragma('x = y')`. */
  pragma(statement: string): unknown[] {
    return this.db.prepare(`PRAGMA ${statement}`).all();
  }

  /** Transactions imbriquables (SAVEPOINT au-delà du premier niveau), comme better-sqlite3. */
  transaction<T>(fn: (...args: unknown[]) => T): TxFn<T> {
    const wrap =
      (mode: 'DEFERRED' | 'IMMEDIATE' | 'EXCLUSIVE') =>
      (...args: unknown[]): T => {
        const nested = this.depth > 0;
        const savepoint = `mjh_sp_${++this.savepointSeq}`;
        this.db.exec(nested ? `SAVEPOINT ${savepoint}` : `BEGIN ${mode}`);
        this.depth++;
        try {
          const result = fn(...args);
          this.depth--;
          this.db.exec(nested ? `RELEASE ${savepoint}` : 'COMMIT');
          return result;
        } catch (err) {
          this.depth--;
          this.db.exec(nested ? `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}` : 'ROLLBACK');
          throw err;
        }
      };
    const tx = wrap('DEFERRED') as TxFn<T>;
    tx.deferred = wrap('DEFERRED');
    tx.immediate = wrap('IMMEDIATE');
    tx.exclusive = wrap('EXCLUSIVE');
    return tx;
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }
}
