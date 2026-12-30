import { randomUUID } from 'node:crypto';

import type { PoolClient } from 'pg';

interface Regel {
  /** Zeilen des Mandanten; $1 = Organisation. */
  wo: string;
  /** Spalte → SQL-Ausdruck. Konstanten statt Hashes: Ein Hash über Namen oder Adressen wäre rückrechenbar. */
  setzen: Record<string, string>;
  /** Text-, JSON- und Vektorspalten ohne Personenbezug (feste Werte, Technik), die unverändert bleiben. */
  behalten?: string[];
}

const ORG = 'organization_id = $1';
const UEBER = (fk: string, tabelle: string) => `${fk} IN (SELECT id FROM ${tabelle} WHERE organization_id = $1)`;
const ANON = "'anonymisiert'";
const ADRESSE = "'anonym-' || id || '@pulsedeck.invalid'"; // nie zustellbar (RFC 2606)

/**
 * Was beim Anonymisieren eines Mandanten je Tabelle passiert. Zeilen, Zeitpunkte, Status, Zähler und Verknüpfungen bleiben.
 * Der Test „kennt jede Textspalte“ vergleicht die Liste mit dem Schema: Neue Spalten gehören hier hinein.
 */
export const REGELN: Record<string, Regel> = {
  organizations: {
    wo: 'id = $1',
    setzen: { slug: '$2', name: '$3', description: 'NULL', logo_url: 'NULL', primary_color: 'NULL', pilot_wish: 'NULL' },
    behalten: ['subscription_tier', 'acquisition_source', 'acquisition_ref'],
  },
  organization_roles: { wo: ORG, setzen: { name: "'Rolle ' || id", description: 'NULL' }, behalten: ['permissions'] },
  members: {
    wo: ORG,
    setzen: {
      name: "'Anonym'", email: ADRESSE, role: 'NULL', department: 'NULL', join_date: "''", avatar_url: 'NULL', street: 'NULL', zip_code: 'NULL', city: 'NULL',
      phone: 'NULL', birthday: 'NULL', custom_info: 'NULL', contact_channels: 'NULL', connection_token: 'NULL', calendar_token: 'NULL',
    },
    behalten: ['app_role', 'permissions', 'status'],
  },
  skills: { wo: ORG, setzen: { name: "'Fähigkeit ' || id", category: ANON, icon: 'NULL', description: 'NULL' } },
  user_tasks: { wo: UEBER('member_id', 'members'), setzen: { title: ANON } },
  onboarding_progress: { wo: UEBER('member_id', 'members'), setzen: {}, behalten: ['step_key'] },
  working_groups: {
    wo: ORG,
    setzen: { name: ANON, description: "''", lead: "''", next_meeting: "''", contact_value: 'NULL', contact_link: 'NULL', tags: 'NULL', category: 'NULL' },
    behalten: ['contact_type', 'contact_icon'],
  },
  ag_memberships: { wo: UEBER('working_group_id', 'working_groups'), setzen: {}, behalten: ['role'] },
  contacts: { wo: ORG, setzen: { name: ANON, role: "''", description: "''", email: "''", phone: 'NULL', location: "''", image_url: 'NULL' } },
  events: {
    wo: ORG,
    setzen: { title: ANON, location: "''", description: 'NULL', ag_name: 'NULL', meeting_reason: 'NULL' },
    behalten: ['date', 'start_time', 'end_time', 'allowed_roles', 'location_type', 'recurrence_interval'],
  },
  event_registrations: { wo: UEBER('event_id', 'events'), setzen: { note: 'NULL' }, behalten: ['status'] },
  event_slots: { wo: ORG, setzen: { title: ANON, required_skills: 'NULL' } },
  event_slot_signups: { wo: ORG, setzen: { note: 'NULL' }, behalten: ['status'] },
  event_guest_organizations: {
    wo: 'host_organization_id = $1',
    setzen: {
      guest_org_name: `CASE WHEN guest_org_name IS NOT NULL THEN ${ANON} END`,
      guest_org_email: `CASE WHEN guest_org_email IS NOT NULL THEN ${ADRESSE} END`,
      guest_org_contact_name: 'NULL',
    },
    behalten: ['status'],
  },
  booking_calendars: { wo: ORG, setzen: { name: ANON, address: 'NULL' }, behalten: ['kind', 'state', 'public_view'] },
  booking_calendar_members: { wo: ORG, setzen: {}, behalten: ['role'] },
  booking_series: { wo: ORG, setzen: { title: ANON, note: 'NULL' } },
  bookings: { wo: ORG, setzen: { title: `CASE WHEN title IS NOT NULL THEN ${ANON} END`, note: 'NULL', decision_reason: 'NULL' }, behalten: ['status'] },
  // Vor feed_items: erkennt die PulseDeck-Umfrage („Wie enttäuscht wärst du …“) am Titel. Deren Antworten bleiben als feste Werte auswertbar.
  poll_options: {
    wo: UEBER('feed_item_id', 'feed_items'),
    setzen: {
      text: `CASE WHEN feed_item_id IN (SELECT id FROM feed_items WHERE title ILIKE '%enttäuscht%') THEN
               CASE WHEN text ILIKE '%nicht%' THEN 'gar nicht' WHEN text ILIKE '%etwas%' THEN 'etwas' WHEN text ILIKE '%sehr%' THEN 'sehr' ELSE 'andere Antwort' END
             ELSE 'Antwort ' || COALESCE(sort_order, 0) END`,
    },
  },
  feed_items: {
    wo: ORG,
    setzen: { title: `CASE WHEN type = 'poll' AND title ILIKE '%enttäuscht%' THEN 'Wie enttäuscht wärst du?' ELSE ${ANON} END`, content: 'NULL', url: 'NULL' },
    behalten: ['type', 'status', 'poll_config'],
  },
  wiki_categories: { wo: ORG, setzen: { name: "'Kategorie ' || id", icon: 'NULL' } },
  wiki_docs: { wo: ORG, setzen: { title: ANON, description: "''", content: 'NULL', author: "''" }, behalten: ['last_updated', 'status', 'allowed_roles'] },
  folders: { wo: ORG, setzen: { name: ANON } },
  // storage_path besteht nur aus IDs und bleibt, damit ein fehlgeschlagenes Entfernen der Inhalte wiederholt werden kann.
  files: { wo: ORG, setzen: { name: ANON, original_name: ANON, folder: 'NULL', description: 'NULL', is_indexed: 'false' }, behalten: ['storage_path', 'mime_type', 'visibility'] },
  chat_messages: { wo: UEBER('session_id', 'chat_sessions'), setzen: { content: "''" }, behalten: ['role'] },
  newsletter_config: {
    wo: ORG,
    setzen: {
      active: 'false', logo_url: 'NULL', footer_text: 'NULL', primary_color: 'NULL', smtp_host: 'NULL', smtp_user: 'NULL', smtp_pass_encrypted: 'NULL', smtp_from: 'NULL',
    },
    behalten: ['frequency'],
  },
  feedback_submissions: {
    wo: ORG,
    setzen: { user_id: 'NULL', description: ANON, problem: 'NULL', reply_text: 'NULL' },
    behalten: ['type', 'status', 'source', 'topic', 'decision'],
  },
  support_access: { wo: ORG, setzen: { reason: ANON } },
  audit_logs: { wo: ORG, setzen: { old_data: 'NULL', new_data: 'NULL' }, behalten: ['table_name', 'operation'] },
  analytics_events: {
    wo: ORG,
    setzen: {
      meta_data: 'NULL',
      // Nur der Bereich der App bleibt („/dashboard/calendar“), ohne Kürzel, IDs und Parameter.
      page_path: "substring(page_path from '/dashboard(?:/[a-z-]+)?')",
    },
    behalten: ['event_name'],
  },
};

