import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/api.service';
import { ApiAdminRepository } from './api-admin.repository';

function aufbau() {
    const api = { get: vi.fn().mockResolvedValue([]), post: vi.fn().mockResolvedValue({}), patch: vi.fn().mockResolvedValue({}), delete: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [ApiAdminRepository, { provide: ApiService, useValue: api }] });
    return { api, repo: TestBed.inject(ApiAdminRepository) };
}

describe('ApiAdminRepository', () => {
    it('liest Mandant, Mitglieder, Statistik und Ereignisse', async () => {
        const { api, repo } = aufbau();
        await Promise.all([repo.mandant('o1'), repo.mitglieder('o1'), repo.statistik('o1'), repo.ereignisse('o1'), repo.supportVerlauf('o1')]);
        expect(api.get.mock.calls).toEqual([
            ['/platform/tenants/o1'], ['/platform/tenants/o1/members'], ['/platform/tenants/o1/statistics'], ['/platform/analytics/stats', { org_id: 'o1' }], ['/platform/tenants/o1/support'],
        ]);
    });
    it('schickt beim Anonymisieren das Kürzel als Bestätigung mit', async () => {
        const { api, repo } = aufbau();
        await repo.anonymisieren('o1', 'verein');
        expect(api.post).toHaveBeenCalledWith('/platform/tenants/o1/anonymize', { confirm: 'verein' });
    });
    it('ändert die Anmeldeadresse nur mit aktuellem Passwort', async () => {
        const { api, repo } = aufbau();
        await repo.emailAendern('neu@example.org', 'geheim');
        expect(api.post).toHaveBeenCalledWith('/platform/account/email', { email: 'neu@example.org', currentPassword: 'geheim' });
    });
});
