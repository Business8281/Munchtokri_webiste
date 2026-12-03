/**
 * Extracts a canonical 10-digit Indian mobile number from any format
 * (e.g., "+91 98765 43210", "919876543210", "09876543210", "9876543210").
 * Returns empty string if fewer than 10 digits.
 */
export function normalizeIndianPhone10(raw?: string | null): string {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length === 10) return digits;
    if (digits.length === 11 && digits.startsWith('0')) {
        return digits.slice(1);
    }
    if (digits.length >= 12) {
        return digits.slice(-10);
    }
    return '';
}

/**
 * Formats a phone input to canonical E.164 format (+91XXXXXXXXXX), or "".
 */
export function normalizeIndianPhoneE164(raw?: string | null): string {
    const p10 = normalizeIndianPhone10(raw);
    return p10 ? `+91${p10}` : '';
}

/**
 * Returns all common stored variants for matching a customer's phone number
 * across Firestore orders and customer documents.
 */
export function getIndianPhoneCandidates(raw?: string | null): string[] {
    const trimmed = String(raw || '').trim();
    const p10 = normalizeIndianPhone10(trimmed);
    const list = [
        trimmed,
        p10,
        p10 ? `+91${p10}` : '',
        p10 ? `91${p10}` : '',
        p10 ? `+91 ${p10}` : '',
        p10 ? `0${p10}` : '',
    ].filter(Boolean);
    return Array.from(new Set(list));
}

/**
 * Returns true if an email is a real customer email (not a generated placeholder).
 */
export function isRealCustomerEmail(raw?: string | null): boolean {
    const email = String(raw || '').trim().toLowerCase();
    if (!email || !email.includes('@')) return false;
    if (
        email === 'customer@munchtokri.com' ||
        email === 'orders@munchtokri.com' ||
        email.endsWith('@munchtokri.in')
    ) {
        return false;
    }
    return true;
}
