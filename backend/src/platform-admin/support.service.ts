import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

import { schreibeAudit } from '../common/audit';
import { meldeAenderung } from '../common/changes';
import { inTransaction } from '../common/db';
import { konflikt, nichtGefunden } from '../common/http-error';
import { PG_POOL } from '../infrastructure/postgres/pg.pool';

export const SUPPORT_NAME = 'PulseDeck Support';

export interface SupportZugriff {
  id: string;
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  reason: string;
  started_at: Date;
  expires_at: Date;
  ended_at: Date | null;
  active: boolean;
}

interface OffenerZugriff {
  id: string;
  organization_id: string;
  user_id: string;
  support_member_id: string | null;
}

const AKTIV = 's.ended_at IS NULL AND s.expires_at > now() AND s.support_member_id IS NOT NULL';
const SPALTEN = `s.id, s.organization_id, o.name AS organization_name, o.slug AS organization_slug, s.reason, s.started_at, s.expires_at, s.ended_at, (${AKTIV}) AS active`;

export const archiviert = () => konflikt('tenant_archived', 'Der Mandant ist archiviert. Stelle ihn zuerst wieder her.');

/**
 * Support-Zugriff auf eine Organisation: Die Plattformadministration wird für begrenzte Zeit sichtbares Mitglied mit
 * Administratorrechten („PulseDeck Support“). Beginn, Grund und Ende stehen im Protokoll der Organisation; deren
 * Administratoren können den Zugriff jederzeit beenden, indem sie das Mitglied entfernen.
 */
