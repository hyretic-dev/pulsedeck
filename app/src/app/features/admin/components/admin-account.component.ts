import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';

import { AuthService } from '../../../shared/services/auth.service';
import { MfaService } from '../../../shared/services/mfa.service';
import { ADMIN_REPOSITORY } from '../domain/admin.repository';
import { MfaSetupComponent } from './mfa-setup.component';
import { RecoveryCodesComponent } from './recovery-codes.component';

interface Ergebnis {
    ok: boolean;
    text: string;
}

const pflicht = () => new FormControl('', { nonNullable: true, validators: [Validators.required] });

/** Anmeldeadresse, Passwort und zweiter Faktor des Admin-Kontos ändern. */
@Component({
    selector: 'app-admin-account',
    imports: [FormsModule, ReactiveFormsModule, MfaSetupComponent, RecoveryCodesComponent, ButtonModule, InputTextModule, PasswordModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h1 class="text-2xl font-bold mb-6">Mein Konto</h1>
        <div class="grid gap-6 md:grid-cols-2 max-w-4xl">
            <form [formGroup]="emailForm" (ngSubmit)="emailAendern()" class="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-5">
                <h2 class="font-bold">Benutzername (E-Mail-Adresse)</h2>
                <p class="text-sm text-[var(--color-text-muted)]">Aktuell: {{ auth.account()?.email }}. An diese Adresse gehen auch Links zum Zurücksetzen des Passworts.</p>
                <div>
                    <label for="k-email" class="block text-sm font-medium mb-1">Neue E-Mail-Adresse</label>
                    <input pInputText id="k-email" type="email" formControlName="email" autocomplete="username" class="w-full" />
                </div>
                <div>
                    <label for="k-email-pw" class="block text-sm font-medium mb-1">Aktuelles Passwort</label>
                    <p-password class="block" inputId="k-email-pw" formControlName="passwort" [feedback]="false" [toggleMask]="true" autocomplete="current-password" styleClass="w-full" inputStyleClass="w-full" />
                </div>
                @if (emailErgebnis(); as e) { <p [attr.role]="e.ok ? 'status' : 'alert'" class="text-sm" [class.text-red-500]="!e.ok">{{ e.text }}</p> }
                <p-button class="block" type="submit" label="E-Mail-Adresse ändern" severity="danger" [loading]="laeuft()" />
            </form>

            <form [formGroup]="passwortForm" (ngSubmit)="passwortAendern()" class="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-5">
                <h2 class="font-bold">Passwort</h2>
                <p class="text-sm text-[var(--color-text-muted)]">Andere Geräte werden dabei abgemeldet.</p>
                <div>
                    <label for="k-alt" class="block text-sm font-medium mb-1">Aktuelles Passwort</label>
                    <p-password class="block" inputId="k-alt" formControlName="alt" [feedback]="false" [toggleMask]="true" autocomplete="current-password" styleClass="w-full" inputStyleClass="w-full" />
                </div>
                <div>
                    <label for="k-neu" class="block text-sm font-medium mb-1">Neues Passwort (mindestens 12 Zeichen)</label>
                    <p-password class="block" inputId="k-neu" formControlName="neu" [feedback]="false" [toggleMask]="true" autocomplete="new-password" styleClass="w-full" inputStyleClass="w-full" />
                </div>
                <div>
                    <label for="k-wdh" class="block text-sm font-medium mb-1">Neues Passwort wiederholen</label>
                    <p-password class="block" inputId="k-wdh" formControlName="wiederholung" [feedback]="false" [toggleMask]="true" autocomplete="new-password" styleClass="w-full" inputStyleClass="w-full" />
                </div>
                @if (passwortErgebnis(); as e) { <p [attr.role]="e.ok ? 'status' : 'alert'" class="text-sm" [class.text-red-500]="!e.ok">{{ e.text }}</p> }
                <p-button class="block" type="submit" label="Passwort ändern" severity="danger" [loading]="laeuft()" />
            </form>

            <section class="space-y-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] p-5 md:col-span-2">
                <h2 class="font-bold">Zweiter Faktor</h2>
                @if (codes(); as c) {
                <app-recovery-codes [codes]="c" (gesichert)="codes.set(null)" />
                } @else if (wechsel()) {
                <div class="max-w-sm space-y-3">
                    <p class="text-sm text-[var(--color-text-muted)]">Bis du den neuen Code bestätigst, gilt das bisherige Gerät. Danach sind auch die alten Wiederherstellungscodes ungültig.</p>
                    <app-mfa-setup class="block" (fertig)="wechsel.set(false)" />
                    <p-button type="button" label="Abbrechen" [text]="true" severity="secondary" (onClick)="wechsel.set(false)" />
                </div>
                } @else {
                <p class="text-sm text-[var(--color-text-muted)]">Authenticator-App ist aktiv.@if (mfa.status(); as s) { Noch {{ s.recoveryCodesLeft }} von 10 Wiederherstellungscodes übrig.}</p>
                <p-button class="block" type="button" label="Gerät wechseln" icon="pi pi-mobile" severity="secondary" size="small" (onClick)="wechsel.set(true)" />
                <form (ngSubmit)="codesErneuern()" class="flex flex-wrap items-end gap-3">
                    <div>
                        <label for="k-mfa" class="block text-sm font-medium mb-1">Code aus der App</label>
                        <input pInputText id="k-mfa" name="mfaCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" [ngModel]="mfaCode()" (ngModelChange)="mfaCode.set($event)" />
                    </div>
                    <p-button type="submit" label="Neue Wiederherstellungscodes" severity="secondary" [disabled]="!mfaCode().trim()" [loading]="laeuft()" />
                </form>
                @if (mfaFehler()) { <p role="alert" class="text-sm text-red-500">{{ mfaFehler() }}</p> }
                }
            </section>
        </div>
    `,
})
export class AdminAccountComponent implements OnInit {
    readonly mfa = inject(MfaService);
    readonly auth = inject(AuthService);
    private readonly repo = inject(ADMIN_REPOSITORY);

    readonly wechsel = signal(false);
    readonly codes = signal<string[] | null>(null);
    readonly mfaCode = signal('');
    readonly mfaFehler = signal<string | null>(null);
    readonly laeuft = signal(false);
    readonly emailErgebnis = signal<Ergebnis | null>(null);
    readonly passwortErgebnis = signal<Ergebnis | null>(null);
    readonly emailForm = new FormGroup({ email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }), passwort: pflicht() });
    readonly passwortForm = new FormGroup({ alt: pflicht(), neu: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(12)] }), wiederholung: pflicht() });

    ngOnInit(): void {
        this.mfa.laden().catch(() => undefined);
    }

    async codesErneuern(): Promise<void> {
        const ergebnis = await this.versuche(async () => this.codes.set(await this.mfa.neueCodes(this.mfaCode().trim())), '');
        this.mfaFehler.set(ergebnis.ok ? null : ergebnis.text);
        this.mfaCode.set('');
    }

    async emailAendern(): Promise<void> {
        if (this.emailForm.invalid) {
            this.emailErgebnis.set({ ok: false, text: 'Bitte eine gültige E-Mail-Adresse und das aktuelle Passwort eingeben.' });
            return;
        }
        const { email, passwort } = this.emailForm.getRawValue();
        this.emailErgebnis.set(await this.versuche(async () => {
            await this.repo.emailAendern(email.trim(), passwort);
            await this.auth.refreshMember();
            this.emailForm.reset();
        }, 'E-Mail-Adresse geändert. Melde dich ab jetzt damit an.'));
    }

    async passwortAendern(): Promise<void> {
        const { alt, neu, wiederholung } = this.passwortForm.getRawValue();
        if (this.passwortForm.invalid || neu !== wiederholung) {
            this.passwortErgebnis.set({ ok: false, text: this.passwortForm.invalid ? 'Bitte alle Felder ausfüllen; das neue Passwort braucht mindestens 12 Zeichen.' : 'Die neuen Passwörter stimmen nicht überein.' });
            return;
        }
        this.passwortErgebnis.set(await this.versuche(async () => {
            await this.auth.changePassword(alt, neu);
            this.passwortForm.reset();
        }, 'Passwort geändert.'));
    }

    private async versuche(arbeit: () => Promise<void>, erfolg: string): Promise<Ergebnis> {
        this.laeuft.set(true);
        try {
            await arbeit();
            return { ok: true, text: erfolg };
        } catch (e) {
            return { ok: false, text: e instanceof Error ? e.message : 'Änderung fehlgeschlagen' };
        } finally {
            this.laeuft.set(false);
        }
    }
}
