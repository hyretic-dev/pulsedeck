import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { SupportAccessService } from '../../../shared/services/support-access.service';
import { MANDANT, MITGLIED, repoAttrappe } from '../admin.testdaten';
import { ADMIN_REPOSITORY } from '../domain/admin.repository';
import { TenantDetailStore } from './tenant-detail.store';

function aufbau() {
    const repo = repoAttrappe();
    const support = { starten: vi.fn().mockResolvedValue({ organization_slug: 'verein' }), beenden: vi.fn().mockResolvedValue(undefined), aktualisieren: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [TenantDetailStore, { provide: ADMIN_REPOSITORY, useValue: repo }, { provide: SupportAccessService, useValue: support }] });
    return { repo, support, store: TestBed.inject(TenantDetailStore) };
}

describe('TenantDetailStore', () => {
    it('lädt Stammdaten, Mitglieder und Zahlen', async () => {
        const { store } = aufbau();
        await store.laden('o1');
        expect(store.mandant()).toEqual(MANDANT);
        expect(store.mitglieder()).toEqual([MITGLIED]);
        expect(store.ereignisse()).toEqual([{ name: 'page_view', count: 12 }]);
    });
    it('lädt die Mitglieder nur bei einem Besitzerwechsel neu', async () => {
        const { store, repo } = aufbau();
        await store.laden('o1');
        await store.aendern({ name: 'Neu' });
        expect(store.mandant()?.name).toBe('Neu');
        expect(repo.mitglieder).toHaveBeenCalledTimes(1);
        await store.aendern({ owner_member_id: 'm2' });
        expect(repo.mitglieder).toHaveBeenCalledTimes(2);
    });
    it('lädt nach dem Archivieren neu, weil ein laufender Support dabei endet', async () => {
        const { store, repo, support } = aufbau();
        await store.laden('o1');
        await store.archivieren();
        expect(repo.archivieren).toHaveBeenCalledWith('o1');
        expect(support.aktualisieren).toHaveBeenCalledOnce();
        expect(repo.supportVerlauf).toHaveBeenCalledTimes(2);
    });
    it('startet Support für den geladenen Mandanten und liefert sein Kürzel', async () => {
        const { store, support } = aufbau();
        await store.laden('o1');
        expect(await store.supportStarten('Fehler prüfen', 30)).toBe('verein');
        expect(support.starten).toHaveBeenCalledWith('o1', { reason: 'Fehler prüfen', minutes: 30 });
    });
});
