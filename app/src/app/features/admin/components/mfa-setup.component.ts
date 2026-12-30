import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import qrcode from 'qrcode-generator';

import { MfaService } from '../../../shared/services/mfa.service';
import { RecoveryCodesComponent } from './recovery-codes.component';

/** Der QR-Code entsteht im Browser: Das Geheimnis geht an keinen fremden Dienst. */
export function qrBild(uri: string): string {
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    return qr.createDataURL(5, 20);
}

/** Authenticator-App einrichten oder wechseln: Passwort, QR-Code samt Bestätigung, Wiederherstellungscodes. */
@Component({
    selector: 'app-mfa-setup',
    imports: [FormsModule, ButtonModule, InputTextModule, PasswordModule, RecoveryCodesComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (codes(); as c) {
        <app-recovery-codes [codes]="c" (gesichert)="fertig.emit()" />
        } @else if (einrichtung(); as e) {
        <form (ngSubmit)="aktivieren()" class="space-y-4">
            <h2 class="font-bold">Authenticator-App verbinden</h2>
            <p class="text-sm text-[var(--color-text-muted)]">Scanne den Code mit einer Authenticator-App oder deinem Passwort-Manager und gib danach die sechs Ziffern ein.</p>
            <img [src]="e.bild" alt="QR-Code für die Authenticator-App" class="mx-auto w-52 h-52 rounded-lg" />
            <p class="text-xs text-[var(--color-text-muted)]">Ohne Kamera: diesen Schlüssel von Hand eintragen<br /><code class="break-all select-all text-[var(--color-text)]">{{ e.secret }}</code></p>
            <div>
                <label for="mfa-neu" class="block text-sm font-medium mb-1">Code aus der App</label>
                <input pInputText id="mfa-neu" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" class="w-full" [ngModel]="code()" (ngModelChange)="code.set($event)" />
            </div>
            @if (fehler()) { <p role="alert" class="text-sm text-red-500">{{ fehler() }}</p> }
            <p-button class="block" type="submit" label="Bestätigen" severity="danger" styleClass="w-full" [disabled]="!code().trim()" [loading]="laeuft()" />
        </form>
        } @else {
        <form (ngSubmit)="starten()" class="space-y-4">
            <div>
                <label for="mfa-passwort" class="block text-sm font-medium mb-1">Aktuelles Passwort</label>
                <p-password class="block" inputId="mfa-passwort" name="passwort" [ngModel]="eingabe()" (ngModelChange)="eingabe.set($event)" [feedback]="false" [toggleMask]="true" autocomplete="current-password" styleClass="w-full" inputStyleClass="w-full" />
            </div>
            @if (fehler()) { <p role="alert" class="text-sm text-red-500">{{ fehler() }}</p> }
            <p-button class="block" type="submit" label="Weiter" severity="danger" [disabled]="!eingabe()" [loading]="laeuft()" />
        </form>
        }
    `,
})
export class MfaSetupComponent implements OnInit {
    private readonly mfa = inject(MfaService);

    /** Gerade eingegebenes Passwort der Anmeldung; ohne wird es hier abgefragt. */
    readonly passwort = input('');
    readonly fertig = output<void>();

    readonly eingabe = signal('');
    readonly code = signal('');
    readonly einrichtung = signal<{ secret: string; bild: string } | null>(null);
    readonly codes = signal<string[] | null>(null);
    readonly fehler = signal<string | null>(null);
    readonly laeuft = signal(false);

    ngOnInit(): void {
        if (!this.passwort()) return;
        this.eingabe.set(this.passwort());
        void this.starten();
    }

    starten(): Promise<void> {
        return this.versuche(async () => {
            const { secret, uri } = await this.mfa.einrichten(this.eingabe());
            this.eingabe.set('');
            this.einrichtung.set({ secret, bild: qrBild(uri) });
        });
    }

    aktivieren(): Promise<void> {
        return this.versuche(async () => this.codes.set(await this.mfa.aktivieren(this.code().trim())));
    }

    private async versuche(arbeit: () => Promise<unknown>): Promise<void> {
        this.laeuft.set(true);
        this.fehler.set(null);
        try {
            await arbeit();
        } catch (e) {
            this.fehler.set(e instanceof Error ? e.message : 'Einrichtung fehlgeschlagen');
        } finally {
            this.laeuft.set(false);
        }
    }
}
