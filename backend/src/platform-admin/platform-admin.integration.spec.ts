import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import request from 'supertest';

import { BcryptPasswordHasher } from '../auth/password-hasher';
import { SchedulerService } from '../jobs/scheduler.service';
import { erstelleFixture, ids, type Fixture } from '../../test/fixture';
import { legeAdminKontoAn, uebernehmeAdminAusUmgebung } from './admin-account';

const P = '/api/v1/platform';
const ADMIN = ids.dora; // Konto ohne Mitgliedschaft
const PASSWORT = 'admin-passwort-1';

describe('Admin-Bereich der Plattform', () => {
  let f: Fixture;
  const sql = (text: string, werte: unknown[] = []) => f.admin.query(text, werte);
  const starte = (orgId: string = ids.alpha, body: object = { reason: 'Ticket 17', minutes: 60 }) => f.api('post', `${P}/tenants/${orgId}/support`, ADMIN, body);
  const anmelden = (email: string, password: string) => request(f.app.getHttpServer()).post('/api/v1/auth/login').send({ email, password });

  beforeAll(async () => {
    f = await erstelleFixture('pd_platform_admin');
    await sql('UPDATE auth_users SET is_platform_admin = true, password_hash = $2 WHERE id = $1', [ADMIN, new BcryptPasswordHasher().hash(PASSWORT)]);
  });
  afterAll(async () => {
    await f.schliessen();
  });

  it('lässt nur Plattformadministratoren hinein, auch keine Besitzer von Mandanten', async () => {
    const t = `${P}/tenants/${ids.alpha}`;
    const aufrufe: Array<['get' | 'post' | 'patch' | 'delete', string, object?]> = [
      ['get', `${P}/overview`], ['get', `${P}/kpis`], ['get', `${P}/tenants`], ['get', t], ['get', `${t}/members`], ['get', `${t}/statistics`],
      ['get', `${t}/support`], ['get', `${P}/support`], ['post', `${P}/tenants`, { name: 'X', slug: 'xxx-yyy', owner_email: 'x@example.org' }], ['patch', t, { name: 'Gekapert' }],
      ['post', `${t}/archive`], ['post', `${t}/restore`], ['post', `${t}/anonymize`, { confirm: 'alpha' }], ['post', `${t}/support`, { reason: 'test', minutes: 60 }], ['delete', `${t}/support`],
      ['post', `${P}/account/email`, { email: 'x@example.org', currentPassword: 'egal' }],
    ];
    for (const [methode, pfad, body] of aufrufe) {
      expect((await f.api(methode, pfad, ids.olga, body)).status, `${methode} ${pfad}`).toBe(403);
      expect((await f.api(methode, pfad, null, body)).status, `anonym ${methode} ${pfad}`).toBe(401);
    }
    expect((await sql('SELECT name FROM organizations WHERE id = $1', [ids.alpha])).rows[0].name).toBe('Alpha e. V.');
  });

  describe('Mandanten', () => {
    it('listet Mandanten mit Besitzer und Mitgliederzahl und zeigt, wer darin ist', async () => {
      const liste = (await f.api('get', `${P}/tenants`, ADMIN)).body;
      expect(liste.map((m: { slug: string }) => m.slug)).toEqual(['alpha', 'beta']);
      expect(liste[0]).toMatchObject({ owner_email: 'olga@example.org', member_count: 4, linked_count: 4 });

      const mitglieder = (await f.api('get', `${P}/tenants/${ids.alpha}/members`, ADMIN)).body;
      expect(mitglieder.map((m: { name: string }) => m.name)).toEqual(['Anna', 'Clara', 'Olga', 'Paul']);
      expect(mitglieder[2]).toMatchObject({ is_owner: true, is_admin: true, has_account: true, is_support: false });
      expect(mitglieder[0]).toMatchObject({ is_owner: false, is_admin: false });
      expect(JSON.stringify(mitglieder)).not.toMatch(/token|password/);
    });

    it('liefert die Kennzahlen des Dashboards ohne Mitgliedschaft', async () => {
      const plattform = (await f.api('get', `${P}/tenants/${ids.alpha}/statistics`, ADMIN)).body;
      expect(plattform).toEqual((await f.api('get', `/api/v1/orgs/${ids.alpha}/statistics`, ids.olga)).body);
      expect(plattform.totalMembers).toBe(4);
    });

    it('legt einen Mandanten mit neuem Besitzer an und lädt ihn ein; das Protokoll nennt den Admin', async () => {
      const antwort = await f.api('post', `${P}/tenants`, ADMIN, { name: 'Gamma e. V.', slug: 'gamma', owner_email: 'Greta@Example.org', owner_name: 'Greta' });
      expect(antwort.status).toBe(201);
      expect(antwort.body).toMatchObject({ slug: 'gamma', owner_email: 'greta@example.org', member_count: 1 });
      expect(f.pgApp.mailer.sendInvitationEmail).toHaveBeenCalledWith('greta@example.org', expect.stringContaining('type=magic'), 'Gamma e. V.');
      const mitglied = (await f.api('get', `${P}/tenants/${antwort.body.id}/members`, ADMIN)).body[0];
      expect(mitglied).toMatchObject({ name: 'Greta', is_owner: true, has_account: false });
      expect((await sql("SELECT performed_by FROM audit_logs WHERE organization_id = $1 AND table_name = 'organizations'", [antwort.body.id])).rows).toEqual([{ performed_by: ADMIN }]);
    });

    it('schickt einem bestehenden Konto keine Einladung', async () => {
      f.pgApp.mailer.sendInvitationEmail.mockClear();
      expect((await f.api('post', `${P}/tenants`, ADMIN, { name: 'Delta', slug: 'delta', owner_email: 'paul@example.org' })).status).toBe(201);
      expect(f.pgApp.mailer.sendInvitationEmail).not.toHaveBeenCalled();
      expect(f.pgApp.mailer.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('lehnt vergebene und reservierte Kürzel ab, ohne ein Konto zu hinterlassen', async () => {
      const neu = (slug: string) => f.api('post', `${P}/tenants`, ADMIN, { name: 'Neu', slug, owner_email: 'niemand@example.org' });
      expect((await neu('beta')).body.code).toBe('slug_taken');
      expect((await neu('admin')).status).toBe(400);
      expect((await sql("SELECT 1 FROM auth_users WHERE email = 'niemand@example.org'")).rowCount).toBe(0);
    });

    it('ändert Stammdaten, Tarif und Limit; ungültige Werte und fremde Felder werden abgewiesen', async () => {
      const pfad = `${P}/tenants/${ids.beta}`;
      const antwort = await f.api('patch', pfad, ADMIN, { name: 'Beta neu', slug: 'beta-neu', subscription_tier: 'pro', max_members: 50, description: null });
      expect(antwort.body).toMatchObject({ name: 'Beta neu', slug: 'beta-neu', subscription_tier: 'pro', max_members: 50 });
      expect((await f.api('patch', pfad, ADMIN, { slug: 'alpha' })).body.code).toBe('slug_taken');
      for (const falsch of [{ name: null }, { name: '  ' }, { max_members: 0 }, { subscription_tier: 'gold' }, { owner_id: ids.anna }]) {
        expect((await f.api('patch', pfad, ADMIN, falsch)).status, JSON.stringify(falsch)).toBe(400);
      }
      expect((await f.api('patch', `${P}/tenants/${ids.unbekannt}`, ADMIN, { name: 'x' })).status).toBe(404);
    });

    it('überträgt den Besitz nur an Mitglieder dieses Mandanten und macht sie zu Administratoren', async () => {
      const pfad = `${P}/tenants/${ids.beta}`;
      expect((await f.api('patch', pfad, ADMIN, { owner_member_id: ids.annaMitglied })).status).toBe(400);
      expect((await f.api('patch', pfad, ADMIN, { owner_member_id: ids.claraBeta })).body.owner_email).toBe('clara@example.org');
      const clara = (await f.api('get', `/api/v1/orgs/${ids.beta}/members/me`, ids.clara)).body;
      expect(clara).toMatchObject({ app_role: 'admin', role_id: ids.betaAdminRolle, access: { isOwner: true } });
    });
  });

  describe('Support-Zugriff', () => {
    it('gibt vorher keinen Zugriff, danach Administratorrechte, und endet mit dem Beenden', async () => {
      const seite = `/api/v1/orgs/${ids.alpha}/members`;
      expect((await f.api('get', seite, ADMIN)).status).toBe(403);
      const start = await starte();
      expect(start.status).toBe(201);
      expect(start.body).toMatchObject({ organization_slug: 'alpha', reason: 'Ticket 17', active: true });
      expect((await f.api('get', `${P}/support`, ADMIN)).body).toHaveLength(1);
      expect((await f.api('get', `/api/v1/orgs/${ids.beta}/members`, ADMIN)).status).toBe(403); // nur dieser Mandant

      const liste = (await f.api('get', seite, ADMIN)).body;
      const support = liste.find((m: { name: string }) => m.name === 'PulseDeck Support');
      expect(support.email).toMatch(/@pulsedeck\.invalid$/); // Anmeldeadresse bleibt verborgen
      expect((await f.api('patch', `${seite}/${ids.annaMitglied}`, ADMIN, { department: 'Kasse' })).status).toBe(200);

      expect((await f.api('delete', `${P}/tenants/${ids.alpha}/support`, ADMIN)).status).toBe(204);
      expect((await f.api('get', seite, ADMIN)).status).toBe(403);
      expect((await f.api('get', seite, ids.olga)).body).toHaveLength(4);
      expect((await f.api('delete', `${P}/tenants/${ids.alpha}/support`, ADMIN)).status).toBe(404);
    });

    it('steht mit Grund und Ende im Protokoll des Mandanten', async () => {
      const logs = (await f.api('get', `/api/v1/orgs/${ids.alpha}/audit-logs?table=support_access`, ids.olga)).body;
      expect(logs).toHaveLength(2);
      expect(logs[1].new_data).toMatchObject({ reason: 'Ticket 17' });
      expect(logs[0].new_data).toMatchObject({ expired: false });
    });

    it('verlangt Grund und erlaubte Dauer und einen Mandanten, in dem das Konto nicht schon Mitglied ist', async () => {
      expect((await starte(ids.alpha, { reason: ' ', minutes: 60 })).status).toBe(400);
      expect((await starte(ids.alpha, { reason: 'lang', minutes: 9999 })).status).toBe(400);
      expect((await starte(ids.unbekannt)).status).toBe(404);
      await sql('UPDATE auth_users SET is_platform_admin = true WHERE id = $1', [ids.paul]);
      expect((await f.api('post', `${P}/tenants/${ids.alpha}/support`, ids.paul, { reason: 'test', minutes: 60 })).body.code).toBe('already_member');
      await sql('UPDATE auth_users SET is_platform_admin = false WHERE id = $1', [ids.paul]);
    });

    it('gilt ab dem Ablauf nicht mehr, auch bevor aufgeräumt wurde; der Scheduler entfernt das Mitglied', async () => {
      await starte();
      const ich = `/api/v1/orgs/${ids.alpha}/members/me`;
      expect((await f.api('get', ich, ADMIN)).status).toBe(200);
      expect((await f.api('get', '/api/v1/me/memberships', ADMIN)).body).toHaveLength(1);
      await sql("UPDATE support_access SET expires_at = now() WHERE ended_at IS NULL");
      expect((await f.api('get', ich, ADMIN)).status).toBe(403);
      expect((await f.api('get', '/api/v1/me/memberships', ADMIN)).body).toHaveLength(0);

      await f.app.get(SchedulerService).tick();
      expect((await sql('SELECT 1 FROM members WHERE is_support')).rowCount).toBe(0);
      const verlauf = (await f.api('get', `${P}/tenants/${ids.alpha}/support`, ADMIN)).body;
      expect(verlauf[0]).toMatchObject({ active: false });
      expect(verlauf[0].ended_at).toBe(verlauf[0].expires_at);
    });

    it('endet sofort, wenn das Konto kein Plattformadministrator mehr ist', async () => {
      await starte();
      await sql('UPDATE auth_users SET is_platform_admin = false WHERE id = $1', [ADMIN]);
      expect((await f.api('get', `/api/v1/orgs/${ids.alpha}/members/me`, ADMIN)).status).toBe(403);
      await sql('UPDATE auth_users SET is_platform_admin = true WHERE id = $1', [ADMIN]);
    });

    it('kann der Mandant selbst beenden, ohne dass dabei das Admin-Konto gelöscht wird', async () => {
      const memberId = (await sql('SELECT id FROM members WHERE is_support')).rows[0].id;
      expect((await f.api('delete', `/api/v1/orgs/${ids.alpha}/members/${memberId}`, ids.olga)).status).toBeLessThan(300);
      expect((await f.api('get', `/api/v1/orgs/${ids.alpha}/members/me`, ADMIN)).status).toBe(403);
      expect((await f.api('get', `${P}/support`, ADMIN)).body).toHaveLength(0);
      expect((await sql('SELECT 1 FROM auth_users WHERE id = $1', [ADMIN])).rowCount).toBe(1);
    });

    it('zählt nicht als Administrator oder Mitglied', async () => {
      await starte();
      expect((await f.api('get', `${P}/tenants/${ids.alpha}`, ADMIN)).body.member_count).toBe(4);
      expect((await f.api('get', `/api/v1/orgs/${ids.alpha}/statistics`, ids.olga)).body.totalMembers).toBe(4);
      await sql('UPDATE organizations SET owner_id = NULL WHERE id = $1', [ids.alpha]);
      const antwort = await f.api('patch', `/api/v1/orgs/${ids.alpha}/members/${ids.olgaMitglied}`, ids.olga, { role_id: ids.alphaMitgliedRolle });
      expect(antwort.body.code).toBe('last_admin');
      await sql('UPDATE organizations SET owner_id = $2 WHERE id = $1', [ids.alpha, ids.olga]);
    });

    it('lässt Beiträge des Supports stehen, nimmt dem Autor aber Konto und Rechte', async () => {
      const memberId = (await sql('SELECT id FROM members WHERE is_support')).rows[0].id;
      await sql("INSERT INTO feed_items (organization_id, author_id, title, content, status) VALUES ($1, $2, 'Hinweis', 'Text', 'approved')", [ids.alpha, memberId]);
      expect((await f.api('delete', `${P}/tenants/${ids.alpha}/support`, ADMIN)).status).toBe(204);
      expect((await sql('SELECT user_id, app_role, role_id, status FROM members WHERE id = $1', [memberId])).rows[0]).toEqual({ user_id: null, app_role: 'member', role_id: ids.alphaMitgliedRolle, status: 'Inactive' });
      expect((await f.api('get', `/api/v1/orgs/${ids.alpha}/members/me`, ADMIN)).status).toBe(403);
      expect((await starte()).status).toBe(201); // ein neuer Zugriff kollidiert nicht mit der alten Zeile
      await f.api('delete', `${P}/tenants/${ids.alpha}/support`, ADMIN);
    });
  });

  it('liefert Übersicht und Kennzahlen je Mandant; junge Mandanten gelten als noch nicht messbar', async () => {
    const uebersicht = (await f.api('get', `${P}/overview`, ADMIN)).body;
    expect(uebersicht).toMatchObject({ tenants: 4, new_tenants_30d: 4 });
    await sql("UPDATE organizations SET created_at = now() - interval '60 days' WHERE id = $1", [ids.alpha]);
    const { tenants, acquisition, polls } = (await f.api('get', `${P}/kpis`, ADMIN)).body;
    const alpha = tenants.find((t: { slug: string }) => t.slug === 'alpha');
    expect(alpha).toMatchObject({ activated: false, reach_percent: 100, active_weeks: 0, pinned_read_percent: null });
    expect(tenants.find((t: { slug: string }) => t.slug === 'gamma')).toMatchObject({ activated: null, reach_percent: null, active_weeks: null });
    expect(acquisition.length).toBeGreaterThan(0);
    expect(polls).toEqual([]);
  });

  it('kennt keinen Weg, einen Mandanten zu löschen', async () => {
    expect((await f.api('delete', `${P}/tenants/${ids.alpha}?confirm=alpha`, ADMIN)).status).toBe(404);
  });

  describe('Admin-Konto', () => {
    it('ändert die Anmeldeadresse nur mit aktuellem Passwort und entwertet offene Links', async () => {
      const aendere = (email: string, currentPassword: string) => f.api('post', `${P}/account/email`, ADMIN, { email, currentPassword });
      await sql("INSERT INTO verification_tokens (purpose, token_hash, user_id, expires_at) VALUES ('password_reset', 'h', $1, now() + interval '1 hour')", [ADMIN]);
      expect((await aendere('chef@example.org', 'falsch')).status).toBe(403);
      expect((await aendere('bernd@example.org', PASSWORT)).body.code).toBe('email_taken');
      expect((await aendere('chef@example.org', PASSWORT)).status).toBe(204);
      expect((await sql('SELECT 1 FROM verification_tokens WHERE user_id = $1', [ADMIN])).rowCount).toBe(0);
      expect((await anmelden('dora@example.org', PASSWORT)).status).toBe(401);
      expect((await anmelden('chef@example.org', PASSWORT)).status).toBe(200);
    });

    it('entsteht per Befehl, wird nie versehentlich überschrieben und lässt sich zurücksetzen', async () => {
      const pool = new Pool({ connectionString: f.pgApp.config.databaseUrl, max: 1 });
      try {
        const konto = await legeAdminKontoAn(pool, { email: 'Admin@Example.org' });
        expect(konto).toMatchObject({ email: 'admin@example.org', neu: true });
        const sitzung = await anmelden('admin@example.org', konto.passwort);
        expect((await request(f.app.getHttpServer()).get(`${P}/tenants`).set('Authorization', `Bearer ${sitzung.body.accessToken}`)).body.code).toBe('mfa_required');

        await expect(legeAdminKontoAn(pool, { email: 'admin@example.org', passwort: 'neues-passwort' })).rejects.toThrow('existiert bereits');
        await expect(legeAdminKontoAn(pool, { email: 'b@example.org', passwort: 'kurz' })).rejects.toThrow('mindestens 12');
        await legeAdminKontoAn(pool, { email: 'admin@example.org', passwort: 'neues-passwort', zuruecksetzen: true });
        expect((await anmelden('admin@example.org', konto.passwort)).status).toBe(401);
        expect((await anmelden('admin@example.org', 'neues-passwort')).status).toBe(200);
      } finally {
        await pool.end();
      }
    });

    it('übernimmt Werte aus der Umgebung genau einmal, auch neben anderen Admin-Konten und für vorhandene Konten', async () => {
      const pool = new Pool({ connectionString: f.pgApp.config.databaseUrl, max: 2 });
      const start = { email: 'Start@Example.org', passwort: 'start-passwort-1' };
      const uebernimm = (werte: typeof start) => uebernehmeAdminAusUmgebung(pool, werte);
      try {
        await expect(uebernimm({ ...start, passwort: 'kurz' })).rejects.toThrow('mindestens 12');

        // zwei Instanzen starten gleichzeitig; ein anderes Admin-Konto gibt es schon
        const ergebnisse = await Promise.all([uebernimm(start), uebernimm(start)]);
        expect(ergebnisse.filter((e) => e.uebernommen)).toEqual([expect.objectContaining({ neu: true })]);
        expect(ergebnisse.find((e) => e.uebernommen)).not.toMatchObject({ weitereAdmins: 0 });
        const sitzung = await anmelden('start@example.org', start.passwort);
        expect(sitzung.status).toBe(200);
        expect((await request(f.app.getHttpServer()).get(`${P}/tenants`).set('Authorization', `Bearer ${sitzung.body.accessToken}`)).body.code).toBe('mfa_required');

        // Adresse und Passwort in der Oberfläche geändert: Der nächste Start mit alten Werten ändert nichts und legt nichts an
        await sql("UPDATE auth_users SET email = 'neu@example.org', password_hash = $1 WHERE email = 'start@example.org'", [new BcryptPasswordHasher().hash('selbst-geaendert')]);
        expect(await uebernimm(start)).toEqual({ uebernommen: false });
        expect((await sql("SELECT 1 FROM auth_users WHERE email = 'start@example.org'")).rowCount).toBe(0);
        expect((await anmelden('neu@example.org', 'selbst-geaendert')).status).toBe(200);

        // Korrektur in der Umgebung wirkt, auch nach zu vielen Fehlversuchen und für ein gewöhnliches Konto
        const versuche = async () => (await sql("SELECT 1 FROM rate_limits WHERE key LIKE 'login:paul@example.org:%'")).rowCount;
        await anmelden('paul@example.org', 'falsch-falsch');
        expect(await versuche()).toBe(1);
        expect(await uebernimm({ email: 'paul@example.org', passwort: 'korrigiert-2026' })).toMatchObject({ uebernommen: true, neu: false });
        expect(await versuche()).toBe(0);
        expect((await anmelden('paul@example.org', 'korrigiert-2026')).status).toBe(200);
        expect((await sql('SELECT fingerprint FROM platform_admin_env')).rows).toEqual([{ fingerprint: expect.stringMatching(/^\$2/) }]);
      } finally {
        await pool.end();
      }
    });
  });
});
