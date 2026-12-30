import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export interface Kachel {
    name: string;
    wert: string | number;
    zusatz?: string;
}

/** Reihe von Kennzahlen ohne Diagramm. */
@Component({
    selector: 'app-stat-tiles',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <dl class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
            @for (k of kacheln(); track k.name) {
            <div class="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-4">
                <dt class="text-sm text-[var(--color-text-muted)]">{{ k.name }}</dt>
                <dd class="text-2xl font-bold text-[var(--color-text)] mt-1">{{ k.wert }}</dd>
                @if (k.zusatz) { <dd class="text-xs text-[var(--color-text-muted)] mt-1">{{ k.zusatz }}</dd> }
            </div>
            }
        </dl>
    `,
})
export class StatTilesComponent {
    readonly kacheln = input.required<Kachel[]>();
}
