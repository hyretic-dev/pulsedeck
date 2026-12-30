import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';

import { OrganizationService } from '../../../shared/services/organization.service';
import { type Mandant, TARIF_NAMEN } from '../domain/admin.models';
import { ADMIN_REPOSITORY } from '../domain/admin.repository';

@Component({
    selector: 'app-tenant-list',
    imports: [DatePipe, FormsModule, ReactiveFormsModule, RouterLink, ButtonModule, DialogModule, InputTextModule, SelectButtonModule, TableModule, TagModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './tenant-list.component.html',
})
export class TenantListComponent {
    private readonly repo = inject(ADMIN_REPOSITORY);
    private readonly orgs = inject(OrganizationService);
    private readonly router = inject(Router);

    readonly mandanten = signal<Mandant[]>([]);
    readonly laedt = signal(true);
    readonly fehler = signal<string | null>(null);
    readonly suche = signal('');
    readonly ansicht = signal<'aktiv' | 'archiv'>('aktiv');
    readonly archivierte = computed(() => this.mandanten().filter((m) => m.archived_at).length);
    readonly ansichten = computed(() => [
        { value: 'aktiv' as const, label: `Aktiv (${this.mandanten().length - this.archivierte()})` },
        { value: 'archiv' as const, label: `Archiv (${this.archivierte()})` },
    ]);
    readonly treffer = computed(() => {
        const text = this.suche().trim().toLowerCase();
        return this.mandanten().filter((m) => !!m.archived_at === (this.ansicht() === 'archiv') && [m.name, m.slug, m.owner_email ?? ''].some((w) => w.toLowerCase().includes(text)));
    });

    readonly dialog = signal(false);
    readonly speichert = signal(false);
    readonly formFehler = signal<string | null>(null);
    readonly form = new FormGroup({
        name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
        slug: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(50)] }),
        owner_email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
        owner_name: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(120)] }),
    });

    constructor() {
        void this.laden();
    }

    private async laden(): Promise<void> {
        try {
            this.mandanten.set(await this.repo.mandanten());
        } catch (e) {
            this.fehler.set(e instanceof Error ? e.message : 'Laden fehlgeschlagen');
        }
        this.laedt.set(false);
    }

    tarifName(m: Mandant): string {
        return TARIF_NAMEN[m.subscription_tier];
    }

    oeffnen(): void {
        this.form.reset();
        this.formFehler.set(null);
        this.dialog.set(true);
    }

    /** Schlägt das Kürzel aus dem Namen vor, solange es nicht selbst eingegeben wurde. */
    nameGeaendert(): void {
        const { slug, name } = this.form.controls;
        if (!slug.dirty) slug.setValue(this.orgs.slugify(name.value).slice(0, 50));
    }

    async anlegen(): Promise<void> {
        if (this.form.invalid) {
            this.formFehler.set('Bitte Name, Kürzel und eine gültige E-Mail-Adresse angeben.');
            return;
        }
        this.speichert.set(true);
        this.formFehler.set(null);
        const { owner_name, ...pflicht } = this.form.getRawValue();
        try {
            const neu = await this.repo.anlegen({ ...pflicht, owner_email: pflicht.owner_email.trim(), ...(owner_name.trim() ? { owner_name: owner_name.trim() } : {}) });
            await this.router.navigate(['/admin/mandanten', neu.id]);
        } catch (e) {
            this.formFehler.set(e instanceof Error ? e.message : 'Anlegen fehlgeschlagen');
        }
        this.speichert.set(false);
    }
}
