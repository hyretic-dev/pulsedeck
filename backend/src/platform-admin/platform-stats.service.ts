import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';

import { PG_POOL } from '../infrastructure/postgres/pg.pool';

/** Interne Organisationen, die nicht in die Kennzahlen zählen (wie `intern` in scripts/kpi-report.sql). */
export const INTERNE_SLUGS = ['demo-ortsverband', 'pulsedeck-piloten'];

export interface PlattformUebersicht {
  tenants: number;
  archived_tenants: number;
  new_tenants_30d: number;
  members: number;
  accounts: number;
  online: number;
  events: number;
  wiki_articles: number;
  files: number;
  storage_bytes: number;
  feed_items: number;
  open_feedback: number;
  pilot_requests: number;
}

/** Kennzahlen je Mandant; `null` = noch nicht messbar (Mandant zu jung oder keine Beiträge). */
export interface MandantKennzahlen {
  id: string;
  name: string;
  slug: string;
  activated: boolean | null;
  archived: boolean;
  has_structure: boolean;
  has_members: boolean;
  has_participation: boolean;
  shift_members_this_month: number;
  active_weeks: number | null;
  reach_percent: number | null;
  pinned_read_percent: number | null;
}

export interface HerkunftZeile {
  month: string;
  source: string | null;
  ref: string | null;
  tenants: number;
}

export interface UmfrageZeile {
  poll: string;
  answer: string;
  votes: number;
  percent: number | null;
}

