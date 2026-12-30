import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TabsModule } from 'primeng/tabs';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';

import { TenantDetailStore } from '../application/tenant-detail.store';
import { TARIF_NAMEN, type Tarif, geaenderteFelder } from '../domain/admin.models';
import { type Kachel, StatTilesComponent } from './stat-tiles.component';

const STATUS: Record<string, string> = { Active: 'Aktiv', Inactive: 'Inaktiv', Pending: 'Ausstehend' };

@Component({
    selector: 'app-tenant-detail',
    imports: [
        DatePipe, FormsModule, ReactiveFormsModule, RouterLink, ButtonModule, CheckboxModule, DialogModule, InputTextModule, SelectModule, TableModule, TabsModule, TagModule,
        TextareaModule, StatTilesComponent,
    ],
    providers: [TenantDetailStore],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './tenant-detail.component.html',
})
export class TenantDetailComponent {
    readonly store = inject(TenantDetailStore);
    private readonly router = inject(Router);
    private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';

    readonly fehler = signal<string | null>(null);
    readonly meldung = signal<string | null>(null);
    readonly laeuft = signal(false);
    readonly reiter = signal('statistik');

    readonly tarifOptionen = (Object.keys(TARIF_NAMEN) as Tarif[]).map((value) => ({ value, label: TARIF_NAMEN[value] }));
    readonly dauerOptionen = [30, 60, 120, 240].map((value) => ({ value, label: value < 60 ? `${value} Minuten` : value === 60 ? '1 Stunde' : `${value / 60} Stunden` }));

    readonly laufend = computed(() => this.store.verlauf().find((z) => z.active));
    readonly besitzer = computed(() => this.store.mitglieder().find((m) => m.is_owner));
    readonly besitzerOptionen = computed(() => this.store.mitglieder().filter((m) => m.has_account && !m.is_owner && !m.is_support));
    readonly kacheln = computed<Kachel[]>(() => {
        const s = this.store.statistik();
        if (!s) return [];
        return [
            { name: 'Mitglieder', wert: s.totalMembers, zusatz: `${s.newMembersThisMonth} neu in diesem Monat` },
            { name: 'Verknüpfte Konten', wert: s.activeMembers, zusatz: 'auch noch nicht bestätigte' },
            { name: 'Termine', wert: s.totalEvents, zusatz: `${s.upcomingEvents} kommend, ${s.eventsThisMonth} in diesem Monat` },
            { name: 'Arbeitsgruppen', wert: s.totalWorkingGroups },
            { name: 'Beiträge', wert: s.totalFeedItems },
            { name: 'Wiki-Artikel', wert: s.totalWikiArticles },
            { name: 'Dateien', wert: s.totalFiles },
        ];
    });

    readonly form = new FormGroup({
        name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
        slug: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(50)] }),
        description: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
        primary_color: new FormControl('#e3000f', { nonNullable: true }),
        logo_url: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
        subscription_tier: new FormControl<Tarif>('free', { nonNullable: true }),
        max_members: new FormControl(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
        branding_enabled: new FormControl(true, { nonNullable: true }),
    });
    neuerBesitzer: string | null = null;

    readonly supportDialog = signal(false);
    grund = '';
    dauer = 60;

    readonly archivDialog = signal(false);
    readonly anonymDialog = signal(false);
    readonly bestaetigung = signal('');

    constructor() {
        void this.ausfuehren(async () => {
            await this.store.laden(this.id);
            this.formFuellen();
        });
    }

    status(wert: string): string {
        return STATUS[wert] ?? wert;
    }

    speichern(): void {
        const mandant = this.store.mandant();
        if (!mandant) return;
        if (this.form.invalid) {
            this.fehler.set('Bitte Name, Kürzel und ein Mitgliederlimit ab 1 angeben.');
            return;
        }
        const aenderung = { ...geaenderteFelder(mandant, this.form.getRawValue()), ...(this.neuerBesitzer ? { owner_member_id: this.neuerBesitzer } : {}) };
        if (Object.keys(aenderung).length === 0) {
            this.meldung.set('Keine Änderungen.');
            return;
        }
        void this.ausfuehren(async () => {
            await this.store.aendern(aenderung);
            this.formFuellen();
            this.meldung.set('Gespeichert.');
        });
    }

    supportStarten(): void {
        void this.ausfuehren(async () => {
            const slug = await this.store.supportStarten(this.grund.trim(), this.dauer);
            await this.router.navigate(['/', slug, 'dashboard']);
        });
    }

    supportBeenden(): void {
        void this.ausfuehren(() => this.store.supportBeenden());
    }

    archivieren(): void {
        void this.ausfuehren(async () => {
            await this.store.archivieren();
            this.archivDialog.set(false);
            this.reiter.set('statistik'); // „Bearbeiten“ gibt es im Archiv nicht
        });
    }

    wiederherstellen(): void {
        void this.ausfuehren(async () => {
            await this.store.wiederherstellen();
            this.formFuellen();
        });
    }

    anonymisieren(): void {
        void this.ausfuehren(async () => {
            await this.store.anonymisieren(this.bestaetigung().trim());
            this.anonymDialog.set(false);
            this.reiter.set('statistik');
        });
    }

    private formFuellen(): void {
        const m = this.store.mandant();
        if (!m) return;
        this.neuerBesitzer = null;
        this.form.reset({
            name: m.name, slug: m.slug, description: m.description ?? '', primary_color: m.primary_color ?? '#e3000f', logo_url: m.logo_url ?? '',
            subscription_tier: m.subscription_tier, max_members: m.max_members, branding_enabled: m.branding_enabled,
        });
    }

    private async ausfuehren(arbeit: () => Promise<void>): Promise<void> {
        this.laeuft.set(true);
        this.fehler.set(null);
        this.meldung.set(null);
        try {
            await arbeit();
        } catch (e) {
            this.fehler.set(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
        }
        this.laeuft.set(false);
    }
}
