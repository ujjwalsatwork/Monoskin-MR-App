// ─────────────────────────────────────────────────────────────────────────────
// Mandatory lead fields (Dec 2026): Last Name, Clinic Name, Google Maps link, Notes.
//
// A port of the ERP's `shared/leadRequiredFields.ts` (monoskin-erp, development
// branch). The server enforces the same rules on POST / PATCH /api/leads and answers
// `400 LEAD_REQUIRED_FIELDS` when they fail, so the app checks first: the MR sees
// the problem against the field before a round trip, and a lead queued offline is
// never one the server will refuse later. Keep the two files in step.
//
// Scope by lead type: Last Name and Clinic Name belong to DOCTOR (person) leads.
// A PHARMACY lead is a business, with a required Pharmacy Name and no clinic, so
// for it only the Google Maps link and Notes are mandatory.
//
// Deliberately does NOT use `new URL()`: React Native's URL polyfill does not
// implement `hostname` / `pathname` reliably, so the link is parsed by hand.
// ─────────────────────────────────────────────────────────────────────────────

export type LeadRequiredField = 'lastName' | 'clinic' | 'googleMapsUrl' | 'notes';

export type LeadRequiredErrors = Partial<Record<LeadRequiredField, string>>;

/** Notes need real content: a single "." or "ok" is not a note. */
export const LEAD_NOTES_MIN_LENGTH = 10;

/** Shown in the Edit Lead form when an older lead is missing a now-mandatory field. */
export const LEAD_NOW_REQUIRED_NOTE =
    'Last Name, Clinic Name, Google Maps Link and Notes are now mandatory for every lead. ' +
    'This lead was saved before that rule, so fill in the highlighted fields to save any change.';

export const LEAD_NOW_REQUIRED_NOTE_PHARMACY =
    'Google Maps Link and Notes are now mandatory for every lead. ' +
    'This lead was saved before that rule, so fill in the highlighted fields to save any change.';

const text = (v: unknown): string => (v == null ? '' : String(v)).trim();

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/** scheme://authority/path?query#hash. Anything else is not a link. */
const URL_PARTS = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i;

/**
 * A Google Maps share link: https://www.google.com/maps/…, maps.google.com/…
 * (any google.<tld>, e.g. google.co.in), https://maps.app.goo.gl/<id> or
 * https://goo.gl/maps/<id>. The scheme may be left off. Plain text, other sites
 * and incomplete links ("google.com/maps", "maps.app.goo.gl/") are rejected.
 */
export function isValidGoogleMapsUrl(value: unknown): boolean {
    let s = text(value);
    if (!s || /\s/.test(s)) { return false; }
    if (!SCHEME.test(s)) { s = `https://${s}`; }
    const m = URL_PARTS.exec(s);
    if (!m) { return false; }
    const protocol = m[1].toLowerCase();
    if (protocol !== 'https' && protocol !== 'http') { return false; }
    const authority = m[2];
    // user:pass@host is how a lookalike link hides its real destination.
    if (!authority || authority.includes('@')) { return false; }
    const host = authority.replace(/:\d*$/, '').toLowerCase();
    const path = (m[3] || '').replace(/\/+$/, '');
    const hasQuery = (m[4] || '').length > 1;

    // maps.app.goo.gl/<id>
    if (host === 'maps.app.goo.gl') { return /^\/[A-Za-z0-9_-]{4,}$/.test(path); }
    // goo.gl/maps/<id>
    if (host === 'goo.gl' || host === 'www.goo.gl') { return /^\/maps\/[A-Za-z0-9_-]{4,}$/.test(path); }
    // google.<tld> / www.google.<tld> / maps.google.<tld>
    const g = /^(www\.|maps\.)?google\.([a-z]{2,3}(\.[a-z]{2})?)$/.exec(host);
    if (!g) { return false; }
    if (g[1] === 'maps.') {
        // maps.google.com/?q=…, maps.google.com/maps?q=…, maps.google.com/place/…
        return hasQuery || (path !== '' && path !== '/maps');
    }
    // www.google.com/maps/<something> or www.google.com/maps?q=…
    if (path === '/maps') { return hasQuery; }
    return path.startsWith('/maps/') && path.length > '/maps/'.length;
}

