import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BranchesController } from './branches.controller';
@Module({ imports: [AuthModule], controllers: [BranchesController] })
export class BranchesModule {}
