import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { stubMatchMedia, stubResizeObserver } from '../../../../testing/browser-stubs';
import { AuthService } from '../../../shared/services/auth.service';
import { MfaService } from '../../../shared/services/mfa.service';
import { OrganizationService } from '../../../shared/services/organization.service';
import { SupportAccessService } from '../../../shared/services/support-access.service';
import { MANDANT, MITGLIED, repoAttrappe } from '../admin.testdaten';
import { ADMIN_REPOSITORY } from '../domain/admin.repository';
import { AdminAccountComponent } from './admin-account.component';
import { AdminOverviewComponent } from './admin-overview.component';
import { TenantDetailComponent } from './tenant-detail.component';
import { TenantListComponent } from './tenant-list.component';

const repo = { aktuell: repoAttrappe() };
const support = { starten: vi.fn(), beenden: vi.fn(), aktualisieren: vi.fn() };
const mfa = { status: signal(null), laden: vi.fn().mockResolvedValue({ enabled: true, verified: true, recoveryCodesLeft: 9 }), neueCodes: vi.fn() };
const auth = { account: signal({ email: 'admin@example.org' }), changePassword: vi.fn(), refreshMember: vi.fn() };

beforeEach(() => {
    stubMatchMedia();
    stubResizeObserver();
    repo.aktuell = repoAttrappe();
    support.starten.mockReset().mockResolvedValue({ organization_slug: 'verein' });
    auth.changePassword.mockReset().mockResolvedValue(undefined);
    auth.refreshMember.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
        providers: [
            provideNoopAnimations(), provideRouter([]),
            { provide: ADMIN_REPOSITORY, useValue: repo.aktuell }, { provide: SupportAccessService, useValue: support }, { provide: AuthService, useValue: auth }, { provide: MfaService, useValue: mfa },
            { provide: OrganizationService, useValue: { slugify: (t: string) => t.toLowerCase().replace(/\s+/g, '-') } },
            { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'o1' }) } } },
        ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
});

