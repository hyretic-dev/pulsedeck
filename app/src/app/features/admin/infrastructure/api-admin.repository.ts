import { Injectable, inject } from '@angular/core';

import { ApiService } from '../../../core/api.service';
import type { SupportZugriff } from '../../../shared/services/support-access.service';
import type { EreignisZahl, Kennzahlen, Mandant, MandantAenderung, MandantMitglied, MandantNeu, MandantStatistik, PlattformUebersicht } from '../domain/admin.models';
import type { AdminRepository } from '../domain/admin.repository';

@Injectable()
export class ApiAdminRepository implements AdminRepository {
    private readonly api = inject(ApiService);

    uebersicht(): Promise<PlattformUebersicht> {
        return this.api.get('/platform/overview');
    }
    kennzahlen(): Promise<Kennzahlen> {
        return this.api.get('/platform/kpis');
    }
    mandanten(): Promise<Mandant[]> {
        return this.api.get('/platform/tenants');
    }
    mandant(id: string): Promise<Mandant> {
        return this.api.get(`/platform/tenants/${id}`);
    }
    anlegen(eingabe: MandantNeu): Promise<Mandant> {
        return this.api.post('/platform/tenants', eingabe);
    }
    aendern(id: string, aenderung: MandantAenderung): Promise<Mandant> {
        return this.api.patch(`/platform/tenants/${id}`, aenderung);
    }
    archivieren(id: string): Promise<Mandant> {
        return this.api.post(`/platform/tenants/${id}/archive`);
    }
    wiederherstellen(id: string): Promise<Mandant> {
        return this.api.post(`/platform/tenants/${id}/restore`);
    }
    anonymisieren(id: string, slug: string): Promise<Mandant> {
        return this.api.post(`/platform/tenants/${id}/anonymize`, { confirm: slug });
    }
    mitglieder(id: string): Promise<MandantMitglied[]> {
        return this.api.get(`/platform/tenants/${id}/members`);
    }
    statistik(id: string): Promise<MandantStatistik> {
        return this.api.get(`/platform/tenants/${id}/statistics`);
    }
    ereignisse(id: string): Promise<EreignisZahl[]> {
        return this.api.get('/platform/analytics/stats', { org_id: id });
    }
    supportVerlauf(id: string): Promise<SupportZugriff[]> {
        return this.api.get(`/platform/tenants/${id}/support`);
    }
    emailAendern(email: string, passwort: string): Promise<void> {
        return this.api.post('/platform/account/email', { email, currentPassword: passwort });
    }
}
