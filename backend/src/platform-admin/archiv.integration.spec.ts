import { existsSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { erstelleFixture, ids, type Fixture } from '../../test/fixture';
import { NewsletterService } from '../newsletter/newsletter.service';
import { LEEREN, NICHT_BETROFFEN, REGELN } from './anonymisierung';

const T = `/api/v1/platform/tenants/${ids.alpha}`;
const ADMIN = ids.dora;
const MARKE = 'GEHEIM';
const termin = '40000000-0000-4000-8000-000000000001';
const datei = '40000000-0000-4000-8000-000000000002';
const plan = '40000000-0000-4000-8000-000000000003';

describe('Mandant archivieren und anonymisieren', () => {
  let f: Fixture;
  let dateiPfad: string;
  let dateiId: string;
  const sql = (text: string, werte: unknown[] = []) => f.admin.query(text, werte);
  const zahl = async (text: string, werte: unknown[] = []) => Number((await sql(`SELECT count(*) AS n FROM ${text}`, werte)).rows[0].n);
  const oeffentlich = (pfad: string) => request(f.app.getHttpServer()).get(`/api/v1${pfad}`);

  /** Mindestens eine Zeile je Tabelle aus REGELN und LEEREN, danach die Marke in jeder Freitextspalte. */
  async function fuelle(): Promise<void> {
    const a = ids.alpha, m = ids.annaMitglied;
    const eins = async (text: string, werte: unknown[]) => (await sql(`${text} RETURNING *`, werte)).rows[0].id as string;
    const gruppe = await eins(
      "INSERT INTO working_groups (organization_id, name, description, lead, next_meeting, contact_type, contact_icon) VALUES ($1, 'x', 'x', 'x', 'x', 'Signal', 'pi')", [a]);
    await sql("INSERT INTO ag_memberships (member_id, working_group_id, role) VALUES ($1, $2, 'lead')", [m, gruppe]);
    const skill = await eins("INSERT INTO skills (organization_id, name, category) VALUES ($1, 'x', 'x')", [a]);
    await sql('INSERT INTO member_skills (member_id, skill_id) VALUES ($1, $2)', [m, skill]);
    await sql("INSERT INTO user_tasks (member_id, title) VALUES ($1, 'x')", [m]);
    await sql("INSERT INTO onboarding_progress (member_id, step_key) VALUES ($1, 'profil')", [m]);
    await sql("INSERT INTO contacts (organization_id, name, role, description, email, location) VALUES ($1, 'x', 'x', 'x', 'x', 'x')", [a]);
    await sql("INSERT INTO events (id, organization_id, title, date, start_time, location, allowed_roles) VALUES ($2, $1, 'x', '2099-01-01', '10:00', 'x', '{public}')", [a, termin]);
    await sql("INSERT INTO event_registrations (event_id, member_id, status, note) VALUES ($1, $2, 'confirmed', 'x')", [termin, m]);
    const schicht = await eins("INSERT INTO event_slots (organization_id, event_id, title, max_helpers) VALUES ($1, $2, 'x', 3)", [a, termin]);
    await sql("INSERT INTO event_slot_signups (organization_id, slot_id, member_id, status) VALUES ($1, $2, $3, 'confirmed')", [a, schicht, m]);
    await sql("INSERT INTO event_guest_organizations (event_id, host_organization_id, guest_org_name, guest_org_email, status) VALUES ($1, $2, 'x', 'x', 'accepted')", [termin, a]);
    await sql("INSERT INTO event_guest_organizations (event_id, host_organization_id, guest_organization_id, status) VALUES ($1, $2, $3, 'accepted')", [termin, a, ids.beta]);
    await sql(
      "INSERT INTO booking_calendars (id, organization_id, name, kind, state, window_start, window_end, all_members_can_request, public_view, sort_order) VALUES ($2, $1, 'x', 'place', 'NW', 8, 20, true, 'month', 0)",
      [a, plan]);
    await sql("INSERT INTO booking_calendar_members (organization_id, calendar_id, member_id, role) VALUES ($1, $2, $3, 'lead')", [a, plan, m]);
    await sql(
      `INSERT INTO booking_series (organization_id, calendar_id, member_id, title, is_public, weekdays, every_n_weeks, hour_from, hour_to, valid_from, valid_to, skip_holidays)
       VALUES ($1, $2, $3, 'x', true, '{1}', 1, 9, 10, '2099-01-01', '2099-02-01', false)`, [a, plan, m]);
    await sql(
      "INSERT INTO bookings (organization_id, calendar_id, member_id, title, starts_at, ends_at, status, is_public) VALUES ($1, $2, $3, 'x', '2099-01-01T10:00Z', '2099-01-01T11:00Z', 'approved', true)", [a, plan, m]);
    const umfrage = await eins("INSERT INTO feed_items (organization_id, author_id, title, type, status) VALUES ($1, $2, 'x', 'poll', 'sent')", [a, m]);
    const option = await eins("INSERT INTO poll_options (feed_item_id, text, sort_order) VALUES ($1, 'x', 1)", [umfrage]);
    await sql('INSERT INTO poll_votes (option_id, member_id) VALUES ($1, $2)', [option, m]);
    await sql('INSERT INTO feed_item_reads (feed_item_id, member_id) VALUES ($1, $2)', [umfrage, m]);
    const kategorie = await eins("INSERT INTO wiki_categories (organization_id, name) VALUES ($1, 'x')", [a]);
    await sql("INSERT INTO wiki_docs (organization_id, title, description, last_updated, author, status, category) VALUES ($1, 'x', 'x', '01.01.2026', 'x', 'Published', $2)", [a, kategorie]);
    await sql("INSERT INTO folders (organization_id, name) VALUES ($1, 'x')", [a]);
    const hochgeladen = await request(f.app.getHttpServer()).post(`/api/v1/orgs/${a}/files`).set('Authorization', `Bearer ${await f.tokenFuer(ids.olga)}`)
      .attach('file', Buffer.from(MARKE), 'notiz.txt');
    expect(hochgeladen.status).toBe(201);
    dateiId = hochgeladen.body.id;
    await sql("UPDATE files SET visibility = 'public' WHERE id = $1", [dateiId]);
    dateiPfad = join(f.pgApp.config.storage.dir, a, hochgeladen.body.id);
    await sql("INSERT INTO files (id, organization_id, name, original_name, storage_path, visibility) VALUES ($2::uuid, $1::uuid, 'x', 'x', $1::text || '/' || $2::text, 'public')", [a, datei]);
    await sql('INSERT INTO index_jobs (file_id, attempts, next_attempt_at) VALUES ($1, 0, now())', [datei]);
    const chat = await eins('INSERT INTO chat_sessions (organization_id, user_id) VALUES ($1, $2)', [a, ids.anna]);
    await sql("INSERT INTO chat_messages (session_id, role, content) VALUES ($1, 'user', 'x')", [chat]);
    await sql("INSERT INTO newsletter_config (organization_id, frequency, active) VALUES ($1, 'weekly', true) ON CONFLICT (organization_id) DO UPDATE SET active = true, frequency = 'weekly'", [a]);
    await sql("INSERT INTO feedback_submissions (type, description, user_id, organization_id, topic) VALUES ('bug', 'x', $1, $2, 'kalender')", [ids.anna, a]);
    await sql("INSERT INTO support_access (organization_id, user_id, reason, expires_at, ended_at) VALUES ($1, $2, 'xxx', now(), now())", [a, ADMIN]);
    await sql(`INSERT INTO audit_logs (organization_id, table_name, operation, new_data, performed_by) VALUES ($1, 'members', 'UPDATE', '{"name": "${MARKE}"}', $2), ($1, 'events', 'INSERT', NULL, $3)`, [a, ids.anna, ids.clara]);
    await sql(`INSERT INTO analytics_events (organization_id, event_name, meta_data) VALUES ($1, 'page_view', '{"title": "${MARKE}"}')`, [a]);
    await sql("INSERT INTO knowledge_base (organization_id, title, content, source_type) VALUES ($1, 'x', 'x', 'event')", [a]);
    await sql("INSERT INTO mail_outbox (organization_id, kind, recipient, subject, text_body, html_body, use_org_smtp, status, attempts, next_attempt_at) VALUES ($1, 'x', 'x', 'x', 'x', 'x', false, 'sent', 1, now())", [a]);
    await sql("INSERT INTO push_notification_queue (organization_id, kind, ref_id, title, message, url, status, attempts, next_attempt_at) VALUES ($1, 'event', $2, 'x', 'x', 'x', 'sent', 1, now())", [a, termin]);
    await sql("INSERT INTO push_subscriptions (member_id, endpoint, p256dh, auth) VALUES ($1, 'x', 'x', 'x')", [m]);

    const typen = (await sql("SELECT table_name || '.' || column_name AS s, udt_name FROM information_schema.columns WHERE table_schema = 'public'")).rows;
    const typ = new Map<string, string>(typen.map((r) => [r.s, r.udt_name]));
    for (const [tabelle, { wo, setzen }] of Object.entries(REGELN)) {
      expect(await zahl(`${tabelle} WHERE ${wo}`, [a]), `Testzeile in ${tabelle}`).toBeGreaterThan(0);
      for (const spalte of Object.keys(setzen).filter((s) => s !== 'slug')) {
        const t = typ.get(`${tabelle}.${spalte}`);
        const wert = t === 'text' || t === 'citext' ? `'${MARKE} ' || gen_random_uuid()` : t === '_text' ? `ARRAY['${MARKE}']` : t === 'jsonb' ? `'{"x": "${MARKE}"}'` : null;
        if (wert) await sql(`UPDATE ${tabelle} SET ${spalte} = ${wert} WHERE ${wo}`, [a]);
      }
    }
    await sql(`UPDATE analytics_events SET page_path = '/alpha/dashboard/calendar/${MARKE}?id=1'`);
    await sql(`UPDATE feed_items SET title = 'Wie enttäuscht wärst du ohne uns, ${MARKE}?' WHERE id = $1`, [umfrage]);
    await sql(`UPDATE poll_options SET text = 'Sehr enttäuscht, ${MARKE}' WHERE id = $1`, [option]);
    await sql("UPDATE members SET calendar_token = 'kalendertoken' WHERE id = $1", [m]);
  }

  beforeAll(async () => {
    f = await erstelleFixture('pd_platform_archiv');
    await sql('UPDATE auth_users SET is_platform_admin = true WHERE id = $1', [ADMIN]);
    await fuelle();
  });
  afterAll(async () => {
    await f.schliessen();
  });

  it('kennt jede Textspalte des Schemas (neue Spalten brauchen eine Entscheidung in REGELN)', async () => {
    const { rows } = await sql(
      `SELECT c.table_name AS t, c.column_name AS s FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND b.table_type = 'BASE TABLE' AND c.udt_name IN ('text', 'citext', 'varchar', 'json', 'jsonb', '_text', 'vector', 'bytea')`
    );
    const offen = rows.filter(({ t, s }) => !NICHT_BETROFFEN.includes(t) && !(t in LEEREN) && !(s in (REGELN[t]?.setzen ?? {})) && !REGELN[t]?.behalten?.includes(s));
    expect(offen.map((r) => `${r.t}.${r.s}`)).toEqual([]);
  });

  it('anonymisiert nur aus dem Archiv heraus', async () => {
    expect((await f.api('post', `${T}/anonymize`, ADMIN, { confirm: 'alpha' })).body.code).toBe('tenant_not_archived');
    expect((await f.api('post', `${T}/restore`, ADMIN)).body.code).toBe('tenant_not_archived');
  });

  it('sperrt den archivierten Mandanten überall, ohne Daten zu verlieren, und stellt ihn wieder her', async () => {
    const zugaenge = async () => ({
      mitgliedschaften: (await f.api('get', '/api/v1/me/memberships', ids.anna)).body.length,
      dashboard: (await f.api('get', `/api/v1/orgs/${ids.alpha}/statistics`, ids.olga)).status,
      seite: (await oeffentlich('/public/organizations/alpha')).status,
      uebersicht: (await oeffentlich('/public/organizations/alpha/overview')).status,
      plaene: (await oeffentlich('/public/organizations/alpha/booking-calendars')).body.length,
      gasttermine: (await f.api('get', `/api/v1/orgs/${ids.beta}/guest-events`, ids.bernd)).body.length,
      termin: (await oeffentlich(`/public/events/${termin}`)).status,
      datei: (await oeffentlich(`/public/files/${dateiId}`)).status,
      abo: (await oeffentlich('/public/ical?token=kalendertoken')).status,
      kalender: (await oeffentlich('/public/ical?org=alpha')).status,
      sitemap: (await request(f.app.getHttpServer()).get('/api/v1/public/sitemap.xml').buffer(true).parse((res, fertig) => {
        let t = '';
        res.on('data', (c: Buffer) => (t += c.toString()));
        res.on('end', () => fertig(null, t));
      })).body.includes('/alpha<'),
      kuerzelFrei: (await oeffentlich('/public/slugs/alpha')).body.available,
    });
    const offen = { mitgliedschaften: 1, dashboard: 200, seite: 200, uebersicht: 200, plaene: 1, gasttermine: 1, termin: 200, datei: 200, abo: 200, kalender: 200, sitemap: true, kuerzelFrei: false };
    expect(await zugaenge()).toEqual(offen);
    expect((await f.api('post', `${T}/support`, ADMIN, { reason: 'Ticket 1', minutes: 60 })).status).toBe(201);
    const vorher = await zahl('members WHERE organization_id = $1 AND NOT is_support', [ids.alpha]);

    const archiviert = await f.api('post', `${T}/archive`, ADMIN);
    expect(archiviert.status).toBe(200);
    expect(archiviert.body.archived_at).not.toBeNull();
    expect(await zugaenge()).toEqual({ mitgliedschaften: 0, dashboard: 403, seite: 404, uebersicht: 404, plaene: 0, gasttermine: 0, termin: 404, datei: 404, abo: 401, kalender: 404, sitemap: false, kuerzelFrei: false });
    expect(await zahl('support_access WHERE organization_id = $1 AND ended_at IS NULL', [ids.alpha])).toBe(0);
    expect((await f.api('post', `${T}/archive`, ADMIN)).body.code).toBe('tenant_archived');
    expect((await f.api('post', `${T}/support`, ADMIN, { reason: 'Ticket 1', minutes: 60 })).body.code).toBe('tenant_archived');
    expect((await f.api('patch', T, ADMIN, { name: 'Neu' })).body.code).toBe('tenant_archived');
    expect(await f.app.get(NewsletterService).faelligeVersenden()).toBe(0);
    expect((await f.api('get', '/api/v1/platform/overview', ADMIN)).body).toMatchObject({ tenants: 1, archived_tenants: 1, members: 2 });

    expect((await f.api('post', `${T}/restore`, ADMIN)).body.archived_at).toBeNull();
    expect(await zugaenge()).toEqual(offen);
    expect(await zahl('members WHERE organization_id = $1 AND NOT is_support', [ids.alpha])).toBe(vorher);
  });

  it('entfernt beim Anonymisieren alles Persönliche und behält Zahlen, Zeitpunkte und Verknüpfungen', async () => {
    const statistik = async () => (await f.api('get', `${T}/statistics`, ADMIN)).body;
    const kennzahlen = async () => (await f.api('get', '/api/v1/platform/kpis', ADMIN)).body;
    const zeilen = async () => {
      const n: Record<string, number> = {};
      for (const [t, { wo }] of Object.entries(REGELN)) if (t !== 'audit_logs') n[t] = await zahl(`${t} WHERE ${wo}`, [ids.alpha]);
      return n;
    };
    const personen = () => zahl('(SELECT DISTINCT performed_by FROM audit_logs WHERE organization_id = $1 AND performed_by <> $2) x', [ids.alpha, ADMIN]);
    await f.api('post', `${T}/archive`, ADMIN);
    const vorher = { statistik: await statistik(), zeilen: await zeilen(), kpi: (await kennzahlen()).tenants.find((t: { id: string }) => t.id === ids.alpha), personen: await personen() };
    expect(vorher.statistik.activeMembers).toBe(4);
    expect(existsSync(dateiPfad)).toBe(true);

    expect((await f.api('post', `${T}/anonymize`, ADMIN, { confirm: 'falsch' })).status).toBe(400);
    expect(await zahl(`members WHERE name LIKE '${MARKE}%'`)).toBeGreaterThan(0);
    const antwort = await f.api('post', `${T}/anonymize`, ADMIN, { confirm: 'alpha' });
    expect(antwort.status).toBe(200);
    expect(antwort.body.anonymized_at).not.toBeNull();
    expect(antwort.body.slug).toMatch(/^archiv-[0-9a-f]{8}$/);

    // Marke, Kürzel, echte Adressen und echte Konto-IDs stehen in keiner Zeile mehr, die zum Mandanten gehört.
    for (const [t, wo] of [...Object.entries(REGELN).map(([t, r]) => [t, r.wo]), ...Object.entries(LEEREN)]) {
      const { rows } = await sql(`SELECT to_jsonb(x)::text AS z FROM ${t} x WHERE ${wo}`, [ids.alpha]);
      const text = rows.map((r) => r.z).join('\n');
      expect(text, t).not.toMatch(new RegExp(`${MARKE}|@example\\.org|${[ids.olga, ids.anna, ids.clara, ids.paul].join('|')}`));
    }
    expect(existsSync(dateiPfad)).toBe(false);

    expect({ statistik: await statistik(), zeilen: await zeilen(), personen: await personen() }).toEqual({ statistik: vorher.statistik, zeilen: vorher.zeilen, personen: vorher.personen });
    const nachher = await kennzahlen();
    expect(nachher.tenants.find((t: { id: string }) => t.id === ids.alpha)).toEqual({ ...vorher.kpi, name: antwort.body.name, slug: antwort.body.slug });
    expect(nachher.polls).toEqual([{ poll: 'Wie enttäuscht wärst du?', answer: 'sehr', votes: 1, percent: 100 }]);
    expect((await sql('SELECT page_path FROM analytics_events WHERE organization_id = $1', [ids.alpha])).rows).toEqual([{ page_path: '/dashboard/calendar' }]);
  });

  it('lässt andere Mandanten und dort benötigte Konten unberührt; übrige Konten sind keine Personen mehr', async () => {
    const echte = (await sql("SELECT id FROM auth_users WHERE email LIKE '%@example.org' ORDER BY id")).rows.map((r) => r.id);
    expect(echte).toEqual([ids.clara, ids.bernd, ADMIN]); // Clara ist noch in Beta
    expect((await f.api('get', '/api/v1/me/memberships', ids.clara)).body.map((m: { organization_slug: string }) => m.organization_slug)).toEqual(['beta']);
    expect((await sql('SELECT name FROM members WHERE organization_id = $1 ORDER BY name', [ids.beta])).rows).toEqual([{ name: 'Bernd' }, { name: 'Clara' }]);
    expect(await zahl("auth_users WHERE email LIKE 'anonym-%' AND NOT is_blocked")).toBe(0);
  });

  it('ist endgültig: kein Wiederherstellen; das alte Kürzel ist wieder frei', async () => {
    expect((await f.api('post', `${T}/restore`, ADMIN)).body.code).toBe('tenant_anonymized');
    expect((await oeffentlich('/public/slugs/alpha')).body.available).toBe(true);
  });
});
