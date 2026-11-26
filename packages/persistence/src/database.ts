import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { AppError } from '@scanner/shared';
import { migrations } from './migrations/index.js';

export type Db = Database.Database;

export function openDatabase(databaseFile: string): Db {
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });

  let db: Db;
  try {
    db = new Database(databaseFile);
  } catch (cause) {
    throw new AppError('PERSISTENCE_ERROR', 'Cannot open the local database', {
      databaseFile,
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

export function runMigrations(db: Db): number {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version    INTEGER PRIMARY KEY,
       name       TEXT NOT NULL,
       applied_at TEXT NOT NULL
     )`,
  );

  const applied = new Set(
    db
      .prepare('SELECT version FROM schema_migrations')
      .all()
      .map((row) => (row as { version: number }).version),
  );

  let count = 0;
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
    })();
    count += 1;
  }
  return count;
}
