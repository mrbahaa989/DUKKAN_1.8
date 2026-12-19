import pg from 'pg';
import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const required = ['DATABASE_URL','TENANT_ID','OWNER_USERNAME','OWNER_PASSWORD','OWNER_NAME'];
for (const key of required) if (!process.env[key]) throw new Error(`${key} is required`);
if (process.env.OWNER_PASSWORD.length < 12) throw new Error('OWNER_PASSWORD must be at least 12 characters');
const scryptAsync = promisify(scrypt);
const salt = randomBytes(16).toString('hex');
const derived = await scryptAsync(process.env.OWNER_PASSWORD, salt, 64);
const passwordHash = `scrypt$${salt}$${Buffer.from(derived).toString('hex')}`;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const tenant = await client.query('select id from tenants where id=$1', [process.env.TENANT_ID]);
    if (!tenant.rowCount) throw new Error('TENANT_ID does not exist');
    const role = await client.query("select id from roles where tenant_id=$1 and code='owner'", [process.env.TENANT_ID]);
    if (!role.rowCount) throw new Error('Owner role missing; run database migrations first');
    const username = process.env.OWNER_USERNAME.trim().toLowerCase();
    const user = await client.query(
      `insert into app_users(tenant_id,username,display_name,password_hash)
       values($1,$2,$3,$4) returning id`,
      [process.env.TENANT_ID, username, process.env.OWNER_NAME.trim(), passwordHash],
    );
    await client.query('insert into user_roles(user_id,role_id) values($1,$2)', [user.rows[0].id, role.rows[0].id]);
    console.log(`Owner user created: ${user.rows[0].id} (${username})`);
    console.log('Store the credentials safely. The password is not printed or stored in plaintext.');
    await client.query('commit');
  } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
} finally { await pool.end(); }
