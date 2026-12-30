import { Module } from '@nestjs/common';

import { ActivityModule } from '../activity/activity.module';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { TenancyModule } from '../tenancy/tenancy.module';

import { PlatformAdminController } from './platform-admin.controller';
import { PlatformStatsService } from './platform-stats.service';
import { SupportService } from './support.service';
import { TenantsService } from './tenants.service';

/** Admin-Bereich der Plattform: Mandantenverwaltung, Support-Zugriff, Kennzahlen. */
@Module({
  imports: [ActivityModule, AuthModule, FilesModule, OrganizationsModule, TenancyModule],
  controllers: [PlatformAdminController],
  providers: [TenantsService, SupportService, PlatformStatsService],
  exports: [SupportService],
})
export class PlatformAdminModule {}
