export type Tarif = 'free' | 'pro' | 'pro_bono';

export const TARIF_NAMEN: Record<Tarif, string> = { free: 'Kostenlos', pro: 'Pro', pro_bono: 'Pro bono' };

export interface Mandant {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    logo_url: string | null;
    primary_color: string | null;
    subscription_tier: Tarif;
    max_members: number;
    branding_enabled: boolean;
    created_at: string;
    /** Gesperrt, aber vollständig erhalten; umkehrbar. */
    archived_at: string | null;
    /** Personendaten und Freitexte ersetzt; nicht umkehrbar. */
    anonymized_at: string | null;
    acquisition_source: string | null;
    acquisition_ref: string | null;
    pilot_requested: boolean;
    pilot_wish: string | null;
    owner_email: string | null;
    member_count: number;
    linked_count: number;
    last_seen_at: string | null;
}

export interface MandantMitglied {
    id: string;
    name: string;
    email: string;
    role_name: string;
    status: string;
    is_admin: boolean;
    is_owner: boolean;
    is_support: boolean;
    has_account: boolean;
    created_at: string;
    last_seen_at: string | null;
}

export interface MandantNeu {
    name: string;
    slug: string;
    owner_email: string;
    owner_name?: string;
}

export interface MandantAenderung {
    name?: string;
    slug?: string;
    description?: string | null;
    primary_color?: string;
    logo_url?: string | null;
    subscription_tier?: Tarif;
    max_members?: number;
    branding_enabled?: boolean;
    owner_member_id?: string;
}

/** Kennzahlen eines Mandanten, wie auf dessen Dashboard. */
export interface MandantStatistik {
    totalMembers: number;
    totalWorkingGroups: number;
    totalEvents: number;
    upcomingEvents: number;
    totalWikiArticles: number;
    totalFiles: number;
    totalFeedItems: number;
    activeMembers: number;
    newMembersThisMonth: number;
    eventsThisMonth: number;
}

export interface EreignisZahl {
    name: string;
    count: number;
}

export interface PlattformUebersicht {
    tenants: number;
    archived_tenants: number;
    new_tenants_30d: number;
    members: number;
    accounts: number;
    online: number;
    events: number;
    wiki_articles: number;
    files: number;
    storage_bytes: number;
    feed_items: number;
    open_feedback: number;
    pilot_requests: number;
}

/** `null` = noch nicht messbar (Mandant zu jung oder keine Beiträge). */
export interface MandantKennzahlen {
    id: string;
    name: string;
    archived: boolean;
    activated: boolean | null;
    has_structure: boolean;
    has_members: boolean;
    has_participation: boolean;
    shift_members_this_month: number;
    active_weeks: number | null;
    reach_percent: number | null;
    pinned_read_percent: number | null;
}

export interface Kennzahlen {
    tenants: MandantKennzahlen[];
    acquisition: { month: string; source: string | null; ref: string | null; tenants: number }[];
    polls: { poll: string; answer: string; votes: number; percent: number | null }[];
}

/** Was einem Mandanten zur Aktivierung in den ersten 14 Tagen fehlte. */
export function fehltZurAktivierung(k: MandantKennzahlen): string[] {
    return [
        ...(k.has_structure ? [] : ['Gruppe oder Serientermin']),
        ...(k.has_members ? [] : ['5 Mitglieder']),
        ...(k.has_participation ? [] : ['3 Beteiligte']),
    ];
}

/** Nur geänderte Felder; leere Texte bei Beschreibung und Logo bedeuten „kein Wert“. */
export function geaenderteFelder(alt: Mandant, neu: Required<Omit<MandantAenderung, 'owner_member_id'>>): MandantAenderung {
    const bereinigt = { ...neu, name: neu.name.trim(), slug: neu.slug.trim(), description: neu.description?.trim() || null, logo_url: neu.logo_url?.trim() || null };
    return Object.fromEntries(Object.entries(bereinigt).filter(([feld, wert]) => wert !== (alt[feld as keyof Mandant] ?? null)));
}
