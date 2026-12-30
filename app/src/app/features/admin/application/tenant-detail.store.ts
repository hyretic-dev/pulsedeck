import { Injectable, inject, signal } from '@angular/core';

import { SupportAccessService, type SupportZugriff } from '../../../shared/services/support-access.service';
import type { EreignisZahl, Mandant, MandantAenderung, MandantMitglied, MandantStatistik } from '../domain/admin.models';
import { ADMIN_REPOSITORY } from '../domain/admin.repository';

/** Zustand der Detailseite eines Mandanten: Stammdaten, Mitglieder, Zahlen und Support-Verlauf. */
@Injectable()
export class TenantDetailStore {
    private readonly repo = inject(ADMIN_REPOSITORY);
    private readonly support = inject(SupportAccessService);

    readonly mandant = signal<Mandant | null>(null);
    readonly mitglieder = signal<MandantMitglied[]>([]);
    readonly statistik = signal<MandantStatistik | null>(null);
    readonly ereignisse = signal<EreignisZahl[]>([]);
    readonly verlauf = signal<SupportZugriff[]>([]);

    async laden(id: string): Promise<void> {
        const [mandant, mitglieder, statistik, ereignisse, verlauf] = await Promise.all([
            this.repo.mandant(id), this.repo.mitglieder(id), this.repo.statistik(id), this.repo.ereignisse(id), this.repo.supportVerlauf(id),
        ]);
        this.mandant.set(mandant);
        this.mitglieder.set(mitglieder);
        this.statistik.set(statistik);
        this.ereignisse.set(ereignisse);
        this.verlauf.set(verlauf);
    }

    async aendern(aenderung: MandantAenderung): Promise<void> {
        const id = this.id();
        this.mandant.set(await this.repo.aendern(id, aenderung));
        if (aenderung.owner_member_id) this.mitglieder.set(await this.repo.mitglieder(id));
    }

    /** Sperrt den Mandanten und beendet einen laufenden Support-Zugriff; danach neu laden, weil sich der Verlauf ändert. */
    async archivieren(): Promise<void> {
        await this.repo.archivieren(this.id());
        await this.support.aktualisieren();
        await this.laden(this.id());
    }

    async wiederherstellen(): Promise<void> {
        this.mandant.set(await this.repo.wiederherstellen(this.id()));
    }

    async anonymisieren(bestaetigung: string): Promise<void> {
        await this.repo.anonymisieren(this.id(), bestaetigung);
        await this.laden(this.id());
    }

    /** Startet den Zugriff und liefert das Kürzel, unter dem das Dashboard erreichbar ist. */
    async supportStarten(reason: string, minutes: number): Promise<string> {
        return (await this.support.starten(this.id(), { reason, minutes })).organization_slug;
    }

    async supportBeenden(): Promise<void> {
        const id = this.id();
        await this.support.beenden(id);
        await this.laden(id);
    }

    private id(): string {
        const mandant = this.mandant();
        if (!mandant) throw new Error('Mandant ist nicht geladen');
        return mandant.id;
    }
}
