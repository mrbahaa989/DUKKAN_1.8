import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const migrationsDir = new URL('../migrations/', import.meta.url);
try {
  await pool.query(`create table if not exists schema_migrations (
    name text primary key, applied_at timestamptz not null default now()
  )`);
  const files = fs.readdirSync(migrationsDir).filter((f) => /^\d+_[a-z0-9_]+\.sql$/i.test(f)).sort();
  for (const file of files) {
    const exists = await pool.query('select 1 from schema_migrations where name=$1', [file]);
    if (exists.rowCount) { console.log(`Migration ${file} already applied`); continue; }
    const sql = fs.readFileSync(new URL(file, migrationsDir), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into schema_migrations(name) values($1)', [file]);
      await client.query('commit');
      console.log(`Migration ${file} applied`);
    } catch (error) {
      await client.query('rollback');
      throw new Error(`Migration ${file} failed: ${error.message}`, { cause: error });
    } finally { client.release(); }
  }
} finally { await pool.end(); }
