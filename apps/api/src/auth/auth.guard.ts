import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service';
import { REQUIRED_PERMISSIONS } from './permissions';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header = request.headers?.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('سجل الدخول أولًا.');
    request.auth = await this.auth.authenticate(header.slice(7));
    return true;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [context.getHandler(), context.getClass()]) ?? [];
    if (!required.length) return true;
    const request = context.switchToHttp().getRequest();
    const granted = new Set<string>(request.auth?.permissions ?? []);
    const missing = required.filter((permission) => !granted.has(permission));
    if (missing.length) throw new ForbiddenException(`ليست لديك صلاحية تنفيذ هذه العملية. الصلاحية المطلوبة: ${missing.join(', ')}`);
    return true;
  }
}
