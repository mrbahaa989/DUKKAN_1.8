import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { SyncModule } from './sync/sync.module';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { InventoryModule } from './inventory/inventory.module';
import { SettingsModule } from './settings/settings.module';
import { ProductsModule } from './products/products.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { BranchesModule } from './branches/branches.module';
import { PartiesModule } from './parties/parties.module';
import { ReportsModule } from './reports/reports.module';
import { EtaModule } from './eta/eta.module';
import { DevicesModule } from './devices/devices.module';
@Module({ imports: [DatabaseModule, SyncModule, AuthModule, InventoryModule, SettingsModule, ProductsModule, SuppliersModule, BranchesModule, PartiesModule, ReportsModule, EtaModule, DevicesModule], controllers: [HealthController] })
export class AppModule {}
