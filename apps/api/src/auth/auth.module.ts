import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PermissionsGuard, SessionAuthGuard } from './auth.guard';
@Module({ controllers: [AuthController], providers: [AuthService, SessionAuthGuard, PermissionsGuard], exports: [AuthService, SessionAuthGuard, PermissionsGuard] })
export class AuthModule {}
