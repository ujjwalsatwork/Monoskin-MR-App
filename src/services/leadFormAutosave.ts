import { getSecureItem, removeSecureItem, setSecureItem } from './secureStorage';

// ─────────────────────────────────────────────────────────────────────────────
// In-progress Add / Edit Lead form — crash-survivable snapshot.
//
// Field report (Dec 2026): an MR fills half a lead, switches to Google Maps or
// Instagram to copy a link, and comes back to an empty form. Android had killed
// the backgrounded process to free memory, and everything typed lived only in
// React state. `lead_drafts` does not help here: it only holds a lead after Save
// was tapped and the submit failed.
//
// This is the same pattern `visitReportStorage` uses for the visit report: the
// form body is written on a debounce (and immediately when the app is
// backgrounded), restored when the same form is opened again, and cleared the
// moment the lead is accepted or handed to the drafts queue.
//
// One slot per form context, so an unfinished NEW doctor lead, an unfinished NEW
// pharmacy lead and an edit of lead #42 never overwrite one another. Purely local
// and encrypted like every other record here; the server learns nothing until Save.
// ─────────────────────────────────────────────────────────────────────────────

export const LEAD_FORM_AUTOSAVE_KEY = '@monoskin/lead_form_autosave_v1';

const SCHEMA_VERSION = 1;

/**
 * Discard a snapshot older than this (MOB-09 retention). Long enough to cover a
 * lead started one day and finished the next; short enough that a resold handset
 * does not carry doctor contact details for weeks.
 */
export const LEAD_FORM_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Hard ceiling on slots per MR (new doctor + new pharmacy + a few edits). */
const MAX_SLOTS_PER_OWNER = 10;

export type LeadFormType = 'doctor' | 'pharmacy';

/**
 * Which form a snapshot belongs to:
 *   new:doctor / new:pharmacy  — a lead being created from the Leads screen
 *   edit:<leadId>              — an existing lead being edited
 *   draft:<draftId>            — an unsent draft reopened for changes
 */
export const leadFormKey = (input: {
    leadType: LeadFormType;
    editLeadId?: number | string | null;
    draftId?: string | null;
}): string => {
    if (input.editLeadId != null && input.editLeadId !== '') { return `edit:${input.editLeadId}`; }
    if (input.draftId) { return `draft:${input.draftId}`; }
    return `new:${input.leadType}`;
};

export interface LeadFormSnapshot {
    schemaVersion: number;
    /** Ownership guard: an unfinished lead must never surface under another MR's login. */
    mrId: number;
    formKey: string;
    leadType: LeadFormType;
    savedAt: number;
    /** Name shown on the "Continue unfinished lead" banner. */
    displayName: string;
    /**
     * The idempotency `code` the form had minted. Restored with the form so a lead
     * whose first submit may already have reached the server resolves to that lead
     * instead of becoming a duplicate.
     */
    code?: string;
    /**
     * For an edit: the lead's `updatedAt` when editing began. If the lead has been
     * changed since (on the web, by a manager), the snapshot is stale and is dropped
     * rather than silently overwriting the newer record.
     */
    baseVersion?: string | null;
    /** Screen-owned state: the form fields plus linked records, follow-up date, etc. */
    state: Record<string, unknown>;
}

type Store = Record<string, LeadFormSnapshot>;

const isValid = (raw: unknown): raw is LeadFormSnapshot => {
    if (!raw || typeof raw !== 'object') { return false; }
    const s = raw as Partial<LeadFormSnapshot>;
    return s.schemaVersion === SCHEMA_VERSION
        && typeof s.mrId === 'number'
        && typeof s.formKey === 'string' && !!s.formKey
        && (s.leadType === 'doctor' || s.leadType === 'pharmacy')
        && typeof s.savedAt === 'number'
        && !!s.state && typeof s.state === 'object';
};

const slotId = (mrId: number, formKey: string) => `${mrId}|${formKey}`;

// Reads and writes are serialised: a debounced write racing the "clear on submit"
// must never resurrect a lead that was just filed.
let chain: Promise<unknown> = Promise.resolve();
const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
};

