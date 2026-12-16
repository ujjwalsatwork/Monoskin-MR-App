import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useSelector } from 'react-redux';
import { selectDraftOwnerId } from '@/redux/slices/leadDraftSlice';
import {
    LeadFormSnapshot,
    LeadFormType,
    clearLeadForm,
    leadFormKey,
    readLeadForm,
    writeLeadForm,
} from '@/services/leadFormAutosave';

/** Typing is not a write per keystroke; backgrounding the app flushes immediately. */
const DEBOUNCE_MS = 600;

interface Options<S> {
    leadType: LeadFormType;
    editLeadId?: number | string | null;
    draftId?: string | null;
    /** For an edit: the lead's `updatedAt`, so a snapshot of an older version is dropped. */
    baseVersion?: string | null;
    /** Everything the screen needs to rebuild itself. Must be JSON-serialisable. */
    state: S;
    displayName: string;
    /** The form's idempotency code, kept with the snapshot. */
    code?: string;
    /** Called once, if a snapshot for this form exists, to put it back on screen. */
    onRestore: (snapshot: LeadFormSnapshot & { state: S }) => void;
}

/**
 * Keeps an Add / Edit Lead form alive across Android killing the backgrounded app.
 *
 * - On open: restores the last snapshot for this exact form (new doctor lead, new
 *   pharmacy lead, edit of lead N, or reopened draft N).
 * - While editing: saves on a short debounce, and immediately when the app goes to
 *   the background, which is the moment the OS may kill it.
 * - `clear()` once the lead is filed or queued, after which nothing more is written.
 *
 * Nothing is stored until the MR actually changes something: the baseline is taken
 * after the screen's own async pre-fill (linked pharmacies / doctors) has settled.
 */
export function useLeadFormAutosave<S>(opts: Options<S>) {
    const ownerId = useSelector(selectDraftOwnerId);
    const formKey = leadFormKey({
        leadType: opts.leadType,
        editLeadId: opts.editLeadId,
        draftId: opts.draftId,
    });
    const serialized = JSON.stringify(opts.state);

    const [restoredAt, setRestoredAt] = useState<number | null>(null);
    const ready = useRef(false);
    const finished = useRef(false);
    const baseline = useRef<string | null>(null);
    const stored = useRef(false);

    // Latest values for the flushes, which run from timers and AppState callbacks.
    const latest = useRef({ ...opts, serialized });
    latest.current = { ...opts, serialized };

    useEffect(() => {
        let cancelled = false;
        ready.current = false;
        const initial = latest.current.serialized;
        (async () => {
            const snap = await readLeadForm(ownerId, formKey, latest.current.baseVersion ?? null);
            if (cancelled) { return; }
            if (snap) {
                latest.current.onRestore(snap as LeadFormSnapshot & { state: S });
                setRestoredAt(snap.savedAt);
                stored.current = true;
                // Compared against the pre-restore form, so the restored work counts
                // as unsaved changes and keeps being protected.
                baseline.current = initial;
            } else {
                // The screen's own effects (linked records) have committed by now.
                baseline.current = latest.current.serialized;
            }
            ready.current = true;
        })();
        return () => { cancelled = true; };
    }, [ownerId, formKey]);

    const flush = useCallback(() => {
        if (!ready.current || finished.current || ownerId == null) { return; }
        const l = latest.current;
        if (l.serialized === baseline.current) {
            // Back to how it started (e.g. everything deleted): nothing worth keeping.
            if (stored.current) {
                stored.current = false;
                clearLeadForm(ownerId, formKey);
            }
            return;
        }
        stored.current = true;
        writeLeadForm(ownerId, {
            formKey,
            leadType: l.leadType,
            displayName: l.displayName,
            code: l.code,
            baseVersion: l.baseVersion ?? null,
            state: JSON.parse(l.serialized),
        });
    }, [ownerId, formKey]);

    useEffect(() => {
        if (!ready.current) { return; }
        const t = setTimeout(flush, DEBOUNCE_MS);
        return () => clearTimeout(t);
    }, [serialized, flush]);

    useEffect(() => {
        const sub = AppState.addEventListener('change', next => {
            if (next !== 'active') { flush(); }
        });
        return () => sub.remove();
    }, [flush]);

    // Leaving the screen (back button) keeps the last keystrokes too.
    useEffect(() => () => flush(), [flush]);

    /** The lead was filed or queued: stop saving and drop the snapshot. */
    const clear = useCallback(async () => {
        finished.current = true;
        stored.current = false;
        await clearLeadForm(ownerId, formKey);
    }, [ownerId, formKey]);

    return { restoredAt, clear };
}
