'use client';

import { User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import { normalizeIndianPhone10, isRealCustomerEmail } from './phone';

export interface UnifiedSyncResult {
    success: boolean;
    uid: string;
    email?: string;
    phone?: string;
    linkedEmails?: string[];
    linkedPhones?: string[];
    mergedFromIds?: string[];
    linkedOrdersCount?: number;
}

/**
 * Synchronizes the signed-in user with the backend `syncAndUnifyCustomer`
 * Cloud Function so Phone OTP logins, Google logins, and prior guest
 * Magic Checkout orders converge onto one unified customer profile.
 */
export async function syncUnifiedCustomerAccount(
    user: User,
    extra?: {
        fallbackName?: string;
        emailHint?: string;
        phoneHint?: string;
    }
): Promise<UnifiedSyncResult | null> {
    if (!user?.uid) return null;

    try {
        const callable = httpsCallable<
            {
                fallbackName?: string;
                emailHint?: string;
                phoneHint?: string;
                photoURL?: string;
            },
            UnifiedSyncResult
        >(functions, 'syncAndUnifyCustomer');

        const emailHint = isRealCustomerEmail(extra?.emailHint)
            ? String(extra?.emailHint).trim().toLowerCase()
            : isRealCustomerEmail(user.email)
            ? String(user.email).trim().toLowerCase()
            : undefined;

        const phoneHint =
            normalizeIndianPhone10(extra?.phoneHint) ||
            normalizeIndianPhone10(user.phoneNumber) ||
            undefined;

        const res = await callable({
            fallbackName: extra?.fallbackName || user.displayName || undefined,
            emailHint,
            phoneHint,
            photoURL: user.photoURL || undefined,
        });

        return res.data || null;
    } catch (error) {
        console.warn('syncUnifiedCustomerAccount failed (non-fatal):', error);
        return null;
    }
}
