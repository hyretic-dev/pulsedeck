import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';

import { type Kennzahlen, type PlattformUebersicht, fehltZurAktivierung } from '../domain/admin.models';
import { ADMIN_REPOSITORY } from '../domain/admin.repository';
import { type Kachel, StatTilesComponent } from './stat-tiles.component';

const HERKUNFT: Record<string, string> = { workshop: 'Workshop', empfehlung: 'Empfehlung', suche: 'Suche', blog: 'Blog', event_gast: 'Termin/Gast', social: 'Social Media', sonstiges: 'Sonstiges' };

@Component({
    selector: 'app-admin-overview',
    imports: [RouterLink, TableModule, TagModule, StatTilesComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './admin-overview.component.html',
})
export class AdminOverviewComponent {
    private readonly repo = inject(ADMIN_REPOSITORY);

    readonly uebersicht = signal<PlattformUebersicht | null>(null);
    readonly kennzahlen = signal<Kennzahlen | null>(null);
    readonly fehler = signal<string | null>(null);
    readonly fehlt = fehltZurAktivierung;

    readonly kacheln = computed<Kachel[]>(() => {
        const u = this.uebersicht();
        if (!u) return [];
        const zahl = (n: number) => n.toLocaleString('de-DE');
        return [
            { name: 'Mandanten', wert: zahl(u.tenants), zusatz: `${u.new_tenants_30d} neu in 30 Tagen, ${u.archived_tenants} archiviert` },
            { name: 'Mitglieder', wert: zahl(u.members), zusatz: `${zahl(u.accounts)} bestätigte Konten` },
            { name: 'Gerade online', wert: zahl(u.online), zusatz: 'letzte 5 Minuten' },
            { name: 'Offenes Feedback', wert: zahl(u.open_feedback), zusatz: `${u.pilot_requests} Pilot-Anfragen` },
            { name: 'Termine', wert: zahl(u.events) },
            { name: 'Beiträge', wert: zahl(u.feed_items) },
            { name: 'Wiki-Artikel', wert: zahl(u.wiki_articles) },
            { name: 'Dateien', wert: zahl(u.files), zusatz: `${(u.storage_bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` },
        ];
    });

    constructor() {
        void this.laden();
    }

    herkunft(wert: string | null): string {
        return wert ? (HERKUNFT[wert] ?? wert) : 'keine Angabe';
    }

    private async laden(): Promise<void> {
        try {
            const [uebersicht, kennzahlen] = await Promise.all([this.repo.uebersicht(), this.repo.kennzahlen()]);
            this.uebersicht.set(uebersicht);
            this.kennzahlen.set(kennzahlen);
        } catch (e) {
            this.fehler.set(e instanceof Error ? e.message : 'Laden fehlgeschlagen');
        }
    }
}
