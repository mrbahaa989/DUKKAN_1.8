import { Body, Controller, Get, Headers, Post, Query, UnauthorizedException } from '@nestjs/common';
import { PushDto } from './dto';
import { SyncService } from './sync.service';
@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}
  private token(h?: string) { if (!h?.startsWith('Bearer ')) throw new UnauthorizedException('Device token required'); return h.slice(7); }
  @Post('push') push(@Headers('authorization') auth: string, @Body() body: PushDto) { return this.sync.push(this.token(auth), body); }
  @Get('pull') pull(@Headers('authorization') auth: string, @Query('deviceId') deviceId: string, @Query('after') after = '0') { return this.sync.pull(this.token(auth), deviceId, Number(after)); }
  @Get('catalog') catalog(@Headers('authorization') auth: string, @Query('deviceId') deviceId: string, @Query('after') after = '') { return this.sync.catalog(this.token(auth), deviceId, after); }
  @Get('status') status(@Headers('authorization') auth: string, @Query('deviceId') deviceId: string) { return this.sync.status(this.token(auth), deviceId); }
}