/**
 * How many letters / digits a string holds, in any script (Hindi notes must pass).
 * Falls back to "not whitespace or ASCII punctuation" on an engine without Unicode
 * property escapes, so the check can never throw and block a save.
 */
const countLettersAndDigits = (v: string): number => {
    try {
        return (v.match(new RegExp('[\\p{L}\\p{N}]', 'gu')) ?? []).length;
    } catch {
        return (v.match(/[^\s!-/:-@[-`{-~]/g) ?? []).length;
    }
};

/** The mandatory fields for a lead of this type. */
export function leadRequiredFields(leadType: string | null | undefined): LeadRequiredField[] {
    return leadType === 'pharmacy'
        ? ['googleMapsUrl', 'notes']
        : ['lastName', 'clinic', 'googleMapsUrl', 'notes'];
}

/** The message for one field's value, or null when it passes. Wording matches the ERP. */
export function leadRequiredFieldError(field: LeadRequiredField, value: unknown): string | null {
    const v = text(value);
    switch (field) {
        case 'lastName':
            return v ? null : 'Last Name is required.';
        case 'clinic':
            return v ? null : 'Clinic Name is required.';
        case 'googleMapsUrl':
            if (!v) { return 'Google Maps Link is required.'; }
            return isValidGoogleMapsUrl(v)
                ? null
                : 'Enter a valid Google Maps link (google.com/maps/…, maps.app.goo.gl/… or goo.gl/maps/…).';
        case 'notes':
            if (!v) { return 'Notes are required.'; }
            if (v.length < LEAD_NOTES_MIN_LENGTH || countLettersAndDigits(v) < 3) {
                return `Notes must be at least ${LEAD_NOTES_MIN_LENGTH} characters of real text.`;
            }
            return null;
    }
    return null;
}

/** Every failing mandatory field → its message (empty object when the lead passes). */
export function leadRequiredFieldErrors(
    lead: { leadType?: string | null } & Partial<Record<LeadRequiredField, unknown>>,
): LeadRequiredErrors {
    const out: LeadRequiredErrors = {};
    for (const f of leadRequiredFields(lead.leadType ?? null)) {
        const err = leadRequiredFieldError(f, lead[f]);
        if (err) { out[f] = err; }
    }
    return out;
}

/**
 * Trim the four fields (only the keys present) and give a scheme-less Maps link its
 * https://, so what is sent is exactly what was validated. Returns a new object.
 */
export function normalizeLeadRequiredFields<T extends Record<string, any>>(obj: T): T {
    const out: Record<string, any> = { ...obj };
    for (const k of ['lastName', 'clinic', 'googleMapsUrl', 'notes'] as const) {
        if (typeof out[k] === 'string') { out[k] = out[k].trim(); }
    }
    const url = out.googleMapsUrl;
    if (typeof url === 'string' && url && !SCHEME.test(url) && isValidGoogleMapsUrl(url)) {
        out.googleMapsUrl = `https://${url}`;
    }
    return out as T;
}

/**
 * Per-field messages from a `400 LEAD_REQUIRED_FIELDS` answer, so a refusal the app
 * did not predict (an older build's rules, a rule tightened server-side) still lands
 * against the right input instead of only in a dialog.
 */
export function serverLeadFieldErrors(err: unknown): LeadRequiredErrors | null {
    const data = (err as any)?.response?.data;
    if (!data || typeof data !== 'object' || data.error !== 'LEAD_REQUIRED_FIELDS') { return null; }
    const fields = data.fields;
    if (!fields || typeof fields !== 'object') { return null; }
    const out: LeadRequiredErrors = {};
    for (const k of ['lastName', 'clinic', 'googleMapsUrl', 'notes'] as const) {
        if (typeof fields[k] === 'string' && fields[k]) { out[k] = fields[k]; }
    }
    return Object.keys(out).length ? out : null;
}
