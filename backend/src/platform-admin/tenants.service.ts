import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

import { DashboardService, type DashboardStats } from '../activity/dashboard.service';
import { AuthService } from '../auth/auth.service';
import { schreibeAudit } from '../common/audit';
import { meldeAenderung } from '../common/changes';
import { PG_FEHLER, inTransaction, istPgFehler } from '../common/db';
import { konflikt, nichtGefunden, ungueltig } from '../common/http-error';
import { PG_POOL } from '../infrastructure/postgres/pg.pool';
import { OrganizationsService } from '../organizations/organizations.service';
import { OBJECT_STORAGE, type ObjectStorage } from '../storage/object-storage';

import { anonymisiere } from './anonymisierung';
import type { UpdateTenantDto } from './dto/platform-admin.dto';
import { INTERNE_SLUGS } from './platform-stats.service';
import { SupportService, archiviert } from './support.service';

export interface Mandant {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  logo_url: string | null;
  primary_color: string | null;
  subscription_tier: string;
  max_members: number;
  branding_enabled: boolean;
  created_at: Date;
  archived_at: Date | null;
  anonymized_at: Date | null;
  acquisition_source: string | null;
  acquisition_ref: string | null;
  pilot_requested: boolean;
  pilot_wish: string | null;
  owner_email: string | null;
  member_count: number;
  linked_count: number;
  last_seen_at: Date | null;
}

export interface MandantMitglied {
  id: string;
  name: string;
  email: string;
  role_name: string;
  app_role: string;
  status: string;
  is_admin: boolean;
  is_owner: boolean;
  is_support: boolean;
  has_account: boolean;
  created_at: Date;
  last_seen_at: Date | null;
}

const MANDANT = `SELECT o.id, o.slug, o.name, o.description, o.logo_url, o.primary_color, o.subscription_tier, o.max_members, o.branding_enabled, o.created_at, o.archived_at, o.anonymized_at,
    o.acquisition_source, o.acquisition_ref, o.pilot_requested, o.pilot_wish, besitzer.email::text AS owner_email, z.member_count, z.linked_count, z.last_seen_at
  FROM organizations o
  LEFT JOIN auth_users besitzer ON besitzer.id = o.owner_id
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS member_count, count(m.user_id)::int AS linked_count, max(a.last_seen_at) AS last_seen_at
      FROM members m LEFT JOIN active_sessions a ON a.user_id = m.user_id
     WHERE m.organization_id = o.id AND NOT m.is_support) z`;

/** Spalten, die die Plattformadministration ändern darf (Bezeichner nur aus dieser Liste). */
const FELDER = ['name', 'slug', 'description', 'primary_color', 'logo_url', 'subscription_tier', 'max_members', 'branding_enabled'] as const;

