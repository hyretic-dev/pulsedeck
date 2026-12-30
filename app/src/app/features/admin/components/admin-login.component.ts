import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';

import { PulseLogoComponent } from '../../../shared/components/pulse-logo.component';
import { AuthService } from '../../../shared/services/auth.service';
import { MfaService } from '../../../shared/services/mfa.service';
import { MfaSetupComponent } from './mfa-setup.component';

/** Anmeldung zum Admin-Bereich: Passwort, dann Code der Authenticator-App (beim ersten Mal deren Einrichtung). Die Anmeldeseite der App verlangt eine Mitgliedschaft, das Admin-Konto hat keine. */
@Component({
    selector: 'app-admin-login',
    imports: [FormsModule, ReactiveFormsModule, MfaSetupComponent, ButtonModule, InputTextModule, PasswordModule, PulseLogoComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <main class="min-h-screen flex items-center justify-center bg-[var(--color-bg)] px-4">
            <div class="w-full max-w-sm space-y-5 text-[var(--color-text)] bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-2xl p-8 shadow-2xl">
                <div class="flex flex-col items-center gap-2 mb-2">
                    <app-pulse-logo [groesse]="40" />
                    <h1 class="text-lg font-bold text-[var(--color-text)]">Admin-Bereich</h1>
                </div>
                @switch (schritt()) {
                @case ('einrichten') {
                <p class="text-sm">Der Admin-Bereich ist mit einem zweiten Faktor geschützt. Richte ihn jetzt einmalig ein.</p>
                <app-mfa-setup class="block" [passwort]="form.controls.passwort.value" (fertig)="weiter()" />
                }
                @case ('code') {
                <form (ngSubmit)="bestaetigen()" class="space-y-5">
                    <div>
                        <label for="admin-code" class="block text-sm font-medium mb-1">Code aus der Authenticator-App</label>
                        <input pInputText id="admin-code" name="code" autocomplete="one-time-code" maxlength="40" class="w-full" aria-describedby="admin-code-hilfe" [ngModel]="code()" (ngModelChange)="code.set($event)" />
                        <p id="admin-code-hilfe" class="mt-1 text-xs text-[var(--color-text-muted)]">Handy nicht zur Hand? Gib einen Wiederherstellungscode ein.</p>
                    </div>
                    @if (fehler()) { <p role="alert" class="text-sm text-red-500">{{ fehler() }}</p> }
                    <p-button class="block" type="submit" label="Bestätigen" severity="danger" styleClass="w-full" [disabled]="!code().trim()" [loading]="laeuft()" />
                    <p-button class="block" type="button" label="Mit anderem Konto anmelden" [text]="true" severity="secondary" styleClass="w-full" (onClick)="zurueck()" />
                </form>
                }
                @default {
                <form [formGroup]="form" (ngSubmit)="anmelden()" class="space-y-5">
                <div>
                    <label for="admin-email" class="block text-sm font-medium text-[var(--color-text)] mb-1">E-Mail-Adresse</label>
                    <input pInputText id="admin-email" type="email" formControlName="email" autocomplete="username" class="w-full" />
                </div>
                <div>
                    <label for="admin-passwort" class="block text-sm font-medium text-[var(--color-text)] mb-1">Passwort</label>
                    <p-password class="block" inputId="admin-passwort" formControlName="passwort" [feedback]="false" [toggleMask]="true" autocomplete="current-password" styleClass="w-full" inputStyleClass="w-full" />
                </div>
                @if (fehler()) { <p role="alert" class="text-sm text-red-500">{{ fehler() }}</p> }
                <p-button class="block" type="submit" label="Anmelden" severity="danger" styleClass="w-full" [loading]="laeuft()" />
                </form>
                }
                }
            </div>
        </main>
    `,
})
export class AdminLoginComponent implements OnInit {
    private readonly auth = inject(AuthService);
    private readonly mfa = inject(MfaService);
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);

    readonly form = new FormGroup({
        email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
        passwort: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    });
    readonly schritt = signal<'passwort' | 'code' | 'einrichten'>('passwort');
    readonly code = signal('');
    readonly laeuft = signal(false);
    readonly fehler = signal<string | null>(null);

    /** Schon angemeldet (z. B. per Anmelde-Link): gleich zum Code. Zum Einrichten braucht es das Passwort, also normal anmelden. */
    async ngOnInit(): Promise<void> {
        await this.auth.whenReady();
        if (!this.auth.account()?.isPlatformAdmin) return;
        const status = await this.mfa.laden().catch(() => null);
        if (status?.verified) await this.weiter();
        else if (status?.enabled) this.schritt.set('code');
    }

    async anmelden(): Promise<void> {
        if (this.form.invalid) {
            this.fehler.set('Bitte E-Mail-Adresse und Passwort eingeben.');
            return;
        }
        this.laeuft.set(true);
        this.fehler.set(null);
        const { email, passwort } = this.form.getRawValue();
        const { error } = await this.auth.signIn(email, passwort);
        if (error) {
            this.fehler.set(error.message);
        } else if (!this.auth.account()?.isPlatformAdmin) {
            this.fehler.set('Dieses Konto hat keinen Zugang zum Admin-Bereich.');
        } else {
            await this.mfa.laden().then(
                (status) => this.schritt.set(status.enabled ? 'code' : 'einrichten'),
                (e: Error) => this.fehler.set(e.message)
            );
        }
        this.laeuft.set(false);
    }

    async bestaetigen(): Promise<void> {
        this.laeuft.set(true);
        this.fehler.set(null);
        try {
            await this.mfa.bestaetigen(this.code().trim());
            await this.weiter();
        } catch (e) {
            this.fehler.set(e instanceof Error ? e.message : 'Bestätigung fehlgeschlagen');
            this.code.set('');
        } finally {
            this.laeuft.set(false);
        }
    }

    async weiter(): Promise<void> {
        const ziel = this.route.snapshot.queryParamMap.get('returnUrl');
        await this.router.navigateByUrl(ziel?.startsWith('/admin') ? ziel : '/admin');
    }

    async zurueck(): Promise<void> {
        await this.auth.signOut();
        this.form.reset();
        this.code.set('');
        this.fehler.set(null);
        this.schritt.set('passwort');
    }
}
