import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PartiesController } from './parties.controller';
@Module({ imports:[AuthModule], controllers:[PartiesController] }) export class PartiesModule {}
