import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { AuthService } from './auth.service';

/** Befristeter Zugriff der Plattformadministration auf einen Mandanten. */
export interface SupportZugriff {
    id: string;
    organization_id: string;
    organization_name: string;
    organization_slug: string;
    reason: string;
    started_at: string;
    expires_at: string;
    ended_at: string | null;
    active: boolean;
}

/** Laufende Support-Zugriffe des angemeldeten Admins: gestartet im Admin-Bereich, angezeigt und beendet auch im Dashboard des Mandanten. */
@Injectable({ providedIn: 'root' })
export class SupportAccessService {
    private readonly api = inject(ApiService);
    private readonly auth = inject(AuthService);

    readonly laufende = signal<SupportZugriff[]>([]);

    async laden(): Promise<void> {
        await this.auth.whenReady();
        this.laufende.set(this.auth.account()?.isPlatformAdmin ? await this.api.get<SupportZugriff[]>('/platform/support') : []);
    }

    async starten(orgId: string, eingabe: { reason: string; minutes: number }): Promise<SupportZugriff> {
        const zugriff = await this.api.post<SupportZugriff>(`/platform/tenants/${orgId}/support`, eingabe);
        await this.aktualisieren();
        return zugriff;
    }

    async beenden(orgId: string): Promise<void> {
        await this.api.delete(`/platform/tenants/${orgId}/support`);
        await this.aktualisieren();
    }

    /** Der Zugriff ist eine Mitgliedschaft: Das Dashboard öffnet sich erst, wenn sie neu geladen ist. */
    async aktualisieren(): Promise<void> {
        await this.auth.refreshMember();
        await this.laden();
    }
}
