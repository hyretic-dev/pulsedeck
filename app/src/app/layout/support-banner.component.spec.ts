import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { OrganizationService } from '../shared/services/organization.service';
import { SupportAccessService } from '../shared/services/support-access.service';
import { SupportBannerComponent } from './support-banner.component';

function aufbau(aktuelleOrg: string) {
    const laufende = signal([{ organization_id: 'o1', organization_name: 'Verein', expires_at: '2026-12-30T12:00:00Z' }]);
    const support = { laufende, laden: vi.fn().mockResolvedValue(undefined), beenden: vi.fn().mockResolvedValue(undefined) };
    const router = { navigate: vi.fn().mockResolvedValue(true) };
    TestBed.configureTestingModule({
        imports: [SupportBannerComponent],
        providers: [{ provide: SupportAccessService, useValue: support }, { provide: OrganizationService, useValue: { currentOrgId: signal(aktuelleOrg) } }, { provide: Router, useValue: router }],
    });
    const fixture = TestBed.createComponent(SupportBannerComponent);
    fixture.detectChanges();
    return { fixture, support, router, text: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
}

describe('SupportBannerComponent', () => {
    it('erscheint nur im Mandanten mit laufendem Zugriff', () => {
        expect(aufbau('o1').text()).toContain('Support-Zugriff');
        TestBed.resetTestingModule();
        expect(aufbau('o2').text().trim()).toBe('');
    });

    it('führt nach dem Beenden zurück zum Mandanten im Admin-Bereich', async () => {
        const { fixture, support, router } = aufbau('o1');
        await fixture.componentInstance.beenden('o1');
        expect(support.beenden).toHaveBeenCalledWith('o1');
        expect(router.navigate).toHaveBeenCalledWith(['/admin/mandanten', 'o1']);
    });

    it('bleibt bei einem Fehler im Mandanten und meldet ihn', async () => {
        const { fixture, support, router, text } = aufbau('o1');
        support.beenden.mockRejectedValue(new Error('Server nicht erreichbar'));
        await fixture.componentInstance.beenden('o1');
        fixture.detectChanges();
        expect(router.navigate).not.toHaveBeenCalled();
        expect(text()).toContain('Server nicht erreichbar');
    });
});
