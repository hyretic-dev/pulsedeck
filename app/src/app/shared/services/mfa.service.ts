import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { SessionService, type StoredSession } from '../../core/session.service';

export interface MfaStatus {
    enabled: boolean;
    /** Diese Sitzung hat den zweiten Faktor bestanden. */
    verified: boolean;
    recoveryCodesLeft: number;
}

/** Zweiter Faktor des Admin-Kontos. Durchgesetzt wird er im Backend; hier nur Ablauf und Anzeige. */
@Injectable({ providedIn: 'root' })
export class MfaService {
    private readonly api = inject(ApiService);
    private readonly session = inject(SessionService);

    readonly status = signal<MfaStatus | null>(null);

    async laden(): Promise<MfaStatus> {
        const status = await this.api.get<MfaStatus>('/auth/mfa');
        this.status.set(status);
        return status;
    }

    einrichten(passwort: string): Promise<{ secret: string; uri: string }> {
        return this.api.post('/auth/mfa/setup', { currentPassword: passwort });
    }

    /** Schließt die Einrichtung ab; liefert die Wiederherstellungscodes, die es nur dieses eine Mal zu sehen gibt. */
    async aktivieren(code: string): Promise<string[]> {
        const antwort = await this.api.post<StoredSession & { recoveryCodes: string[] }>('/auth/mfa/activate', { code });
        this.uebernehme(antwort);
        await this.laden();
        return antwort.recoveryCodes;
    }

    async bestaetigen(code: string): Promise<void> {
        this.uebernehme(await this.api.post<StoredSession>('/auth/mfa/verify', { code }));
        await this.laden();
    }

    async neueCodes(code: string): Promise<string[]> {
        const { recoveryCodes } = await this.api.post<{ recoveryCodes: string[] }>('/auth/mfa/recovery-codes', { code });
        await this.laden();
        return recoveryCodes;
    }

    private uebernehme(s: StoredSession): void {
        this.session.setze({ userId: s.userId, accessToken: s.accessToken, refreshToken: s.refreshToken });
    }
}
