// Mirrors monoskin-erp `shared/leadRequiredFields.test.ts` (development branch) case for
// case: the app and the server must accept and refuse exactly the same leads.
import {
    isValidGoogleMapsUrl,
    leadRequiredFieldError,
    leadRequiredFieldErrors,
    leadRequiredFields,
    normalizeLeadRequiredFields,
    serverLeadFieldErrors,
} from '../src/utils/leadRequiredFields';

describe('isValidGoogleMapsUrl', () => {
    it.each([
        'https://www.google.com/maps/place/Skin+Clinic/@22.7196,75.8577,17z',
        'https://www.google.com/maps?q=22.7196,75.8577',
        'https://www.google.co.in/maps/place/Indore',
        'https://google.com/maps/@22.71,75.85,15z',
        'https://maps.google.com/?q=18.9220,72.8347',
        'https://maps.google.com/maps?q=Indore',
        'https://maps.app.goo.gl/AbCd1234XyZ',
        'https://goo.gl/maps/AbCd1234',
        'maps.app.goo.gl/AbCd1234XyZ',
        'www.google.com/maps/place/Indore',
        // What the Google Maps app's Share button actually copies.
        'https://maps.app.goo.gl/AbCd1234XyZ?g_st=ic',
    ])('accepts %s', u => {
        expect(isValidGoogleMapsUrl(u)).toBe(true);
    });

    it.each([
        '', '   ', 'near the temple', 'Vijay Nagar Indore', 'https://example.com/maps/place/x',
        'https://maps.app.goo.gl/', 'https://maps.app.goo.gl', 'maps.app.goo.gl', 'https://goo.gl/maps/', 'https://goo.gl/AbCd1234',
        'https://www.google.com/maps', 'https://www.google.com/maps/', 'google.com/maps', 'https://www.google.com/search?q=clinic',
        'https://maps.google.com/', 'https://google.com.evil.com/maps/place/x', 'https://evilgoogle.com/maps/place/x',
        'ftp://maps.app.goo.gl/AbCd1234', 'javascript:alert(1)', 'https://maps.app.goo.gl/Ab Cd',
        'https://user@maps.app.goo.gl/AbCd1234',
    ])('rejects %p', u => {
        expect(isValidGoogleMapsUrl(u)).toBe(false);
    });
});

describe('leadRequiredFieldError', () => {
    it('Last Name / Clinic Name: required, blank-space-only rejected', () => {
        expect(leadRequiredFieldError('lastName', 'Sharma')).toBeNull();
        expect(leadRequiredFieldError('lastName', '   ')).toMatch(/Last Name is required/);
        expect(leadRequiredFieldError('lastName', null)).toMatch(/Last Name is required/);
        expect(leadRequiredFieldError('clinic', ' Skin & Glow ')).toBeNull();
        expect(leadRequiredFieldError('clinic', '\t')).toMatch(/Clinic Name is required/);
    });

    it.each(['', '.', 'ok', '..........', '- - - - - -', '  hi there '])('Notes %p fails', n => {
        expect(leadRequiredFieldError('notes', n)).toBeTruthy();
    });

    it('Notes: a real sentence passes, in English or Hindi', () => {
        expect(leadRequiredFieldError('notes', 'Met at clinic')).toBeNull();
        expect(leadRequiredFieldError('notes', 'डॉक्टर से मिले, नमूना दिया')).toBeNull();
    });
});

describe('leadRequiredFields / leadRequiredFieldErrors', () => {
    it('doctor leads need all four; pharmacy leads need Maps link + Notes', () => {
        expect(leadRequiredFields('doctor')).toEqual(['lastName', 'clinic', 'googleMapsUrl', 'notes']);
        expect(leadRequiredFields(undefined)).toEqual(['lastName', 'clinic', 'googleMapsUrl', 'notes']);
        expect(leadRequiredFields('pharmacy')).toEqual(['googleMapsUrl', 'notes']);
        expect(Object.keys(leadRequiredFieldErrors({ leadType: 'doctor' }))).toEqual(['lastName', 'clinic', 'googleMapsUrl', 'notes']);
        expect(Object.keys(leadRequiredFieldErrors({ leadType: 'pharmacy' }))).toEqual(['googleMapsUrl', 'notes']);
        expect(leadRequiredFieldErrors({
            leadType: 'doctor', lastName: 'Sharma', clinic: 'Glow',
            googleMapsUrl: 'https://maps.app.goo.gl/AbCd1234', notes: 'Met, wants samples',
        })).toEqual({});
    });
});

describe('normalizeLeadRequiredFields', () => {
    it('trims and adds https:// to a scheme-less Maps link, without mutating the input', () => {
        const input = { lastName: '  Sharma ', notes: ' Met at clinic ', googleMapsUrl: ' maps.app.goo.gl/AbCd1234 ', city: ' x ' };
        expect(normalizeLeadRequiredFields(input)).toEqual({
            lastName: 'Sharma', notes: 'Met at clinic', googleMapsUrl: 'https://maps.app.goo.gl/AbCd1234', city: ' x ',
        });
        expect(input.lastName).toBe('  Sharma ');
        expect(normalizeLeadRequiredFields({ googleMapsUrl: 'plain text' }).googleMapsUrl).toBe('plain text');
    });
});

describe('serverLeadFieldErrors', () => {
    it('maps a 400 LEAD_REQUIRED_FIELDS body to per-field messages', () => {
        const err = { response: { status: 400, data: {
            error: 'LEAD_REQUIRED_FIELDS',
            message: 'Clinic Name is required. Notes are required.',
            field: 'clinic',
            fields: { clinic: 'Clinic Name is required.', notes: 'Notes are required.' },
        } } };
        expect(serverLeadFieldErrors(err)).toEqual({ clinic: 'Clinic Name is required.', notes: 'Notes are required.' });
    });

    it('ignores every other error', () => {
        expect(serverLeadFieldErrors({ response: { data: { error: 'POSSIBLE_DUPLICATE_LEAD' } } })).toBeNull();
        expect(serverLeadFieldErrors(new Error('Network Error'))).toBeNull();
        expect(serverLeadFieldErrors(undefined)).toBeNull();
    });
});
