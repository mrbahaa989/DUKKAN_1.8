import pg from 'pg';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
const { Pool } = pg;
const { DATABASE_URL, TENANT_ID, BRANCH_ID, DEVICE_NAME = 'Dukkan POS' } = process.env;
if (!DATABASE_URL || !TENANT_ID || !BRANCH_ID) throw new Error('DATABASE_URL, TENANT_ID and BRANCH_ID are required');
const deviceId = randomUUID();
const token = randomBytes(32).toString('base64url');
const tokenHash = createHash('sha256').update(token).digest('hex');
const pool = new Pool({ connectionString: DATABASE_URL });
try {
  await pool.query('insert into devices(id,tenant_id,branch_id,name,token_hash) values($1,$2,$3,$4,$5)', [deviceId,TENANT_ID,BRANCH_ID,DEVICE_NAME,tokenHash]);
  process.stdout.write(JSON.stringify({ deviceId, deviceToken: token, warning: 'Copy this token into the device secure settings now. It cannot be retrieved later.' }, null, 2) + '\n');
} finally { await pool.end(); }
