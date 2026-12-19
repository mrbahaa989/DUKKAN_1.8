import { Body, Controller, Get, Ip, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { CreateUserDto, LoginDto, UpdateUserDto } from './dto';
import { SessionAuthGuard, PermissionsGuard } from './auth.guard';
import { RequirePermissions } from './permissions';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login') login(@Body() dto: LoginDto, @Ip() ip: string) { return this.auth.login(dto, ip); }

  @UseGuards(SessionAuthGuard)
  @Post('logout') logout(@Req() req: any) { return this.auth.logout(req.auth.sessionId); }

  @UseGuards(SessionAuthGuard)
  @Get('me') me(@Req() req: any) { return req.auth; }

  @UseGuards(SessionAuthGuard, PermissionsGuard)
  @RequirePermissions('users.manage')
  @Get('users') users(@Req() req: any) { return this.auth.listUsers(req.auth.tenantId, req.auth.branchId); }

  @UseGuards(SessionAuthGuard, PermissionsGuard)
  @RequirePermissions('users.manage')
  @Post('users') createUser(@Req() req: any, @Body() dto: CreateUserDto) { return this.auth.createUser(req.auth, dto); }

  @UseGuards(SessionAuthGuard, PermissionsGuard)
  @RequirePermissions('users.manage')
  @Patch('users/:id') updateUser(@Req() request: any, @Body() dto: UpdateUserDto) {
    return this.auth.updateUser(request.auth, request.params.id, dto);
  }
}