const readStore = async (): Promise<Store> => {
    try {
        const raw = await getSecureItem(LEAD_FORM_AUTOSAVE_KEY);
        if (!raw) { return {}; }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') { return {}; }
        const out: Store = {};
        for (const [k, v] of Object.entries(parsed)) {
            if (isValid(v)) { out[k] = v; }
        }
        return out;
    } catch (err) {
        console.log('🚀 ~ leadFormAutosave ~ read error:', err);
        return {};
    }
};

const writeStore = async (store: Store): Promise<void> => {
    try {
        if (Object.keys(store).length === 0) {
            await removeSecureItem(LEAD_FORM_AUTOSAVE_KEY);
            return;
        }
        await setSecureItem(LEAD_FORM_AUTOSAVE_KEY, JSON.stringify(store));
    } catch (err) {
        console.log('🚀 ~ leadFormAutosave ~ write error:', err);
    }
};

const fresh = (s: LeadFormSnapshot, now: number) => now - s.savedAt < LEAD_FORM_MAX_AGE_MS;

/** The snapshot for one form, or null. Never throws: a lost restore must not block the form. */
export const readLeadForm = (
    ownerId: number | null,
    formKey: string,
    baseVersion?: string | null,
): Promise<LeadFormSnapshot | null> =>
    serialize(async () => {
        if (ownerId == null) { return null; }
        const store = await readStore();
        const id = slotId(ownerId, formKey);
        const snap = store[id];
        if (!snap) { return null; }
        const stale = !fresh(snap, Date.now())
            || (baseVersion != null && snap.baseVersion != null && snap.baseVersion !== baseVersion);
        if (stale) {
            delete store[id];
            await writeStore(store);
            return null;
        }
        return snap;
    });

/** Unfinished NEW leads for this MR, newest first: what the Leads screen offers to continue. */
export const listUnfinishedNewLeads = (ownerId: number | null): Promise<LeadFormSnapshot[]> =>
    serialize(async () => {
        if (ownerId == null) { return []; }
        const now = Date.now();
        const store = await readStore();
        return Object.values(store)
            .filter(s => s.mrId === ownerId && s.formKey.startsWith('new:') && fresh(s, now))
            .sort((a, b) => b.savedAt - a.savedAt);
    });

export const writeLeadForm = (
    ownerId: number | null,
    snapshot: Omit<LeadFormSnapshot, 'schemaVersion' | 'mrId' | 'savedAt'>,
): Promise<void> =>
    serialize(async () => {
        if (ownerId == null) { return; }
        const store = await readStore();
        store[slotId(ownerId, snapshot.formKey)] = {
            ...snapshot,
            schemaVersion: SCHEMA_VERSION,
            mrId: ownerId,
            savedAt: Date.now(),
        };
        // Keep only the newest slots per owner.
        const mine = Object.entries(store)
            .filter(([, s]) => s.mrId === ownerId)
            .sort(([, a], [, b]) => b.savedAt - a.savedAt);
        for (const [k] of mine.slice(MAX_SLOTS_PER_OWNER)) { delete store[k]; }
        await writeStore(store);
    });

export const clearLeadForm = (ownerId: number | null, formKey: string): Promise<void> =>
    serialize(async () => {
        if (ownerId == null) { return; }
        const store = await readStore();
        const id = slotId(ownerId, formKey);
        if (!(id in store)) { return; }
        delete store[id];
        await writeStore(store);
    });

/** Launch sweep (MOB-09): drop snapshots past their window. Returns how many went. */
export const purgeExpiredLeadForms = (now = Date.now()): Promise<number> =>
    serialize(async () => {
        const store = await readStore();
        let removed = 0;
        for (const [k, s] of Object.entries(store)) {
            if (!fresh(s, now)) { delete store[k]; removed += 1; }
        }
        if (removed > 0) { await writeStore(store); }
        return removed;
    });

/** "Clear local data" (handset reassignment): every snapshot, every MR. */
export const clearAllLeadForms = (): Promise<void> =>
    serialize(async () => {
        try {
            await removeSecureItem(LEAD_FORM_AUTOSAVE_KEY);
        } catch (err) {
            console.log('🚀 ~ clearAllLeadForms ~ error:', err);
        }
    });
