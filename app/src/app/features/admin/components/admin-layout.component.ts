import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ButtonModule } from 'primeng/button';

import { PulseLogoComponent } from '../../../shared/components/pulse-logo.component';
import { AuthService } from '../../../shared/services/auth.service';
import { SupportAccessService } from '../../../shared/services/support-access.service';
import { ThemeService } from '../../../shared/services/theme.service';

@Component({
    selector: 'app-admin-layout',
    imports: [RouterOutlet, RouterLink, RouterLinkActive, ButtonModule, PulseLogoComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="min-h-screen lg:flex bg-[var(--color-bg)] text-[var(--color-text)]">
            <aside class="lg:w-64 lg:h-screen lg:sticky lg:top-0 flex flex-col gap-4 p-4 bg-[var(--color-surface)] border-b lg:border-b-0 lg:border-r border-[var(--color-border)]">
                <div class="flex items-center justify-between gap-3 px-2">
                    <app-pulse-logo [groesse]="28" />
                    <span class="text-xs font-bold px-2 py-0.5 rounded border border-[var(--color-border)] text-[var(--color-text-muted)]">Admin</span>
                </div>
                <nav aria-label="Admin-Bereich" class="flex lg:flex-col gap-1 overflow-x-auto lg:flex-1">
                    @for (p of punkte; track p.ziel) {
                    <a [routerLink]="p.ziel" routerLinkActive="bg-linke/10 !text-linke" [routerLinkActiveOptions]="{ exact: p.ziel === '/admin' }" ariaCurrentWhenActive="page"
                        class="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-overlay)] transition-colors">
                        <i class="pi {{ p.icon }} text-sm"></i>{{ p.name }}
                    </a>
                    }
                </nav>
                @for (z of support.laufende(); track z.id) {
                <a [routerLink]="['/', z.organization_slug, 'dashboard']" class="block rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
                    <i class="pi pi-headphones text-amber-500 mr-1"></i> Support läuft: {{ z.organization_name }}
                </a>
                }
                <div class="flex items-center gap-1 lg:border-t border-[var(--color-border)] lg:pt-3">
                    <span class="flex-1 min-w-0 truncate text-xs text-[var(--color-text-muted)]">{{ auth.account()?.email }}</span>
                    <p-button [icon]="theme.isDark() ? 'pi pi-moon' : 'pi pi-sun'" [text]="true" size="small" severity="secondary" ariaLabel="Helles oder dunkles Design" (onClick)="theme.toggle()" />
                    <p-button icon="pi pi-sign-out" [text]="true" size="small" severity="secondary" ariaLabel="Abmelden" (onClick)="abmelden()" />
                </div>
            </aside>
            <main class="flex-1 min-w-0 p-4 lg:p-8"><router-outlet /></main>
        </div>
    `,
})
export class AdminLayoutComponent {
    readonly auth = inject(AuthService);
    readonly theme = inject(ThemeService);
    readonly support = inject(SupportAccessService);
    private readonly router = inject(Router);

    readonly punkte = [
        { ziel: '/admin', name: 'Übersicht', icon: 'pi-chart-bar' },
        { ziel: '/admin/mandanten', name: 'Mandanten', icon: 'pi-building' },
        { ziel: '/admin/feedback', name: 'Feedback-Board', icon: 'pi-inbox' },
        { ziel: '/admin/protokoll', name: 'Protokoll', icon: 'pi-list' },
        { ziel: '/admin/konto', name: 'Mein Konto', icon: 'pi-user' },
    ];

    constructor() {
        this.support.laden().catch(() => undefined);
    }

    async abmelden(): Promise<void> {
        await this.auth.signOut();
        await this.router.navigate(['/admin/login']);
    }
}