/** Technische Kopien, Zustellung und Geräte: ohne Auswertungswert, aber voller Personendaten. */
export const LEEREN: Record<string, string> = {
  knowledge_base: ORG, // Suchindex über Dateien, Termine und Gruppen
  index_jobs: UEBER('file_id', 'files'),
  mail_outbox: ORG,
  push_notification_queue: ORG,
  push_subscriptions: UEBER('member_id', 'members'),
};

/** Hängen am Konto oder an der Plattform, nicht am Mandanten; Konten behandelt `pseudonymisiereKonten`. */
export const NICHT_BETROFFEN = ['active_sessions', 'auth_mfa', 'auth_recovery_codes', 'auth_users', 'pgmigrations', 'platform_admin_env', 'rate_limits', 'refresh_tokens', 'scheduler_state', 'verification_tokens'];

/**
 * Ersetzt jedes Konto im Mandanten durch ein neues, gesperrtes Pseudonym-Konto. Auch wer noch in anderen Mandanten ist, wird so
 * getrennt; „wie viele verschiedene Personen“ bleibt auswertbar. Die echten Konten bleiben nur, wenn sie noch gebraucht werden.
 */
async function pseudonymisiereKonten(db: PoolClient, orgId: string): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT user_id AS id FROM members WHERE organization_id = $1 AND user_id IS NOT NULL
     UNION SELECT owner_id FROM organizations WHERE id = $1 AND owner_id IS NOT NULL
     UNION SELECT user_id FROM chat_sessions WHERE organization_id = $1
     UNION SELECT performed_by FROM audit_logs l WHERE organization_id = $1 AND performed_by IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM auth_users p WHERE p.id = l.performed_by AND p.is_platform_admin)`,
    [orgId]
  );
  const alt = rows.map((r) => r.id);
  const neu = alt.map(() => randomUUID());
  // Anlagedatum nur auf den Monat genau: Der genaue Zeitpunkt würde das Pseudonym wieder dem echten Konto zuordnen.
  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, email_verified, is_blocked, created_at)
     SELECT t.neu, 'anonym-' || t.neu || '@pulsedeck.invalid', '!', COALESCE(a.email_verified, false), true, date_trunc('month', COALESCE(a.created_at, now()))
       FROM unnest($1::uuid[], $2::uuid[]) AS t(alt, neu) LEFT JOIN auth_users a ON a.id = t.alt`,
    [alt, neu]
  );
  for (const [tabelle, spalte, org] of [
    ['members', 'user_id', 'organization_id'], ['organizations', 'owner_id', 'id'], ['chat_sessions', 'user_id', 'organization_id'], ['audit_logs', 'performed_by', 'organization_id'],
  ]) {
    await db.query(`UPDATE ${tabelle} x SET ${spalte} = t.neu FROM unnest($2::uuid[], $3::uuid[]) AS t(alt, neu) WHERE x.${org} = $1 AND x.${spalte} = t.alt`, [orgId, alt, neu]);
  }
  await db.query('UPDATE active_sessions SET org_roles = org_roles - $1::text WHERE org_roles ? $1::text', [orgId]);

  const verwaist = await db.query<{ id: string }>(
    `SELECT a.id FROM auth_users a WHERE a.id = ANY($1::uuid[]) AND NOT a.is_platform_admin
        AND NOT EXISTS (SELECT 1 FROM members m WHERE m.user_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.owner_id = a.id) FOR UPDATE`,
    [alt]
  );
  const ids = verwaist.rows.map((r) => r.id);
  await db.query('UPDATE feedback_submissions SET user_id = NULL WHERE user_id = ANY($1::uuid[])', [ids]);
  await db.query('DELETE FROM auth_users WHERE id = ANY($1::uuid[])', [ids]);
}

/** Anonymisiert einen (gesperrten, archivierten) Mandanten in der laufenden Transaktion. Dateiinhalte entfernt der Aufrufer. */
export async function anonymisiere(db: PoolClient, orgId: string): Promise<void> {
  await pseudonymisiereKonten(db, orgId);
  for (const [tabelle, wo] of Object.entries(LEEREN)) await db.query(`DELETE FROM ${tabelle} WHERE ${wo}`, [orgId]);
  const kennung = randomUUID().slice(0, 8);
  for (const [tabelle, { wo, setzen }] of Object.entries(REGELN)) {
    const set = Object.entries(setzen).map(([spalte, ausdruck]) => `${spalte} = ${ausdruck}`).join(', ');
    if (!set) continue;
    await db.query(`UPDATE ${tabelle} SET ${set} WHERE ${wo}`, tabelle === 'organizations' ? [orgId, `archiv-${kennung}`, `Archivierter Mandant ${kennung}`] : [orgId]);
  }
}
