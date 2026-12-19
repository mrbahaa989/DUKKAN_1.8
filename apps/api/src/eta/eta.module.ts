import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EtaController } from './eta.controller';
@Module({ imports:[AuthModule], controllers:[EtaController] }) export class EtaModule {}
