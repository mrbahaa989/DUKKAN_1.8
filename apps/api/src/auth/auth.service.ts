import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { Inject } from '@nestjs/common';
import { PG_POOL } from '../database/database.module';
import { CreateUserDto, LoginDto, UpdateUserDto } from './dto';

const scryptAsync = promisify(scrypt);
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
async function passwordHash(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}
async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [algorithm, salt, expectedHex] = stored.split('$');
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/i.test(expectedHex ?? '')) return false;
  const actual = await scryptAsync(password, salt, 64) as Buffer;
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export interface AuthContext {
  userId: string; tenantId: string; branchId: string | null; username: string;
  displayName: string; sessionId: string; permissions: string[]; roleCodes: string[];
}

@Injectable()
export class AuthService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async login(dto: LoginDto, ipAddress = 'unknown') {
    const username = dto.username.trim().toLowerCase();
    const identityKey = sha256(`${dto.tenantId}:${username}:${ipAddress}`);
    const blocked = await this.pool.query('select blocked_until from auth_login_limits where identity_key=$1', [identityKey]);
    if (blocked.rows[0]?.blocked_until && new Date(blocked.rows[0].blocked_until).getTime() > Date.now()) {
      throw new UnauthorizedException('محاولات الدخول كثيرة. انتظر قليلًا ثم حاول مرة أخرى.');
    }
    const user = await this.pool.query(
      `select id,tenant_id,branch_id,username,display_name,password_hash,active
       from app_users where tenant_id=$1 and lower(username)=lower($2) limit 1`,
      [dto.tenantId, username],
    );
    const row = user.rows[0];
    const valid = Boolean(row?.active) && await passwordMatches(dto.password, row?.password_hash ?? '');
    if (!valid) {
      await this.pool.query(
        `insert into auth_login_limits(identity_key,window_started_at,attempts,blocked_until)
         values($1,now(),1,null)
         on conflict(identity_key) do update set
           attempts=case when auth_login_limits.window_started_at < now()-interval '15 minutes' then 1 else auth_login_limits.attempts+1 end,
           window_started_at=case when auth_login_limits.window_started_at < now()-interval '15 minutes' then now() else auth_login_limits.window_started_at end,
           blocked_until=case when (case when auth_login_limits.window_started_at < now()-interval '15 minutes' then 1 else auth_login_limits.attempts+1 end) >= 8 then now()+interval '15 minutes' else auth_login_limits.blocked_until end`,
        [identityKey],
      );
      throw new UnauthorizedException('اسم المستخدم أو كلمة المرور أو الشركة غير صحيحة.');
    }
    await this.pool.query('delete from auth_login_limits where identity_key=$1', [identityKey]);
    const token = randomBytes(32).toString('base64url');
    const session = await this.pool.query(
      `insert into auth_sessions(user_id,token_hash,expires_at)
       values($1,$2,now()+interval '12 hours') returning id,expires_at`,
      [row.id, sha256(token)],
    );
    const context = await this.loadUserContext(row.id, session.rows[0].id);
    const offlineGrant = await this.issueOfflineGrant(context);
    const settings = await this.pool.query('select currency,default_tax_rate from tenants where id=$1', [row.tenant_id]);
    return { accessToken: token, tokenType: 'Bearer', expiresAt: session.rows[0].expires_at, offlineGrant, offlineGrantHours: 72, settings: settings.rows[0], user: context };
  }

  async authenticate(token: string): Promise<AuthContext> {
    if (!token || token.length > 256) throw new UnauthorizedException('جلسة الدخول غير صالحة. سجل الدخول مرة أخرى.');
    const found = await this.pool.query(
      `select s.id as session_id,u.id,u.tenant_id,u.branch_id,u.username,u.display_name
       from auth_sessions s join app_users u on u.id=s.user_id
       where s.token_hash=$1 and s.revoked_at is null and s.expires_at>now() and u.active=true`,
      [sha256(token)],
    );
    if (!found.rowCount) throw new UnauthorizedException('انتهت جلسة الدخول أو تم إلغاؤها. سجل الدخول مرة أخرى.');
    const row = found.rows[0];
    await this.pool.query('update auth_sessions set last_used_at=now() where id=$1', [row.session_id]);
    return this.loadUserContext(row.id, row.session_id);
  }

  async logout(sessionId: string) {
    await this.pool.query('update auth_sessions set revoked_at=now() where id=$1 and revoked_at is null', [sessionId]);
    return { ok: true, message: 'تم تسجيل الخروج.' };
  }

  private grantSecret() {
    const secret = process.env.OFFLINE_GRANT_SECRET ?? '';
    if (secret.length < 32) throw new Error('OFFLINE_GRANT_SECRET must contain at least 32 characters');
    return secret;
  }

  private async issueOfflineGrant(context: AuthContext) {
    const grantId = randomBytes(16).toString('hex');
    const claims = { v: 1, gid: grantId, uid: context.userId, tid: context.tenantId, bid: context.branchId, exp: Math.floor(Date.now() / 1000) + 72 * 60 * 60 };
    const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signature = createHmac('sha256', this.grantSecret()).update(encoded).digest('base64url');
    const token = `${encoded}.${signature}`;
    await this.pool.query('insert into offline_grants(id,user_id,token_hash,expires_at) values($1,$2,$3,to_timestamp($4))', [grantId, context.userId, sha256(token), claims.exp]);
    return token;
  }

  async authorizeOfflineGrant(token: string, tenantId: string, branchId: string, requiredPermissions: string[]) {
    if (!token || token.length > 4096) throw new UnauthorizedException('تصريح العمل دون إنترنت غير موجود. سجّل دخول الموظف من جديد.');
    const parts = token.split('.');
    if (parts.length !== 2) throw new UnauthorizedException('تصريح العمل دون إنترنت غير صحيح.');
    const [encoded, provided] = parts;
    const expected = createHmac('sha256', this.grantSecret()).update(encoded).digest();
    let actual: Buffer;
    try { actual = Buffer.from(provided, 'base64url'); } catch { throw new UnauthorizedException('توقيع تصريح العمل دون إنترنت غير صحيح.'); }
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new UnauthorizedException('توقيع تصريح العمل دون إنترنت غير صحيح.');
    let claims: any;
    try { claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')); } catch { throw new UnauthorizedException('بيانات تصريح العمل دون إنترنت غير مفهومة.'); }
    if (claims.v !== 1 || !claims.uid || claims.tid !== tenantId || Number(claims.exp) <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('انتهت صلاحية تصريح العمل دون إنترنت أو لا يخص هذه الشركة. سجّل الدخول مجددًا عند توفر الاتصال.');
    }
    if (claims.bid && claims.bid !== branchId) throw new UnauthorizedException('الموظف غير مخول للعمل على هذا الفرع.');
    const grantRecord = await this.pool.query('select id from offline_grants where id=$1 and user_id=$2 and token_hash=$3 and revoked_at is null and expires_at>now()', [String(claims.gid ?? ''), String(claims.uid), sha256(token)]);
    if (!grantRecord.rowCount) throw new UnauthorizedException('تم إلغاء تصريح العمل دون إنترنت أو انتهت صلاحيته.');
    const context = await this.loadUserContext(String(claims.uid), 'offline-grant');
    if (context.tenantId !== tenantId || (context.branchId && context.branchId !== branchId) || (!context.branchId && !context.roleCodes.includes('owner'))) throw new UnauthorizedException('حساب الموظف غير مخول لهذا الفرع.');
    const granted = new Set(context.permissions);
    const missing = requiredPermissions.filter((permission) => !granted.has(permission));
    if (missing.length) throw new UnauthorizedException(`تم رفض العملية لعدم امتلاك الموظف الصلاحية: ${missing.join(', ')}`);
    return context;
  }

  async listUsers(tenantId: string, branchId: string | null) {
    const result = await this.pool.query(
      `select u.id,u.username,u.display_name,u.branch_id,u.active,u.created_at,
              coalesce(array_agg(r.code) filter(where r.code is not null),'{}') as roles
       from app_users u left join user_roles ur on ur.user_id=u.id left join roles r on r.id=ur.role_id
       where u.tenant_id=$1 and ($2::uuid is null or u.branch_id=$2) group by u.id order by u.created_at`, [tenantId, branchId],
    );
    return result.rows;
  }

  async createUser(actor: AuthContext, dto: CreateUserDto) {
    const assignedBranchId = dto.branchId ?? actor.branchId;
    if (dto.roleCode !== 'owner' && !assignedBranchId) throw new BadRequestException('يجب تحديد فرع للمدير أو الكاشير حتى لا يمتلك صلاحيات عامة على كل الفروع.');
    if (assignedBranchId) {
      const branch = await this.pool.query('select 1 from branches where id=$1 and tenant_id=$2 and active=true', [assignedBranchId, actor.tenantId]);
      if (!branch.rowCount) throw new BadRequestException('الفرع المحدد غير موجود أو غير تابع للشركة.');
      if (actor.branchId && actor.branchId !== assignedBranchId) throw new BadRequestException('لا يمكنك إنشاء مستخدم لفرع آخر.');
    }
    const role = await this.pool.query('select id from roles where tenant_id=$1 and code=$2', [actor.tenantId, dto.roleCode]);
    if (!role.rowCount) throw new BadRequestException('الدور المحدد غير موجود في هذه الشركة.');
    if (dto.roleCode === 'owner' && !actor.roleCodes.includes('owner')) throw new BadRequestException('لا يمكن إلا لمالك الشركة إنشاء حساب مالك آخر.');
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const user = await client.query(
        `insert into app_users(tenant_id,branch_id,username,display_name,password_hash)
         values($1,$2,$3,$4,$5) returning id,username,display_name,branch_id,active`,
        [actor.tenantId, assignedBranchId, dto.username.trim().toLowerCase(), dto.displayName.trim(), await passwordHash(dto.password)],
      );
      await client.query('insert into user_roles(user_id,role_id) values($1,$2)', [user.rows[0].id, role.rows[0].id]);
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'user.created','user',$4,$5)`,
        [actor.tenantId, actor.branchId, actor.userId, user.rows[0].id, JSON.stringify({ username: user.rows[0].username, roleCode: dto.roleCode })],
      );
      await client.query('commit');
      return { ...user.rows[0], roles: [dto.roleCode] };
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }

  async updateUser(actor: AuthContext, targetId: string, dto: UpdateUserDto) {
    if (actor.userId === targetId && dto.active === false) throw new BadRequestException('لا يمكنك إيقاف حسابك أثناء استخدامه.');
    const target = await this.pool.query(
      `select u.id,u.branch_id,u.active,coalesce(array_agg(r.code) filter(where r.code is not null),'{}') as role_codes
       from app_users u left join user_roles ur on ur.user_id=u.id left join roles r on r.id=ur.role_id
       where u.id=$1 and u.tenant_id=$2 group by u.id`, [targetId, actor.tenantId],
    );
    if (!target.rowCount) throw new BadRequestException('المستخدم غير موجود.');
    if (actor.branchId && target.rows[0].branch_id !== actor.branchId) throw new BadRequestException('لا يمكنك تعديل مستخدم تابع لفرع آخر.');
    const targetIsOwner = (target.rows[0].role_codes as string[]).includes('owner');
    const nextBranchId = dto.branchId === undefined ? target.rows[0].branch_id : dto.branchId;
    const nextRoleCode = dto.roleCode ?? (targetIsOwner ? 'owner' : (target.rows[0].role_codes as string[])[0]);
    if (nextRoleCode !== 'owner' && !nextBranchId) throw new BadRequestException('يجب تعيين فرع للمدير أو الكاشير قبل حفظ التغيير.');
    if (dto.branchId) {
      const branch = await this.pool.query('select 1 from branches where id=$1 and tenant_id=$2 and active=true', [dto.branchId, actor.tenantId]);
      if (!branch.rowCount) throw new BadRequestException('الفرع المحدد غير موجود أو غير نشط في هذه الشركة.');
      if (actor.branchId && actor.branchId !== dto.branchId) throw new BadRequestException('لا يمكنك نقل مستخدم إلى فرع آخر.');
    }
    if (targetIsOwner && (dto.active === false || (dto.roleCode && dto.roleCode !== 'owner'))) {
      const owners = await this.pool.query(
        `select count(*)::int as total from app_users u join user_roles ur on ur.user_id=u.id join roles r on r.id=ur.role_id
         where u.tenant_id=$1 and u.active=true and r.code='owner'`, [actor.tenantId],
      );
      if (Number(owners.rows[0].total) <= 1) throw new BadRequestException('لا يمكن إيقاف أو تخفيض صلاحية آخر مالك نشط للشركة.');
    }
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      if (targetIsOwner && (dto.active === false || (dto.roleCode && dto.roleCode !== 'owner'))) {
        // Serialize owner demotions/deactivations per tenant to prevent two concurrent requests from removing every owner.
        await client.query('select id from tenants where id=$1 for update', [actor.tenantId]);
        const ownersNow = await client.query(
          `select count(*)::int as total from app_users u join user_roles ur on ur.user_id=u.id join roles r on r.id=ur.role_id
           where u.tenant_id=$1 and u.active=true and r.code='owner'`, [actor.tenantId],
        );
        if (Number(ownersNow.rows[0].total) <= 1) throw new BadRequestException('لا يمكن إيقاف أو تخفيض صلاحية آخر مالك نشط للشركة.');
      }
      if (dto.branchId !== undefined && dto.branchId !== target.rows[0].branch_id) {
        await client.query('update app_users set branch_id=$1 where id=$2', [dto.branchId, targetId]);
        await client.query('update auth_sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
        await client.query('update offline_grants set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
      }
      if (dto.active !== undefined) {
        await client.query('update app_users set active=$1 where id=$2', [dto.active, targetId]);
        if (!dto.active) {
          await client.query('update auth_sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
          await client.query('update offline_grants set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
        }
      }
      if (dto.password) {
        await client.query('update app_users set password_hash=$1 where id=$2', [await passwordHash(dto.password), targetId]);
        await client.query('update auth_sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
        await client.query('update offline_grants set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
      }
      if (dto.roleCode) {
        if (dto.roleCode === 'owner' && !actor.roleCodes.includes('owner')) throw new BadRequestException('لا يمكن إلا لمالك الشركة ترقية مستخدم إلى مالك.');
        const role = await client.query('select id from roles where tenant_id=$1 and code=$2', [actor.tenantId, dto.roleCode]);
        if (!role.rowCount) throw new BadRequestException('الدور المحدد غير موجود.');
        await client.query('delete from user_roles where user_id=$1', [targetId]);
        await client.query('insert into user_roles(user_id,role_id) values($1,$2)', [targetId, role.rows[0].id]);
        await client.query('update auth_sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
        await client.query('update offline_grants set revoked_at=now() where user_id=$1 and revoked_at is null', [targetId]);
      }
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'user.updated','user',$4,$5)`,
        [actor.tenantId, actor.branchId, actor.userId, targetId, JSON.stringify({ active: dto.active, passwordChanged: Boolean(dto.password), roleCode: dto.roleCode, branchId: dto.branchId })],
      );
      await client.query('commit');
      return { ok: true, message: 'تم تحديث بيانات المستخدم.' };
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }

  private async loadUserContext(userId: string, sessionId: string): Promise<AuthContext> {
    const result = await this.pool.query(
      `select u.id as user_id,u.tenant_id,u.branch_id,u.username,u.display_name,
              coalesce(array_agg(distinct rp.permission_code) filter(where rp.permission_code is not null),'{}') as permissions,
              coalesce(array_agg(distinct r.code) filter(where r.code is not null),'{}') as role_codes
       from app_users u left join user_roles ur on ur.user_id=u.id left join roles r on r.id=ur.role_id
       left join role_permissions rp on rp.role_id=ur.role_id
       where u.id=$1 and u.active=true group by u.id`, [userId],
    );
    const row = result.rows[0];
    if (!row) throw new UnauthorizedException('المستخدم غير موجود.');
    return { userId: row.user_id, tenantId: row.tenant_id, branchId: row.branch_id, username: row.username,
      displayName: row.display_name, sessionId, permissions: row.permissions ?? [], roleCodes: row.role_codes ?? [] };
  }
}
