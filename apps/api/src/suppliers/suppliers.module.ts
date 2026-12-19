import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SuppliersController } from './suppliers.controller';
@Module({ imports: [AuthModule], controllers: [SuppliersController] })
export class SuppliersModule {}
