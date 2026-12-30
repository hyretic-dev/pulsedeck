import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';

import { OrganizationService } from '../shared/services/organization.service';
import { SupportAccessService } from '../shared/services/support-access.service';

/** Hinweisleiste im Dashboard, solange die Plattformadministration per Support-Zugriff in diesem Mandanten arbeitet. */
@Component({
    selector: 'app-support-banner',
    imports: [ButtonModule, DatePipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (zugriff(); as z) {
        <div role="status" class="flex flex-wrap items-center gap-3 px-4 py-2 text-sm border-b border-amber-500/40 bg-amber-500/10 text-[var(--color-text)]">
            <i class="pi pi-headphones text-amber-500"></i>
            <span class="flex-1 min-w-[12rem]"><strong>Support-Zugriff</strong> auf {{ z.organization_name }} bis {{ z.expires_at | date: 'HH:mm' }} Uhr. Änderungen werden protokolliert.
                @if (fehler()) { <span class="text-red-500">{{ fehler() }}</span> }
            </span>
            <p-button label="Support beenden" icon="pi pi-times" size="small" severity="secondary" [outlined]="true" [loading]="laeuft()" (onClick)="beenden(z.organization_id)" />
        </div>
        }
    `,
})
export class SupportBannerComponent {
    private readonly support = inject(SupportAccessService);
    private readonly org = inject(OrganizationService);
    private readonly router = inject(Router);

    readonly laeuft = signal(false);
    readonly fehler = signal<string | null>(null);
    readonly zugriff = computed(() => this.support.laufende().find((z) => z.organization_id === this.org.currentOrgId()));

    constructor() {
        // Ohne Hinweis bleibt der Zugriff trotzdem befristet; ein Ladefehler darf das Dashboard nicht stören.
        this.support.laden().catch(() => undefined);
    }

    async beenden(orgId: string): Promise<void> {
        this.laeuft.set(true);
        this.fehler.set(null);
        try {
            await this.support.beenden(orgId);
            await this.router.navigate(['/admin/mandanten', orgId]);
        } catch (e) {
            this.fehler.set(e instanceof Error ? e.message : 'Beenden fehlgeschlagen');
        }
        this.laeuft.set(false);
    }
}
