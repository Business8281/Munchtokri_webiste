'use client';

import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

export const RECAPTCHA_SITE_KEY = '6LdsLj4uAAAAABK8ZlyzdRAD-KXWgxLxPi-KxFw-';
const RECAPTCHA_SCRIPT_SRC = `https://www.google.com/recaptcha/enterprise.js?render=${RECAPTCHA_SITE_KEY}`;

interface GrecaptchaEnterprise {
    ready: (cb: () => void) => void;
    execute: (siteKey: string, options: { action: string }) => Promise<string>;
}

declare global {
    interface Window {
        grecaptcha?: {
            enterprise?: GrecaptchaEnterprise;
            render?: (...args: unknown[]) => unknown;
        };
        __mtRecaptchaEnterprise?: GrecaptchaEnterprise;
    }
}

let scriptLoadPromise: Promise<GrecaptchaEnterprise> | null = null;

/**
 * Resolves the reCAPTCHA Enterprise client, preserving a cached handle across
 * any Firebase RecaptchaVerifier api.js overwrites of window.grecaptcha.
 */
async function getEnterpriseClient(): Promise<GrecaptchaEnterprise> {
    if (typeof window === 'undefined') {
        throw new Error('reCAPTCHA Enterprise can only run in the browser.');
    }

    if (window.grecaptcha?.enterprise?.execute) {
        window.__mtRecaptchaEnterprise = window.grecaptcha.enterprise;
        return window.grecaptcha.enterprise;
    }

    if (window.__mtRecaptchaEnterprise?.execute) {
        return window.__mtRecaptchaEnterprise;
    }

    if (!scriptLoadPromise) {
        scriptLoadPromise = new Promise<GrecaptchaEnterprise>((resolve, reject) => {
            const timeoutMs = 10000;
            const startedAt = Date.now();

            const checkReady = () => {
                if (window.grecaptcha?.enterprise?.execute) {
                    window.__mtRecaptchaEnterprise = window.grecaptcha.enterprise;
                    resolve(window.grecaptcha.enterprise);
                    return true;
                }
                if (window.__mtRecaptchaEnterprise?.execute) {
                    resolve(window.__mtRecaptchaEnterprise);
                    return true;
                }
                return false;
            };

            if (checkReady()) return;

            const existingScript = document.querySelector<HTMLScriptElement>(
                'script[src*="recaptcha/enterprise.js"]'
            );

            if (!existingScript || !window.grecaptcha?.enterprise) {
                const script = document.createElement('script');
                script.src = RECAPTCHA_SCRIPT_SRC;
                script.async = true;
                script.defer = true;
                script.onerror = () => {
                    scriptLoadPromise = null;
                    reject(new Error('Failed to load reCAPTCHA Enterprise security script.'));
                };
                document.head.appendChild(script);
            }

            const interval = window.setInterval(() => {
                if (checkReady()) {
                    window.clearInterval(interval);
                } else if (Date.now() - startedAt > timeoutMs) {
                    window.clearInterval(interval);
                    scriptLoadPromise = null;
                    reject(new Error('Timed out loading reCAPTCHA Enterprise. Please disable blockers or refresh.'));
                }
            }, 100);
        });
    }

    return scriptLoadPromise;
}

/**
 * Executes a client-side reCAPTCHA Enterprise check and returns a one-time token.
 */
export async function executeRecaptchaEnterprise(action: string): Promise<string> {
    const enterprise = await getEnterpriseClient();

    return new Promise<string>((resolve, reject) => {
        enterprise.ready(async () => {
            try {
                const token = await enterprise.execute(RECAPTCHA_SITE_KEY, { action });
                if (!token) {
                    reject(new Error('Empty reCAPTCHA token generated.'));
                    return;
                }
                resolve(token);
            } catch (error) {
                reject(error);
            }
        });
    });
}

/**
 * Generates a reCAPTCHA Enterprise token for the given action and verifies it
 * via the verifyRecaptchaAssessment Firebase Cloud Function.
 */
export async function verifyRecaptcha(
    action: string
): Promise<{ success: boolean; score: number }> {
    const token = await executeRecaptchaEnterprise(action);
    const verifyFn = httpsCallable<
        { token: string; recaptchaAction: string },
        { success: boolean; score: number; action: string }
    >(functions, 'verifyRecaptchaAssessment');

    const result = await verifyFn({ token, recaptchaAction: action });
    if (!result.data?.success) {
        throw new Error('Security verification failed. Please try again.');
    }

    return {
        success: true,
        score: result.data.score,
    };
}
