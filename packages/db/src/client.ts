import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { BetterSQLiteSession } from 'drizzle-orm/better-sqlite3/session';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { createTableRelationsHelpers, extractTablesRelationalConfig } from 'drizzle-orm/relations';
import { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core/db';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core/dialect';
import * as schema from './schema.ts';
import { NodeSqliteClient } from './node-sqlite.ts';
import { MIGRATIONS_DIR, defaultDbPath } from './paths.ts';

/**
 * Base SQLite via `node:sqlite` (intégré à Node, aucune dépendance native à compiler)
 * branchée sur le moteur synchrone de Drizzle (celui de son driver better-sqlite3,
 * dont on réutilise la session sans importer le paquet better-sqlite3).
 */
export type Db = BaseSQLiteDatabase<'sync', unknown, typeof schema> & { $client: NodeSqliteClient };

/** Identifiant de l'unique profil local. */
export const LOCAL_PROFILE_ID = 1;

export interface OpenDbOptions {
  /** Chemin du fichier SQLite, ou ':memory:' pour les tests. */
  path?: string;
  /** Applique les migrations en attente à l'ouverture. */
  migrate?: boolean;
}

export function openDb(options: OpenDbOptions = {}): Db {
  const path = options.path ?? defaultDbPath();
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const client = new NodeSqliteClient(path);
  client.pragma('journal_mode = WAL');
  client.pragma('foreign_keys = ON');
  client.pragma('busy_timeout = 5000');

  const dialect = new SQLiteSyncDialect();
  const tables = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const relational = { fullSchema: schema, schema: tables.tables, tableNamesMap: tables.tableNamesMap };
  // La session attend un client « à la better-sqlite3 » : c'est exactement ce que fournit l'adaptateur.
  const session = new BetterSQLiteSession(client as never, dialect, relational, {});
  const db = new BaseSQLiteDatabase('sync', dialect, session as never, relational) as unknown as Db;
  db.$client = client;

  if (options.migrate) runMigrations(db);
  return db;
}

export function runMigrations(db: Db): void {
  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR });
  const internals = db as unknown as { dialect: SQLiteSyncDialect; session: never };
  internals.dialect.migrate(migrations, internals.session, { migrationsFolder: MIGRATIONS_DIR });
  // Garantit l'existence du profil local (application mono-utilisateur).
  db.insert(schema.profile).values({ id: LOCAL_PROFILE_ID }).onConflictDoNothing().run();
}