@Injectable()
export class SupportService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async starten(userId: string, orgId: string, eingabe: { reason: string; minutes: number }): Promise<SupportZugriff> {
    return inTransaction(this.pool, async (db) => {
      // Zeile sperren: parallele Starts laufen nacheinander.
      const org = await db.query<{ archived_at: Date | null }>('SELECT archived_at FROM organizations WHERE id = $1 FOR UPDATE', [orgId]);
      if (!org.rows[0]) throw nichtGefunden('Mandant');
      if (org.rows[0].archived_at) throw archiviert();
      await this.beendeOffene(db, userId, orgId, userId);

      const vorhanden = await db.query('SELECT 1 FROM members WHERE organization_id = $1 AND user_id = $2', [orgId, userId]);
      if (vorhanden.rowCount) throw konflikt('already_member', 'Du bist bereits Mitglied dieses Mandanten; ein Support-Zugriff ist nicht nötig');
      const rolle = await db.query<{ id: string }>('SELECT id FROM organization_roles WHERE organization_id = $1 AND is_system_admin ORDER BY created_at LIMIT 1', [orgId]);
      if (!rolle.rows[0]) throw konflikt('no_admin_role', 'Der Mandant hat keine Administratorrolle');

      // Die Adresse ist nie zustellbar (RFC 2606): Die Anmeldeadresse der Plattformadministration bleibt dem Mandanten verborgen.
      const mitglied = await db.query<{ id: string }>(
        `INSERT INTO members (organization_id, user_id, role_id, app_role, role, name, status, email, join_date, calendar_token, is_support)
         VALUES ($1, $2, $3, 'admin', 'Support', $4, 'Active', $5, to_char(now() AT TIME ZONE 'Europe/Berlin', 'FMDD.FMMM.YYYY'), NULL, true) RETURNING id`,
        [orgId, userId, rolle.rows[0].id, SUPPORT_NAME, `support-${userId}@pulsedeck.invalid`]
      );
      const memberId = mitglied.rows[0].id;
      const zugriff = await db.query<{ id: string; expires_at: Date }>(
        `INSERT INTO support_access (organization_id, user_id, support_member_id, reason, expires_at)
         VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5)) RETURNING id, expires_at`,
        [orgId, userId, memberId, eingabe.reason, eingabe.minutes]
      );
      await schreibeAudit(db, {
        table: 'support_access',
        operation: 'INSERT',
        recordId: zugriff.rows[0].id,
        newData: { name: SUPPORT_NAME, reason: eingabe.reason, expires_at: zugriff.rows[0].expires_at },
        performedBy: userId,
        organizationId: orgId,
      });
      await meldeAenderung(db, { table: 'members', organizationId: orgId, operation: 'INSERT', id: memberId });
      const { rows } = await db.query<SupportZugriff>(`SELECT ${SPALTEN} FROM support_access s JOIN organizations o ON o.id = s.organization_id WHERE s.id = $1`, [zugriff.rows[0].id]);
      return rows[0];
    });
  }

  async beenden(userId: string, orgId: string): Promise<void> {
    const beendet = await inTransaction(this.pool, (db) => this.beendeOffene(db, userId, orgId, userId));
    if (beendet === 0) throw nichtGefunden('Support-Zugriff');
  }

  /** Laufende Zugriffe des Kontos (Hinweisleiste in der App). */
  async laufende(userId: string): Promise<SupportZugriff[]> {
    const { rows } = await this.pool.query<SupportZugriff>(
      `SELECT ${SPALTEN} FROM support_access s JOIN organizations o ON o.id = s.organization_id WHERE s.user_id = $1 AND ${AKTIV} ORDER BY s.expires_at`,
      [userId]
    );
    return rows;
  }

  async verlauf(orgId: string): Promise<SupportZugriff[]> {
    const { rows } = await this.pool.query<SupportZugriff>(
      `SELECT ${SPALTEN} FROM support_access s JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = $1 ORDER BY s.started_at DESC LIMIT 50`,
      [orgId]
    );
    return rows;
  }

  /** Räumt abgelaufene Zugriffe auf (Scheduler). Ungültig sind sie schon ab `expires_at`, siehe PgMembershipRepository. */
  async bereinigen(): Promise<number> {
    return inTransaction(this.pool, async (db) => {
      const { rows } = await db.query<OffenerZugriff>(
        `SELECT id, organization_id, user_id, support_member_id FROM support_access
          WHERE ended_at IS NULL AND expires_at <= now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED`
      );
      for (const zugriff of rows) await this.schliesse(db, zugriff, null);
      return rows.length;
    });
  }

  /** Beendet die laufenden Zugriffe aller Konten auf einen Mandanten (beim Archivieren). */
  async beendeAlle(db: PoolClient, orgId: string, durch: string): Promise<void> {
    const { rows } = await db.query<OffenerZugriff>(
      'SELECT id, organization_id, user_id, support_member_id FROM support_access WHERE organization_id = $1 AND ended_at IS NULL FOR UPDATE',
      [orgId]
    );
    for (const zugriff of rows) await this.schliesse(db, zugriff, durch);
  }

  private async beendeOffene(db: PoolClient, userId: string, orgId: string, durch: string): Promise<number> {
    const { rows } = await db.query<OffenerZugriff>(
      'SELECT id, organization_id, user_id, support_member_id FROM support_access WHERE organization_id = $1 AND user_id = $2 AND ended_at IS NULL FOR UPDATE',
      [orgId, userId]
    );
    for (const zugriff of rows) await this.schliesse(db, zugriff, durch);
    return rows.length;
  }

  /** `durch = null`: abgelaufen. Das Ende im Protokoll ist dann der Ablauf, nicht der Zeitpunkt des Aufräumens. */
  private async schliesse(db: PoolClient, zugriff: OffenerZugriff, durch: string | null): Promise<void> {
    const { rows } = await db.query<{ ended_at: Date }>('UPDATE support_access SET ended_at = LEAST(now(), expires_at) WHERE id = $1 RETURNING ended_at', [zugriff.id]);
    if (zugriff.support_member_id) await this.entferneMitglied(db, zugriff.support_member_id);
    await schreibeAudit(db, {
      table: 'support_access',
      operation: 'UPDATE',
      recordId: zugriff.id,
      newData: { name: SUPPORT_NAME, ended_at: rows[0].ended_at, expired: durch === null },
      performedBy: durch,
      organizationId: zugriff.organization_id,
    });
    await meldeAenderung(db, { table: 'members', organizationId: zugriff.organization_id, operation: 'DELETE', id: zugriff.support_member_id });
  }

  /**
   * Hat der Support Beiträge verfasst, bleibt die Zeile als deren Autor stehen, aber ohne Konto und ohne Rechte;
   * sonst verschwindet das Mitglied ganz.
   */
  private async entferneMitglied(db: PoolClient, memberId: string): Promise<void> {
    const autor = await db.query('SELECT 1 FROM feed_items WHERE author_id = $1 LIMIT 1', [memberId]);
    if (!autor.rowCount) {
      await db.query('DELETE FROM members WHERE id = $1 AND is_support', [memberId]);
      return;
    }
    await db.query(
      `UPDATE members m SET user_id = NULL, status = 'Inactive', app_role = 'member', permissions = '{}', calendar_token = NULL,
              email = 'support-' || m.id || '@pulsedeck.invalid', updated_at = now(),
              role_id = COALESCE((SELECT r.id FROM organization_roles r WHERE r.organization_id = m.organization_id AND r.is_default AND NOT r.is_system_admin LIMIT 1), m.role_id)
        WHERE m.id = $1 AND m.is_support`,
      [memberId]
    );
    await db.query('UPDATE support_access SET support_member_id = NULL WHERE support_member_id = $1', [memberId]);
  }
}
