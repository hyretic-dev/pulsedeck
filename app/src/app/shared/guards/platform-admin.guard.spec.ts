import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../services/auth.service';
import { MfaService } from '../services/mfa.service';
import { adminAreaGuard } from './platform-admin.guard';

function pruefe(account: { isPlatformAdmin: boolean } | null, laden = vi.fn().mockResolvedValue({ verified: true })) {
    TestBed.configureTestingModule({
        providers: [
            { provide: AuthService, useValue: { whenReady: () => Promise.resolve(), account: signal(account) } },
            { provide: MfaService, useValue: { laden } },
        ],
    });
    return TestBed.runInInjectionContext(() => adminAreaGuard({} as ActivatedRouteSnapshot, { url: '/admin/mandanten' } as RouterStateSnapshot));
}
const alsUrl = (ziel: unknown) => TestBed.inject(Router).serializeUrl(ziel as UrlTree);
const ANMELDUNG = '/admin/login?returnUrl=%2Fadmin%2Fmandanten';

describe('adminAreaGuard', () => {
    it('lässt Plattformadministratoren mit zweitem Faktor durch', async () => {
        expect(await pruefe({ isPlatformAdmin: true })).toBe(true);
    });

    it.each([null, { isPlatformAdmin: false }])('schickt alle anderen zur Admin-Anmeldung (%o)', async (account) => {
        expect(alsUrl(await pruefe(account))).toBe(ANMELDUNG);
    });

    it('schickt Sitzungen ohne zweiten Faktor zur Anmeldung, auch wenn der Stand nicht zu laden ist', async () => {
        expect(alsUrl(await pruefe({ isPlatformAdmin: true }, vi.fn().mockResolvedValue({ verified: false })))).toBe(ANMELDUNG);
        TestBed.resetTestingModule();
        expect(alsUrl(await pruefe({ isPlatformAdmin: true }, vi.fn().mockRejectedValue(new Error('offline'))))).toBe(ANMELDUNG);
    });
});
