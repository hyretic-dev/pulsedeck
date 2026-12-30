import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { PlatformAdminGuard } from '../activity/platform-admin.guard';
import { AuthService } from '../auth/auth.service';
import { LOGIN_RATE_LIMITER } from '../auth/auth.tokens';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { begrenzePasswortabfrage, type RateLimiter } from '../auth/rate-limiter';
import { Sicherheitsereignis } from '../http/sicherheitsereignis.interceptor';
import { CurrentUserId } from '../tenancy/request-context';

import { AnonymizeTenantDto, ChangeAdminEmailDto, CreateTenantDto, StartSupportDto, UpdateTenantDto } from './dto/platform-admin.dto';
import { PlatformStatsService } from './platform-stats.service';
import { SupportService } from './support.service';
import { TenantsService } from './tenants.service';

/** Admin-Bereich (`/admin` im Frontend): Mandanten, Support-Zugriff, Kennzahlen und das eigene Admin-Konto. */
@ApiTags('platform')
@ApiBearerAuth()
@Controller('platform')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class PlatformAdminController {
  constructor(
    private readonly mandanten: TenantsService,
    private readonly support: SupportService,
    private readonly zahlen: PlatformStatsService,
    private readonly auth: AuthService,
    @Inject(LOGIN_RATE_LIMITER) private readonly loginLimiter: RateLimiter
  ) {}

  @Get('overview')
  uebersicht() {
    return this.zahlen.uebersicht();
  }

  @Get('kpis')
  async kennzahlen() {
    const [tenants, acquisition, polls] = await Promise.all([this.zahlen.kennzahlen(), this.zahlen.herkunft(), this.zahlen.umfragen()]);
    return { tenants, acquisition, polls };
  }

  @Get('tenants')
  liste() {
    return this.mandanten.liste();
  }

  @Post('tenants')
  @Sicherheitsereignis({ erfolg: 'admin.tenant_created' })
  anlegen(@CurrentUserId() userId: string, @Body() dto: CreateTenantDto) {
    return this.mandanten.anlegen(userId, dto);
  }

  @Get('tenants/:orgId')
  lesen(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.mandanten.finde(orgId);
  }

  @Patch('tenants/:orgId')
  @Sicherheitsereignis({ erfolg: 'admin.tenant_updated' })
  aendern(@CurrentUserId() userId: string, @Param('orgId', ParseUUIDPipe) orgId: string, @Body() dto: UpdateTenantDto) {
    return this.mandanten.aendern(userId, orgId, dto);
  }

  @Post('tenants/:orgId/archive')
  @HttpCode(200)
  @Sicherheitsereignis({ erfolg: 'admin.tenant_archived' })
  archivieren(@CurrentUserId() userId: string, @Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.mandanten.archivieren(userId, orgId);
  }

  @Post('tenants/:orgId/restore')
  @HttpCode(200)
  @Sicherheitsereignis({ erfolg: 'admin.tenant_restored' })
  wiederherstellen(@CurrentUserId() userId: string, @Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.mandanten.wiederherstellen(userId, orgId);
  }

  /** Nicht umkehrbar; Mandanten werden nie gelöscht (E45). */
  @Post('tenants/:orgId/anonymize')
  @HttpCode(200)
  @Sicherheitsereignis({ erfolg: 'admin.tenant_anonymized' })
  anonymisieren(@CurrentUserId() userId: string, @Param('orgId', ParseUUIDPipe) orgId: string, @Body() dto: AnonymizeTenantDto) {
    return this.mandanten.anonymisieren(userId, orgId, dto.confirm);
  }

  @Get('tenants/:orgId/members')
  @Sicherheitsereignis({ erfolg: 'data.sensitive_read' })
  mitglieder(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.mandanten.mitglieder(orgId);
  }

  @Get('tenants/:orgId/statistics')
  statistik(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.mandanten.statistik(orgId);
  }

  @Get('support')
  laufenderSupport(@CurrentUserId() userId: string) {
    return this.support.laufende(userId);
  }

  @Get('tenants/:orgId/support')
  supportVerlauf(@Param('orgId', ParseUUIDPipe) orgId: string) {
    return this.support.verlauf(orgId);
  }

  @Post('tenants/:orgId/support')
  @Sicherheitsereignis({ erfolg: 'admin.support_started' })
  supportStarten(@CurrentUserId() userId: string, @Param('orgId', ParseUUIDPipe) orgId: string, @Body() dto: StartSupportDto) {
    return this.support.starten(userId, orgId, dto);
  }

  @Delete('tenants/:orgId/support')
  @HttpCode(204)
  @Sicherheitsereignis({ erfolg: 'admin.support_ended' })
  async supportBeenden(@CurrentUserId() userId: string, @Param('orgId', ParseUUIDPipe) orgId: string): Promise<void> {
    await this.support.beenden(userId, orgId);
  }

  /** Anmeldeadresse des Admin-Kontos; das Passwort ändert `POST /auth/change-password`. */
  @Post('account/email')
  @HttpCode(204)
  @Sicherheitsereignis({ erfolg: 'admin.credentials_changed', fehlschlag: 'auth.login_failed' })
  async emailAendern(@CurrentUserId() userId: string, @Body() dto: ChangeAdminEmailDto): Promise<void> {
    await begrenzePasswortabfrage(this.loginLimiter, userId);
    await this.auth.aendereEmail(userId, dto.currentPassword, dto.email);
  }
}
