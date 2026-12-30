import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';

/** Zeigt neue Wiederherstellungscodes; sie sind danach nicht mehr abrufbar. */
@Component({
    selector: 'app-recovery-codes',
    imports: [ButtonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="space-y-4">
            <h2 class="font-bold">Wiederherstellungscodes sichern</h2>
            <p class="text-sm text-[var(--color-text-muted)]">Damit meldest du dich an, wenn dein Handy fehlt. Jeder Code gilt einmal. Du siehst sie nur jetzt: Bewahre sie getrennt vom Passwort auf.</p>
            <ul class="grid gap-1 font-mono text-sm rounded-lg border border-[var(--color-border)] p-3" aria-label="Wiederherstellungscodes">
                @for (c of codes(); track c) { <li>{{ c }}</li> }
            </ul>
            <div class="flex flex-wrap gap-2">
                <p-button type="button" size="small" severity="secondary" icon="pi pi-copy" [label]="kopiert() ? 'Kopiert' : 'Kopieren'" (onClick)="kopieren()" />
                <p-button type="button" size="small" severity="secondary" icon="pi pi-download" label="Als Datei speichern" (onClick)="speichern()" />
            </div>
            <p-button class="block" type="button" label="Ich habe die Codes gesichert" severity="danger" styleClass="w-full" (onClick)="gesichert.emit()" />
        </div>
    `,
})
export class RecoveryCodesComponent {
    readonly codes = input.required<string[]>();
    readonly gesichert = output<void>();
    readonly kopiert = signal(false);

    async kopieren(): Promise<void> {
        await navigator.clipboard?.writeText(this.codes().join('\n')).then(() => this.kopiert.set(true), () => undefined);
    }

    speichern(): void {
        const adresse = URL.createObjectURL(new Blob([`PulseDeck Admin: Wiederherstellungscodes\n\n${this.codes().join('\n')}\n`], { type: 'text/plain' }));
        const link = document.createElement('a');
        link.href = adresse;
        link.download = 'pulsedeck-wiederherstellungscodes.txt';
        link.click();
        URL.revokeObjectURL(adresse);
    }
}
