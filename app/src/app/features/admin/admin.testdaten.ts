import { vi } from 'vitest';

import type { Mandant, MandantKennzahlen, MandantMitglied } from './domain/admin.models';

export const MANDANT: Mandant = {
    id: 'o1', slug: 'verein', name: 'Verein', description: null, logo_url: null, primary_color: '#e3000f', subscription_tier: 'free', max_members: 50, branding_enabled: true,
    created_at: '2026-12-01T10:00:00Z', archived_at: null, anonymized_at: null, acquisition_source: null, acquisition_ref: null, pilot_requested: false, pilot_wish: null, owner_email: 'chef@example.org',
    member_count: 2, linked_count: 1, last_seen_at: null,
};

export const MITGLIED: MandantMitglied = {
    id: 'm1', name: 'Kim Beispiel', email: 'chef@example.org', role_name: 'Admin', status: 'Active', is_admin: true, is_owner: true, is_support: false, has_account: true,
    created_at: '2026-12-01T10:00:00Z', last_seen_at: null,
};

export const KENNZAHLEN: MandantKennzahlen = {
    id: 'o1', name: 'Verein', archived: false, activated: false, has_structure: true, has_members: false, has_participation: false, shift_members_this_month: 3, active_weeks: 2, reach_percent: null,
    pinned_read_percent: 65,
};

/** Port-Attrappe mit gültigen Antworten; Tests überschreiben einzelne Methoden. */
export function repoAttrappe() {
    return {
        uebersicht: vi.fn().mockResolvedValue({
            tenants: 4, archived_tenants: 2, new_tenants_30d: 1, members: 1234, accounts: 9, online: 2, events: 5, wiki_articles: 6, files: 7, storage_bytes: 1572864, feed_items: 8, open_feedback: 3, pilot_requests: 1,
        }),
        kennzahlen: vi.fn().mockResolvedValue({ tenants: [KENNZAHLEN], acquisition: [{ month: '2026-12', source: 'suche', ref: null, tenants: 2 }], polls: [] }),
        mandanten: vi.fn().mockResolvedValue([MANDANT, { ...MANDANT, id: 'o2', slug: 'chor', name: 'Chor', owner_email: null }]),
        mandant: vi.fn().mockResolvedValue(MANDANT),
        anlegen: vi.fn().mockResolvedValue({ ...MANDANT, id: 'neu' }),
        aendern: vi.fn().mockImplementation((_id: string, a: Partial<Mandant>) => Promise.resolve({ ...MANDANT, ...a })),
        archivieren: vi.fn().mockResolvedValue({ ...MANDANT, archived_at: '2026-12-30T10:00:00Z' }),
        wiederherstellen: vi.fn().mockResolvedValue(MANDANT),
        anonymisieren: vi.fn().mockResolvedValue({ ...MANDANT, archived_at: '2026-12-30T10:00:00Z', anonymized_at: '2026-12-30T11:00:00Z' }),
        mitglieder: vi.fn().mockResolvedValue([MITGLIED]),
        statistik: vi.fn().mockResolvedValue({
            totalMembers: 2, totalWorkingGroups: 1, totalEvents: 3, upcomingEvents: 1, totalWikiArticles: 0, totalFiles: 0, totalFeedItems: 4, activeMembers: 1, newMembersThisMonth: 1, eventsThisMonth: 2,
        }),
        ereignisse: vi.fn().mockResolvedValue([{ name: 'page_view', count: 12 }]),
        supportVerlauf: vi.fn().mockResolvedValue([]),
        emailAendern: vi.fn().mockResolvedValue(undefined),
    };
}