/** Plattformweite Zahlen: Summen für die Übersicht und die Pilot-Kennzahlen aus scripts/kpi-report.sql. */
@Injectable()
export class PlatformStatsService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Summen der laufenden Mandanten. In Kennzahlen und Herkunft bleiben archivierte enthalten, sonst fehlten dort die Abgänge. */
  async uebersicht(): Promise<PlattformUebersicht> {
    const { rows } = await this.pool.query<PlattformUebersicht>(
      `WITH aktiv AS (SELECT id, created_at, pilot_requested FROM organizations WHERE archived_at IS NULL)
       SELECT
         (SELECT count(*)::int FROM aktiv) AS tenants,
         (SELECT count(*)::int FROM organizations WHERE archived_at IS NOT NULL) AS archived_tenants,
         (SELECT count(*)::int FROM aktiv WHERE created_at >= now() - interval '30 days') AS new_tenants_30d,
         (SELECT count(*)::int FROM members WHERE NOT is_support AND organization_id IN (SELECT id FROM aktiv)) AS members,
         (SELECT count(*)::int FROM auth_users WHERE email_verified AND NOT is_blocked) AS accounts,
         (SELECT count(*)::int FROM active_sessions WHERE last_seen_at >= now() - interval '5 minutes') AS online,
         (SELECT count(*)::int FROM events WHERE organization_id IN (SELECT id FROM aktiv)) AS events,
         (SELECT count(*)::int FROM wiki_docs WHERE status = 'Published' AND organization_id IN (SELECT id FROM aktiv)) AS wiki_articles,
         (SELECT count(*)::int FROM files WHERE organization_id IN (SELECT id FROM aktiv)) AS files,
         (SELECT COALESCE(sum(size_bytes), 0)::float8 FROM files WHERE organization_id IN (SELECT id FROM aktiv)) AS storage_bytes,
         (SELECT count(*)::int FROM feed_items WHERE status IN ('approved', 'sent') AND organization_id IN (SELECT id FROM aktiv)) AS feed_items,
         (SELECT count(*)::int FROM feedback_submissions WHERE status IN ('new', 'in_progress')) AS open_feedback,
         (SELECT count(*)::int FROM aktiv WHERE pilot_requested) AS pilot_requests`
    );
    return rows[0];
  }

  /** Definitionen und Zielwerte: scripts/kpi-report.sql, Abschnitte 1 bis 5 (Änderungen dort und hier gemeinsam); hier ohne Support. */
  async kennzahlen(): Promise<MandantKennzahlen[]> {
    const { rows } = await this.pool.query<MandantKennzahlen>(
      `WITH orgs AS (
         SELECT id, name, slug, owner_id, archived_at IS NOT NULL AS archived, created_at, created_at + interval '14 days' AS frist FROM organizations WHERE NOT (slug = ANY($1::text[]))
       ), basis AS (
         SELECT o.*,
           (EXISTS (SELECT 1 FROM working_groups g WHERE g.organization_id = o.id AND g.created_at <= o.frist)
            OR EXISTS (SELECT 1 FROM events e WHERE e.organization_id = o.id AND (e.is_recurring OR e.recurrence_parent_id IS NOT NULL) AND e.created_at <= o.frist)) AS has_structure,
           (SELECT count(*) FROM members m WHERE m.organization_id = o.id AND NOT m.is_support AND m.created_at <= o.frist) >= 5 AS has_members,
           (SELECT count(DISTINCT x.member_id) FROM (
               SELECT s.member_id FROM event_slot_signups s WHERE s.organization_id = o.id AND s.status = 'confirmed' AND s.signed_up_at <= o.frist
               UNION
               SELECT er.member_id FROM event_registrations er JOIN events e ON e.id = er.event_id
                WHERE e.organization_id = o.id AND er.status <> 'cancelled' AND er.registered_at <= o.frist) x
             JOIN members m ON m.id = x.member_id
            WHERE m.user_id IS DISTINCT FROM o.owner_id AND NOT m.is_support) >= 3 AS has_participation,
           (SELECT count(DISTINCT s.member_id)::int FROM event_slot_signups s
             WHERE s.organization_id = o.id AND s.status = 'confirmed' AND s.signed_up_at >= date_trunc('month', now())) AS shift_members_this_month,
           (SELECT count(*)::int FROM generate_series(1, 4) AS w(n)
             WHERE (SELECT count(DISTINCT a.performed_by) FROM audit_logs a
                     WHERE a.organization_id = o.id AND a.performed_by IS NOT NULL
                       AND NOT EXISTS (SELECT 1 FROM auth_users p WHERE p.id = a.performed_by AND p.is_platform_admin)
                       AND a.created_at >= date_trunc('week', now()) - make_interval(weeks => w.n)
                       AND a.created_at <  date_trunc('week', now()) - make_interval(weeks => w.n - 1)) >= 2) AS wochen,
           (SELECT round(100.0 * count(m.user_id) / NULLIF(count(*), 0))::int FROM members m
             WHERE m.organization_id = o.id AND m.status <> 'Inactive' AND NOT m.is_support) AS reichweite,
           (SELECT count(*) FROM members m WHERE m.organization_id = o.id AND m.status = 'Active' AND NOT m.is_support) AS aktive
         FROM orgs o
       ), angepinnt AS (
         SELECT f.organization_id, count(DISTINCT f.id) AS beitraege, count(DISTINCT (f.id, r.member_id)) FILTER (WHERE r.member_id IS NOT NULL) AS gelesen
           FROM feed_items f LEFT JOIN feed_item_reads r ON r.feed_item_id = f.id AND r.read_at <= COALESCE(f.sent_at, f.created_at) + interval '7 days'
          WHERE f.is_pinned AND f.status IN ('approved', 'sent') AND COALESCE(f.sent_at, f.created_at) <= now() - interval '7 days'
          GROUP BY f.organization_id
       )
       SELECT b.id, b.name, b.slug, b.archived, b.has_structure, b.has_members, b.has_participation, b.shift_members_this_month,
              CASE WHEN b.frist <= now() THEN b.has_structure AND b.has_members AND b.has_participation END AS activated,
              CASE WHEN b.created_at <= now() - interval '4 weeks' THEN b.wochen END AS active_weeks,
              CASE WHEN b.created_at <= now() - interval '30 days' THEN b.reichweite END AS reach_percent,
              round(100.0 * p.gelesen / NULLIF(p.beitraege * b.aktive, 0))::int AS pinned_read_percent
         FROM basis b LEFT JOIN angepinnt p ON p.organization_id = b.id
        ORDER BY b.name, b.id`,
      [INTERNE_SLUGS]
    );
    return rows;
  }

  /** Herkunft neuer Mandanten der letzten sechs Monate (Abschnitt 7). */
  async herkunft(): Promise<HerkunftZeile[]> {
    const { rows } = await this.pool.query<HerkunftZeile>(
      `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, acquisition_source AS source, acquisition_ref AS ref, count(*)::int AS tenants
         FROM organizations WHERE NOT (slug = ANY($1::text[])) AND created_at >= date_trunc('month', now()) - interval '5 months'
        GROUP BY 1, 2, 3 ORDER BY 1 DESC, 4 DESC, 2, 3`,
      [INTERNE_SLUGS]
    );
    return rows;
  }

  /** Sean-Ellis-Test: Umfragen mit „enttäuscht“ im Titel (Abschnitt 6). */
  async umfragen(): Promise<UmfrageZeile[]> {
    const { rows } = await this.pool.query<UmfrageZeile>(
      `SELECT f.title AS poll, p.text AS answer, count(v.id)::int AS votes,
              round(100.0 * count(v.id) / NULLIF(sum(count(v.id)) OVER (PARTITION BY f.id), 0))::int AS percent
         FROM feed_items f JOIN poll_options p ON p.feed_item_id = f.id LEFT JOIN poll_votes v ON v.option_id = p.id
        WHERE f.type = 'poll' AND f.title ILIKE '%enttäuscht%'
        GROUP BY f.id, f.title, p.id, p.text, p.sort_order ORDER BY f.title, f.id, p.sort_order`
    );
    return rows;
  }
}
