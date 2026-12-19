import { Global, Module } from '@nestjs/common';
import { Pool } from 'pg';
export const PG_POOL = 'PG_POOL';
@Global()
@Module({ providers: [{ provide: PG_POOL, useFactory: () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required');
  return new Pool({ connectionString, max: Number(process.env.PG_POOL_MAX ?? 10), ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: true } : undefined, statement_timeout: 15000, idleTimeoutMillis: 30000 });
} }], exports: [PG_POOL] })
export class DatabaseModule {}
