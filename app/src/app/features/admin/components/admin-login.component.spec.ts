import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../shared/services/auth.service';
import { MfaService } from '../../../shared/services/mfa.service';
import { AdminLoginComponent } from './admin-login.component';
import { MfaSetupComponent, qrBild } from './mfa-setup.component';

const URI = 'otpauth://totp/PulseDeck%20Admin%3Aadmin%40example.org?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=PulseDeck%20Admin&algorithm=SHA1&digits=6&period=30';

function aufbau(optionen: { admin?: boolean; error?: Error | null; returnUrl?: string; enabled?: boolean; verified?: boolean } = {}) {
    const auth = {
        signIn: vi.fn().mockResolvedValue({ error: optionen.error ?? null }), signOut: vi.fn().mockResolvedValue(undefined),
        whenReady: () => Promise.resolve(), account: signal({ isPlatformAdmin: optionen.admin ?? true }),
    };
    const mfa = {
        laden: vi.fn().mockResolvedValue({ enabled: optionen.enabled ?? true, verified: optionen.verified ?? false, recoveryCodesLeft: 10 }),
        bestaetigen: vi.fn().mockResolvedValue(undefined),
        einrichten: vi.fn().mockResolvedValue({ secret: 'JBSWY3DPEHPK3PXP', uri: URI }),
        aktivieren: vi.fn().mockResolvedValue(['AAAA-BBBB-CCCC-DDDD']),
    };
    const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    TestBed.configureTestingModule({
        imports: [AdminLoginComponent],
        providers: [
            { provide: AuthService, useValue: auth }, { provide: MfaService, useValue: mfa }, { provide: Router, useValue: router },
            { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(optionen.returnUrl ? { returnUrl: optionen.returnUrl } : {}) } } },
        ],
    });
    const c = TestBed.createComponent(AdminLoginComponent).componentInstance;
    c.form.setValue({ email: 'admin@example.org', passwort: 'geheim123' });
    return { c, auth, mfa, router };
}

describe('AdminLoginComponent', () => {
    it('verlangt nach dem Passwort den Code und führt dann zur gewünschten Admin-Seite', async () => {
        const { c, mfa, router } = aufbau({ returnUrl: '/admin/mandanten' });
        await c.anmelden();
        expect(c.schritt()).toBe('code');
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        c.code.set(' 123456 ');
        await c.bestaetigen();
        expect(mfa.bestaetigen).toHaveBeenCalledWith('123456');
        expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/mandanten');
    });
    it('bleibt bei falschem Code stehen', async () => {
        const { c, mfa, router } = aufbau();
        await c.anmelden();
        mfa.bestaetigen.mockRejectedValue(new Error('Der Code ist falsch'));
        c.code.set('000000');
        await c.bestaetigen();
        expect(c.fehler()).toBe('Der Code ist falsch');
        expect(router.navigateByUrl).not.toHaveBeenCalled();
    });
    it('führt beim ersten Mal durch die Einrichtung', async () => {
        const { c, router } = aufbau({ enabled: false });
        await c.anmelden();
        expect(c.schritt()).toBe('einrichten');
        expect(router.navigateByUrl).not.toHaveBeenCalled();
    });
    it('fragt eine bestehende Sitzung ohne zweiten Faktor gleich nach dem Code, eine bestätigte lässt sie weiter', async () => {
        const offen = aufbau();
        await offen.c.ngOnInit();
        expect(offen.c.schritt()).toBe('code');
        TestBed.resetTestingModule();
        const bestaetigt = aufbau({ verified: true });
        await bestaetigt.c.ngOnInit();
        expect(bestaetigt.router.navigateByUrl).toHaveBeenCalledWith('/admin');
    });
    it('folgt keiner Rücksprungadresse außerhalb des Admin-Bereichs', async () => {
        const { c, router } = aufbau({ returnUrl: '//boese.example' });
        await c.weiter();
        expect(router.navigateByUrl).toHaveBeenCalledWith('/admin');
    });
    it('lässt Konten ohne Adminrecht nicht hinein', async () => {
        const { c, mfa } = aufbau({ admin: false });
        await c.anmelden();
        expect(mfa.laden).not.toHaveBeenCalled();
        expect(c.schritt()).toBe('passwort');
        expect(c.fehler()).toContain('keinen Zugang');
    });
    it('zeigt die Meldung des Servers', async () => {
        const { c } = aufbau({ error: new Error('E-Mail oder Passwort ist falsch') });
        await c.anmelden();
        expect(c.fehler()).toBe('E-Mail oder Passwort ist falsch');
    });
});

describe('MfaSetupComponent', () => {
    it('zeigt QR-Code und Schlüssel, danach einmalig die Wiederherstellungscodes', async () => {
        const { mfa } = aufbau();
        const f = TestBed.createComponent(MfaSetupComponent);
        const fertig = vi.fn();
        f.componentInstance.fertig.subscribe(fertig);
        f.componentRef.setInput('passwort', 'geheim123');
        f.detectChanges();
        await vi.waitFor(() => expect(f.componentInstance.einrichtung()).not.toBeNull());
        f.detectChanges();
        expect(mfa.einrichten).toHaveBeenCalledWith('geheim123');
        expect(f.nativeElement.querySelector('img').src).toMatch(/^data:image\/gif;base64,/);
        expect(f.nativeElement.textContent).toContain('JBSWY3DPEHPK3PXP');
        f.componentInstance.code.set('123456');
        await f.componentInstance.aktivieren();
        f.detectChanges();
        expect(f.nativeElement.textContent).toContain('AAAA-BBBB-CCCC-DDDD');
        expect(fertig).not.toHaveBeenCalled();
    });
    it('erzeugt den QR-Code auch für lange Adressen', () => {
        expect(qrBild(URI.replace('admin%40', `${'a'.repeat(60)}%40`))).toContain('data:image/gif');
    });
});
