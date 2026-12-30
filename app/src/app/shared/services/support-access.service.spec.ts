import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/api.service';
import { AuthService } from './auth.service';
import { SupportAccessService } from './support-access.service';

const ZUGRIFF = { id: 'z1', organization_id: 'o1', organization_slug: 'verein', active: true };

function aufbau(isPlatformAdmin: boolean) {
    const api = { get: vi.fn().mockResolvedValue([ZUGRIFF]), post: vi.fn().mockResolvedValue(ZUGRIFF), delete: vi.fn().mockResolvedValue(undefined) };
    const auth = { whenReady: vi.fn().mockResolvedValue(undefined), refreshMember: vi.fn().mockResolvedValue(undefined), account: signal({ isPlatformAdmin }) };
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }, { provide: AuthService, useValue: auth }] });
    return { api, auth, service: TestBed.inject(SupportAccessService) };
}

describe('SupportAccessService', () => {
    it('fragt ohne Adminrechte nicht beim Server nach', async () => {
        const { api, service } = aufbau(false);
        await service.laden();
        expect(api.get).not.toHaveBeenCalled();
        expect(service.laufende()).toEqual([]);
    });

    it('lädt nach dem Start die Mitgliedschaften neu, bevor das Dashboard geöffnet wird', async () => {
        const { api, auth, service } = aufbau(true);
        await service.starten('o1', { reason: 'Fehler prüfen', minutes: 60 });
        expect(api.post).toHaveBeenCalledWith('/platform/tenants/o1/support', { reason: 'Fehler prüfen', minutes: 60 });
        expect(auth.refreshMember).toHaveBeenCalledOnce();
        expect(service.laufende()).toEqual([ZUGRIFF]);
    });

    it('entfernt den Zugriff nach dem Beenden', async () => {
        const { api, auth, service } = aufbau(true);
        await service.laden();
        api.get.mockResolvedValue([]);
        await service.beenden('o1');
        expect(api.delete).toHaveBeenCalledWith('/platform/tenants/o1/support');
        expect(auth.refreshMember).toHaveBeenCalledOnce();
        expect(service.laufende()).toEqual([]);
    });
});