/** Verwaltung der Mandanten (Organisationen) durch die Plattformadministration. */
@Injectable()
export class TenantsService {
  private readonly logger = new Logger('Mandanten');

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(OBJECT_STORAGE) private readonly speicher: ObjectStorage,
    private readonly organisationen: OrganizationsService,
    private readonly auth: AuthService,
    private readonly dashboard: DashboardService,
    private readonly support: SupportService
  ) {}

  async liste(): Promise<Mandant[]> {
    return (await this.pool.query<Mandant>(`${MANDANT} ORDER BY o.name, o.id`)).rows;
  }

  async finde(orgId: string): Promise<Mandant> {
    const { rows } = await this.pool.query<Mandant>(`${MANDANT} WHERE o.id = $1`, [orgId]);
    if (!rows[0]) throw nichtGefunden('Mandant');
    return rows[0];
  }

  async mitglieder(orgId: string): Promise<MandantMitglied[]> {
    await this.finde(orgId);
    const { rows } = await this.pool.query<MandantMitglied>(
      `SELECT m.id, m.name, m.email::text AS email, r.name AS role_name, m.app_role, m.status, m.is_support, m.created_at, a.last_seen_at,
              (COALESCE(r.is_system_admin, false) OR m.app_role = 'admin' OR COALESCE(o.owner_id = m.user_id, false)) AS is_admin,
              COALESCE(o.owner_id = m.user_id, false) AS is_owner, COALESCE(u.email_verified, false) AS has_account
         FROM members m JOIN organizations o ON o.id = m.organization_id JOIN organization_roles r ON r.id = m.role_id
         LEFT JOIN auth_users u ON u.id = m.user_id LEFT JOIN active_sessions a ON a.user_id = m.user_id
        WHERE m.organization_id = $1 ORDER BY m.name, m.id`,
      [orgId]
    );
    return rows;
  }

  async statistik(orgId: string): Promise<DashboardStats> {
    await this.finde(orgId);
    return this.dashboard.statistikPlattform(orgId);
  }

  /** Legt den Mandanten für ein bestehendes oder neues Konto an. Die Einladung geht erst hinaus, wenn die Organisation existiert. */
  async anlegen(userId: string, eingabe: { name: string; slug: string; owner_email: string; owner_name?: string }): Promise<Mandant> {
    const slug = this.organisationen.pruefeSlug(eingabe.slug);
    // Vorab prüfen, damit ein vergebenes Kürzel kein überflüssiges Konto hinterlässt; verbindlich ist der Unique-Index.
    if (!(await this.organisationen.istSlugFrei(slug))) throw konflikt('slug_taken', 'Diese URL ist bereits vergeben');
    const konto = await this.auth.stelleKontoSicher(eingabe.owner_email);
    const org = await this.organisationen.anlegen(konto.userId, { name: eingabe.name, slug, ownerName: eingabe.owner_name }, userId);
    if (!konto.emailVerified) await this.auth.ladeEin(eingabe.owner_email, org.name);
    return this.finde(org.id);
  }

  async aendern(userId: string, orgId: string, dto: UpdateTenantDto): Promise<Mandant> {
    const werte = { ...dto, ...(dto.slug === undefined ? {} : { slug: this.organisationen.pruefeSlug(dto.slug) }) };
    const felder = FELDER.filter((f) => werte[f] !== undefined);
    try {
      await inTransaction(this.pool, async (db) => {
        if ((await this.sperre(db, orgId)).archived_at) throw archiviert();
        const spalten = `${FELDER.join(', ')}, owner_id`;
        const alt = await db.query(`SELECT ${spalten} FROM organizations WHERE id = $1`, [orgId]);
        const set = felder.map((f, i) => `${f} = $${i + 2}`);
        const params: unknown[] = [orgId, ...felder.map((f) => werte[f])];

        if (dto.owner_member_id) {
          const besitzer = await db.query<{ user_id: string }>(
            `UPDATE members m SET app_role = 'admin', updated_at = now(),
                    role_id = COALESCE((SELECT r.id FROM organization_roles r WHERE r.organization_id = $2 AND r.is_system_admin ORDER BY (r.id = m.role_id) DESC, r.created_at LIMIT 1), m.role_id)
              WHERE m.id = $1 AND m.organization_id = $2 AND m.user_id IS NOT NULL AND NOT m.is_support RETURNING m.user_id`,
            [dto.owner_member_id, orgId]
          );
          if (!besitzer.rows[0]) throw ungueltig('Besitzer kann nur ein Mitglied dieses Mandanten mit eigenem Konto werden');
          params.push(besitzer.rows[0].user_id);
          set.push(`owner_id = $${params.length}`);
          await meldeAenderung(db, { table: 'members', organizationId: orgId, operation: 'UPDATE', id: dto.owner_member_id });
        }
        if (set.length === 0) return;
        const neu = await db.query(`UPDATE organizations SET ${set.join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${spalten}`, params);
        await schreibeAudit(db, { table: 'organizations', operation: 'UPDATE', recordId: orgId, oldData: alt.rows[0], newData: neu.rows[0], performedBy: userId, organizationId: orgId });
      });
    } catch (fehler) {
      if (istPgFehler(fehler, PG_FEHLER.EINDEUTIG)) throw konflikt('slug_taken', 'Diese URL ist bereits vergeben');
      throw fehler;
    }
    return this.finde(orgId);
  }

  /** Sperrt den Mandanten: kein Zugang für Mitglieder, keine öffentlichen Seiten, kein Versand. Alle Daten bleiben erhalten. */
  async archivieren(userId: string, orgId: string): Promise<Mandant> {
    await inTransaction(this.pool, async (db) => {
      const alt = await this.sperre(db, orgId);
      if (alt.archived_at) throw archiviert();
      await this.support.beendeAlle(db, orgId, userId);
      await this.setzeArchiv(db, userId, orgId, alt.archived_at, 'now()');
    });
    return this.finde(orgId);
  }

  async wiederherstellen(userId: string, orgId: string): Promise<Mandant> {
    await inTransaction(this.pool, async (db) => {
      const alt = await this.sperre(db, orgId);
      if (alt.anonymized_at) throw konflikt('tenant_anonymized', 'Ein anonymisierter Mandant lässt sich nicht wiederherstellen');
      if (!alt.archived_at) throw konflikt('tenant_not_archived', 'Der Mandant ist nicht archiviert');
      await this.setzeArchiv(db, userId, orgId, alt.archived_at, 'NULL');
    });
    return this.finde(orgId);
  }

  /**
   * Ersetzt Personendaten und Freitexte eines archivierten Mandanten (nicht umkehrbar); die Zeilen bleiben für Auswertungen.
   * Ein erneuter Aufruf entfernt nur noch Dateiinhalte, falls das beim ersten Mal nicht geklappt hat.
   */
  async anonymisieren(userId: string, orgId: string, bestaetigung: string): Promise<Mandant> {
    const schluessel = await inTransaction(this.pool, async (db) => {
      const alt = await this.sperre(db, orgId);
      if (!alt.archived_at) throw konflikt('tenant_not_archived', 'Nur archivierte Mandanten lassen sich anonymisieren');
      if (alt.slug !== bestaetigung) throw ungueltig('Das eingegebene Kürzel stimmt nicht mit dem Mandanten überein');
      if (INTERNE_SLUGS.includes(alt.slug)) throw konflikt('internal_tenant', 'Interne Mandanten (Demo, Piloten) werden nicht anonymisiert, sonst zählen sie in den Kennzahlen mit');
      if (!alt.anonymized_at) {
        await anonymisiere(db, orgId);
        const { rows } = await db.query('UPDATE organizations SET anonymized_at = now(), updated_at = now() WHERE id = $1 RETURNING anonymized_at', [orgId]);
        await schreibeAudit(db, { table: 'organizations', operation: 'UPDATE', recordId: orgId, newData: rows[0], performedBy: userId, organizationId: orgId });
      }
      return (await db.query<{ storage_path: string }>('SELECT storage_path FROM files WHERE organization_id = $1', [orgId])).rows.map((d) => d.storage_path);
    });
    // Erst nach dem Commit: Ein Rollback darf keine Dateien verlieren.
    let offen = 0;
    for (const key of schluessel) {
      await this.speicher.delete(key).catch((fehler: unknown) => {
        offen += 1;
        this.logger.error(`Dateiinhalt nicht entfernt (Mandant ${orgId}): ${fehler instanceof Error ? fehler.message : 'unbekannt'}`);
      });
    }
    if (offen > 0) throw konflikt('files_not_removed', `Anonymisiert, aber ${offen} Dateien ließen sich nicht entfernen. Bitte erneut ausführen.`);
    return this.finde(orgId);
  }

  private async sperre(db: PoolClient, orgId: string): Promise<{ slug: string; archived_at: Date | null; anonymized_at: Date | null }> {
    const { rows } = await db.query('SELECT slug, archived_at, anonymized_at FROM organizations WHERE id = $1 FOR UPDATE', [orgId]);
    if (!rows[0]) throw nichtGefunden('Mandant');
    return rows[0];
  }

  private async setzeArchiv(db: PoolClient, userId: string, orgId: string, alt: Date | null, wert: 'now()' | 'NULL'): Promise<void> {
    const { rows } = await db.query(`UPDATE organizations SET archived_at = ${wert}, updated_at = now() WHERE id = $1 RETURNING archived_at`, [orgId]);
    await schreibeAudit(db, { table: 'organizations', operation: 'UPDATE', recordId: orgId, oldData: { archived_at: alt }, newData: rows[0], performedBy: userId, organizationId: orgId });
  }
}