const text = (el: unknown) => ((el as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');

describe('AdminOverviewComponent', () => {
    it('zeigt Kacheln, Kennzahlen und Herkunft; Unmessbares als Strich', async () => {
        const f = TestBed.createComponent(AdminOverviewComponent);
        await f.whenStable();
        f.detectChanges();
        const inhalt = text(f.nativeElement);
        expect(inhalt).toContain('1.234');
        expect(inhalt).toContain('1,5 MB');
        expect(inhalt).toContain('nicht aktiviert');
        expect(inhalt).toContain('Fehlt: 5 Mitglieder, 3 Beteiligte');
        expect(inhalt).toContain('2 von 4–65 %');
        expect(inhalt).toContain('Suche');
    });
    it('meldet einen Ladefehler', async () => {
        repo.aktuell.uebersicht.mockRejectedValue(new Error('Server nicht erreichbar'));
        const f = TestBed.createComponent(AdminOverviewComponent);
        await f.whenStable();
        expect(f.componentInstance.fehler()).toBe('Server nicht erreichbar');
    });
});

describe('TenantListComponent', () => {
    it('sucht in Name, Kürzel und Besitzer', async () => {
        const f = TestBed.createComponent(TenantListComponent);
        await f.whenStable();
        f.componentInstance.suche.set('CHEF@');
        expect(f.componentInstance.treffer().map((m) => m.id)).toEqual(['o1']);
        f.componentInstance.suche.set('chor');
        expect(f.componentInstance.treffer().map((m) => m.id)).toEqual(['o2']);
    });
    it('trennt laufende und archivierte Mandanten', async () => {
        repo.aktuell.mandanten.mockResolvedValue([MANDANT, { ...MANDANT, id: 'alt', archived_at: '2026-12-30T10:00:00Z' }]);
        const f = TestBed.createComponent(TenantListComponent);
        await f.whenStable();
        expect(f.componentInstance.treffer().map((m) => m.id)).toEqual(['o1']);
        f.componentInstance.ansicht.set('archiv');
        expect(f.componentInstance.treffer().map((m) => m.id)).toEqual(['alt']);
    });
    it('schlägt das Kürzel vor, überschreibt aber kein selbst eingegebenes', () => {
        const c = TestBed.createComponent(TenantListComponent).componentInstance;
        c.form.controls.name.setValue('Mein Verein');
        c.nameGeaendert();
        expect(c.form.controls.slug.value).toBe('mein-verein');
        c.form.controls.slug.setValue('mv');
        c.form.controls.slug.markAsDirty();
        c.nameGeaendert();
        expect(c.form.controls.slug.value).toBe('mv');
    });
    it('legt an und öffnet den neuen Mandanten; ein Fehler bleibt im Dialog', async () => {
        const c = TestBed.createComponent(TenantListComponent).componentInstance;
        c.form.setValue({ name: 'Neu', slug: 'neu', owner_email: 'chef@example.org', owner_name: '' });
        await c.anlegen();
        expect(repo.aktuell.anlegen).toHaveBeenCalledWith({ name: 'Neu', slug: 'neu', owner_email: 'chef@example.org' });
        expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/admin/mandanten', 'neu']);
        repo.aktuell.anlegen.mockRejectedValue(new Error('Kürzel ist vergeben'));
        await c.anlegen();
        expect(c.formFehler()).toBe('Kürzel ist vergeben');
    });
});

describe('TenantDetailComponent', () => {
    async function aufbau() {
        const f = TestBed.createComponent(TenantDetailComponent);
        await f.whenStable();
        f.detectChanges();
        return { f, c: f.componentInstance };
    }

    it('speichert nur geänderte Felder und ohne Änderung nichts', async () => {
        const { f, c } = await aufbau();
        c.speichern();
        expect(repo.aktuell.aendern).not.toHaveBeenCalled();
        c.form.controls.max_members.setValue(80);
        c.speichern();
        await f.whenStable();
        expect(repo.aktuell.aendern).toHaveBeenCalledWith('o1', { max_members: 80 });
    });
    it('bietet als neuen Besitzer nur andere Mitglieder mit Konto an, nicht den Support', async () => {
        const andere = { ...MITGLIED, is_owner: false };
        repo.aktuell.mitglieder.mockResolvedValue([MITGLIED, { ...andere, id: 'm2' }, { ...andere, id: 'm3', has_account: false }, { ...andere, id: 'm4', is_support: true }]);
        const { c } = await aufbau();
        expect(c.besitzerOptionen().map((m) => m.id)).toEqual(['m2']);
    });
    it('öffnet nach dem Start des Supports das Dashboard des Mandanten', async () => {
        const { f, c } = await aufbau();
        c.grund = ' Fehler prüfen ';
        c.supportStarten();
        await f.whenStable();
        expect(support.starten).toHaveBeenCalledWith('o1', { reason: 'Fehler prüfen', minutes: 60 });
        expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/', 'verein', 'dashboard']);
    });
    it('bietet laufenden Mandanten nur das Archivieren an, archivierten Wiederherstellen und Anonymisieren', async () => {
        const { f } = await aufbau();
        expect(text(f.nativeElement)).toContain('Support starten');
        expect(text(f.nativeElement)).not.toContain('Anonymisieren');
        f.destroy();
        repo.aktuell.mandant.mockResolvedValue({ ...MANDANT, archived_at: '2026-12-30T10:00:00Z' });
        const archiv = text((await aufbau()).f.nativeElement);
        expect(archiv).toContain('Wiederherstellen');
        expect(archiv).toContain('Anonymisieren');
        expect(archiv).not.toContain('Support starten');
        expect(archiv).not.toContain('Bearbeiten');
    });
    it('zeigt nach dem Archivieren die Statistik statt des verschwundenen Reiters', async () => {
        const { f, c } = await aufbau();
        c.reiter.set('stammdaten');
        repo.aktuell.mandant.mockResolvedValue({ ...MANDANT, archived_at: '2026-12-30T10:00:00Z' });
        c.archivieren();
        await f.whenStable();
        expect(c.store.mandant()?.archived_at).not.toBeNull();
        expect(c.reiter()).toBe('statistik');
    });
    it('anonymisiert mit der eingegebenen Bestätigung; ein Fehler bleibt im Dialog', async () => {
        const { f, c } = await aufbau();
        repo.aktuell.anonymisieren.mockRejectedValue(new Error('Bestätigung stimmt nicht'));
        c.anonymDialog.set(true);
        c.bestaetigung.set('verein');
        c.anonymisieren();
        await f.whenStable();
        expect(repo.aktuell.anonymisieren).toHaveBeenCalledWith('o1', 'verein');
        expect(c.anonymDialog()).toBe(true);
        expect(c.fehler()).toBe('Bestätigung stimmt nicht');
    });
});

describe('AdminAccountComponent', () => {
    it('zeigt neue Wiederherstellungscodes nach einem gültigen Code, sonst die Meldung', async () => {
        const f = TestBed.createComponent(AdminAccountComponent);
        const c = f.componentInstance;
        c.mfaCode.set('000000');
        mfa.neueCodes.mockRejectedValueOnce(new Error('Der Code ist falsch'));
        await c.codesErneuern();
        expect(c.mfaFehler()).toBe('Der Code ist falsch');
        mfa.neueCodes.mockResolvedValueOnce(['AAAA-BBBB-CCCC-DDDD']);
        c.mfaCode.set(' 123456 ');
        await c.codesErneuern();
        f.detectChanges();
        expect(mfa.neueCodes).toHaveBeenLastCalledWith('123456');
        expect(text(f.nativeElement)).toContain('AAAA-BBBB-CCCC-DDDD');
    });
    it('ändert die E-Mail-Adresse mit aktuellem Passwort', async () => {
        const c = TestBed.createComponent(AdminAccountComponent).componentInstance;
        c.emailForm.setValue({ email: 'neu@example.org', passwort: 'geheim123' });
        await c.emailAendern();
        expect(repo.aktuell.emailAendern).toHaveBeenCalledWith('neu@example.org', 'geheim123');
        expect(auth.refreshMember).toHaveBeenCalled();
        expect(c.emailErgebnis()?.ok).toBe(true);
    });
    it('ändert das Passwort nur bei gleicher Wiederholung', async () => {
        const c = TestBed.createComponent(AdminAccountComponent).componentInstance;
        c.passwortForm.setValue({ alt: 'geheim123', neu: 'neuesPasswort1', wiederholung: 'anders' });
        await c.passwortAendern();
        expect(auth.changePassword).not.toHaveBeenCalled();
        c.passwortForm.controls.wiederholung.setValue('neuesPasswort1');
        await c.passwortAendern();
        expect(auth.changePassword).toHaveBeenCalledWith('geheim123', 'neuesPasswort1');
        expect(c.passwortErgebnis()?.ok).toBe(true);
    });
});
