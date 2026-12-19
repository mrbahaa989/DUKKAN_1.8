import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './database/database.module';
import { checkDatabase } from './domain/health-check.cjs';

@Controller('health')
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Liveness: confirms the Node/Nest process is responding, without depending on PostgreSQL.
  @Get('live')
  live() {
    return { ok: true, service: 'dukkan-api', status: 'alive', timestamp: new Date().toISOString() };
  }

  // Readiness: a deployment must not receive traffic until its database is reachable.
  @Get()
  async health() {
    const database = await checkDatabase(this.pool);
    if (database.ready) {
      return { ok: true, service: 'dukkan-api', status: 'ready', dependencies: { postgres: 'ready' }, timestamp: new Date().toISOString() };
    } else {
      throw new ServiceUnavailableException({
        ok: false,
        service: 'dukkan-api',
        status: 'not_ready',
        dependencies: { postgres: 'unavailable' },
        message: 'قاعدة البيانات غير متاحة؛ لن يستقبل النظام عمليات جديدة حتى عودة الاتصال.',
      });
    }
  }
}
