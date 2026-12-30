import { InjectionToken } from '@angular/core';

import type { SupportZugriff } from '../../../shared/services/support-access.service';
import type { EreignisZahl, Kennzahlen, Mandant, MandantAenderung, MandantMitglied, MandantNeu, MandantStatistik, PlattformUebersicht } from './admin.models';

export interface AdminRepository {
    uebersicht(): Promise<PlattformUebersicht>;
    kennzahlen(): Promise<Kennzahlen>;
    mandanten(): Promise<Mandant[]>;
    mandant(id: string): Promise<Mandant>;
    anlegen(eingabe: MandantNeu): Promise<Mandant>;
    aendern(id: string, aenderung: MandantAenderung): Promise<Mandant>;
    archivieren(id: string): Promise<Mandant>;
    wiederherstellen(id: string): Promise<Mandant>;
    /** `slug` ist die Bestätigung; der Server vergleicht sie. */
    anonymisieren(id: string, slug: string): Promise<Mandant>;
    mitglieder(id: string): Promise<MandantMitglied[]>;
    statistik(id: string): Promise<MandantStatistik>;
    ereignisse(id: string): Promise<EreignisZahl[]>;
    supportVerlauf(id: string): Promise<SupportZugriff[]>;
    emailAendern(email: string, passwort: string): Promise<void>;
}

export const ADMIN_REPOSITORY = new InjectionToken<AdminRepository>('AdminRepository');
