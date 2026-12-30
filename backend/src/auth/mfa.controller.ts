import { Body, Controller, Get, Header, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

import { PlatformAdminAccountGuard } from '../activity/platform-admin.guard';
import { apiFehler } from '../common/http-error';
import { Sicherheitsereignis } from '../http/sicherheitsereignis.interceptor';

import { LOGIN_RATE_LIMITER, MFA_DAY_RATE_LIMITER } from './auth.tokens';
import { JwtAuthGuard } from './jwt-auth.guard';
import { MfaService } from './mfa.service';
import { begrenzePasswortabfrage, type RateLimiter } from './rate-limiter';

export class MfaCodeDto {
  @ApiProperty({ description: 'Sechsstelliger Code der App oder (bei der Anmeldung) ein Wiederherstellungscode' })
  @IsString() @IsNotEmpty() @MaxLength(40) code!: string;
}
export class MfaSetupDto {
  @ApiProperty() @IsString() @IsNotEmpty() currentPassword!: string;
}

interface Anfrage {
  userId: string;
  mfa?: boolean;
}

/** Zweiter Faktor der Plattformadministration; erreichbar, bevor er bestanden ist (deshalb nicht unter `/platform`). */
@ApiTags('auth')
@ApiBearerAuth()
@Controller('auth/mfa')
@UseGuards(JwtAuthGuard, PlatformAdminAccountGuard)
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    @Inject(LOGIN_RATE_LIMITER) private readonly limiter: RateLimiter,
    @Inject(MFA_DAY_RATE_LIMITER) private readonly tagesLimiter: RateLimiter
  ) {}

  @Get()
  status(@Req() r: Anfrage) {
    return this.mfa.status(r.userId, r.mfa === true);
  }

  @Post('setup')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Sicherheitsereignis({ fehlschlag: 'auth.mfa_failed' })
  async einrichten(@Req() r: Anfrage, @Body() dto: MfaSetupDto) {
    await begrenzePasswortabfrage(this.limiter, r.userId);
    return this.mfa.richteEin(r.userId, r.mfa === true, dto.currentPassword);
  }

  @Post('activate')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Sicherheitsereignis({ erfolg: 'admin.credentials_changed', fehlschlag: 'auth.mfa_failed' })
  async aktivieren(@Req() r: Anfrage, @Body() dto: MfaCodeDto) {
    await this.begrenze(r.userId);
    return this.mfa.aktiviere(r.userId, r.mfa === true, dto.code);
  }

  @Post('verify')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Sicherheitsereignis({ erfolg: 'auth.mfa_success', fehlschlag: 'auth.mfa_failed' })
  async bestaetigen(@Req() r: Anfrage, @Body() dto: MfaCodeDto) {
    await this.begrenze(r.userId);
    return this.mfa.bestaetige(r.userId, dto.code);
  }

  @Post('recovery-codes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Sicherheitsereignis({ erfolg: 'admin.credentials_changed', fehlschlag: 'auth.mfa_failed' })
  async neueCodes(@Req() r: Anfrage, @Body() dto: MfaCodeDto) {
    await this.begrenze(r.userId);
    return this.mfa.neueCodes(r.userId, r.mfa === true, dto.code);
  }

  /** Je Konto, nicht je IP. Die Tagesgrenze hält die Trefferwahrscheinlichkeit beim Raten unter 0,01 % am Tag. */
  private async begrenze(userId: string): Promise<void> {
    const kurz = await this.limiter.consume(`mfa:${userId}`);
    if (!kurz.allowed || !(await this.tagesLimiter.consume(`mfa-day:${userId}`)).allowed) {
      throw apiFehler(429, 'rate_limited', 'Zu viele Versuche. Bitte später erneut versuchen.');
    }
  }
}
