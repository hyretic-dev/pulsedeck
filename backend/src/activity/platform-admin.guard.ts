import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';

import { SicherheitsAblehnung } from '../common/http-error';
import { PG_POOL } from '../infrastructure/postgres/pg.pool';

interface AdminAnfrage {
  userId?: string;
  mfa?: boolean;
}

/**
 * Nur das Merkmal `auth_users.is_platform_admin`, bei jedem Aufruf aus der Datenbank, nie aus dem Token. Allein nur für das Einrichten
 * und Bestätigen des zweiten Faktors gedacht. Muss nach JwtAuthGuard laufen.
 */
@Injectable()
export class PlatformAdminAccountGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const userId = context.switchToHttp().getRequest<AdminAnfrage>().userId;
    const { rows } = userId ? await this.pool.query<{ is_platform_admin: boolean }>('SELECT is_platform_admin FROM auth_users WHERE id = $1', [userId]) : { rows: [] };
    if (!rows[0]?.is_platform_admin) {
      throw new SicherheitsAblehnung(403, { code: 'forbidden', message: 'Keine Berechtigung' }, { event: 'authz.denied', reason: 'missing_role' });
    }
    return true;
  }
}

/** Plattformadministration: Merkmal und eine Sitzung, die den zweiten Faktor bestanden hat. */
@Injectable()
export class PlatformAdminGuard extends PlatformAdminAccountGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    if (context.switchToHttp().getRequest<AdminAnfrage>().mfa !== true) {
      throw new SicherheitsAblehnung(403, { code: 'mfa_required', message: 'Der Admin-Bereich braucht die Bestätigung mit der Authenticator-App' }, { event: 'authz.denied', reason: 'mfa_required' });
    }
    return true;
  }
}
