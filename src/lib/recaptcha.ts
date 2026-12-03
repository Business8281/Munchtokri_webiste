'use client';

import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

export const RECAPTCHA_SITE_KEY = '6LdwLj4uAAAAAKpDjkPXi1N66YObAWLE5zhbt-1J';
const IFRAME_ID = 'mt-recaptcha-enterprise-frame';
const IFRAME_SRC = '/recaptcha-enterprise.html';

let iframeReadyPromise: Promise<HTMLIFrameElement> | null = null;
let requestCounter = 0;

/**
 * Loads the isolated same-origin `/recaptcha-enterprise.html` iframe so that
 * `enterprise.js` never shares `window.grecaptcha` / `___grecaptcha_cfg` with
 * Firebase Auth's `RecaptchaVerifier` (`api.js`).
 */
function ensureEnterpriseIframe(): Promise<HTMLIFrameElement> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return Promise.reject(new Error('reCAPTCHA Enterprise can only run in the browser.'));
    }

    const existing = document.getElementById(IFRAME_ID) as HTMLIFrameElement | null;
    if (existing?.contentWindow && existing.dataset.ready === 'true') {
        return Promise.resolve(existing);
    }

    if (!iframeReadyPromise) {
        iframeReadyPromise = new Promise<HTMLIFrameElement>((resolve, reject) => {
            const existingEl = document.getElementById(IFRAME_ID) as HTMLIFrameElement | null;
            if (existingEl && existingEl.parentNode) {
                existingEl.parentNode.removeChild(existingEl);
            }

            const iframe = document.createElement('iframe');
            iframe.id = IFRAME_ID;
            iframe.src = IFRAME_SRC;
            iframe.title = 'reCAPTCHA Enterprise Security Frame';
            iframe.setAttribute('aria-hidden', 'true');
            iframe.tabIndex = -1;
            iframe.style.cssText =
                'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;border:0;left:-9999px;top:-9999px;';

            const timeout = window.setTimeout(() => {
                iframeReadyPromise = null;
                reject(new Error('Timed out loading security check. Please refresh the page.'));
            }, 12000);

            const finish = () => {
                window.clearTimeout(timeout);
                iframe.dataset.ready = 'true';
                resolve(iframe);
            };

            const onMessage = (ev: MessageEvent) => {
                if (ev.origin === window.location.origin && ev.data?.type === 'MT_RECAPTCHA_IFRAME_LOADED') {
                    window.removeEventListener('message', onMessage);
                    finish();
                }
            };
            window.addEventListener('message', onMessage);

            iframe.onload = () => {
                window.setTimeout(() => {
                    if (iframe.dataset.ready !== 'true' && iframe.contentWindow) {
                        window.removeEventListener('message', onMessage);
                        finish();
                    }
                }, 150);
            };
            iframe.onerror = () => {
                window.clearTimeout(timeout);
                window.removeEventListener('message', onMessage);
                iframeReadyPromise = null;
                reject(new Error('Failed to load reCAPTCHA Enterprise security frame.'));
            };

            document.body.appendChild(iframe);
        });
    }

    return iframeReadyPromise;
}

/**
 * Executes a client-side reCAPTCHA Enterprise check in an isolated same-origin
 * frame and returns a one-time token.
 */
export async function executeRecaptchaEnterprise(action: string): Promise<string> {
    const iframe = await ensureEnterpriseIframe();
    if (!iframe.contentWindow) {
        iframeReadyPromise = null;
        throw new Error('reCAPTCHA frame not initialized.');
    }

    const requestId = `rc_${Date.now()}_${++requestCounter}`;

    return new Promise<string>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
            window.removeEventListener('message', handleResponse);
            reject(new Error('Timed out waiting for reCAPTCHA Enterprise token.'));
        }, 12000);

        function handleResponse(event: MessageEvent) {
            if (event.origin !== window.location.origin) return;
            const msg = event.data || {};
            if (msg.requestId !== requestId) return;

            if (msg.type === 'MT_RECAPTCHA_RESULT' && msg.token) {
                window.clearTimeout(timeout);
                window.removeEventListener('message', handleResponse);
                resolve(String(msg.token));
            } else if (msg.type === 'MT_RECAPTCHA_ERROR') {
                window.clearTimeout(timeout);
                window.removeEventListener('message', handleResponse);
                reject(new Error(String(msg.error || 'reCAPTCHA Enterprise failed')));
            }
        }

        window.addEventListener('message', handleResponse);
        iframe.contentWindow!.postMessage(
            { type: 'MT_RECAPTCHA_EXECUTE', requestId, action },
            window.location.origin
        );
    });
}

const verifyCallable = httpsCallable<
    { token: string; recaptchaAction: string },
    { success: boolean; score: number; action: string }
>(functions, 'verifyRecaptchaAssessment');

const preVerifyCache = new Map<
    string,
    { promise: Promise<{ success: boolean; score: number }>; createdAt: number }
>();

/**
 * Silently warms up the isolated reCAPTCHA Enterprise iframe on component mount
 * so first-click OTP dispatch has zero script-loading delay.
 */
export function warmupRecaptchaEnterprise(): void {
    if (typeof window === 'undefined') return;
    void ensureEnterpriseIframe().catch(() => {});
}

/**
 * Generates a reCAPTCHA Enterprise token for the given action and verifies it
 * via the verifyRecaptchaAssessment Firebase Cloud Function.
 */
export async function verifyRecaptcha(
    action: string
): Promise<{ success: boolean; score: number }> {
    const token = await executeRecaptchaEnterprise(action);
    const result = await verifyCallable({ token, recaptchaAction: action });
    if (!result.data?.success) {
        throw new Error('Security verification failed. Please try again.');
    }

    return {
        success: true,
        score: result.data.score,
    };
}

/**
 * Pre-executes and validates a reCAPTCHA Enterprise assessment while the user
 * completes form input so submission runs in under 1 second.
 */
export function preVerifyRecaptcha(action: string): void {
    if (typeof window === 'undefined') return;
    const existing = preVerifyCache.get(action);
    if (existing && Date.now() - existing.createdAt < 75000) {
        return;
    }
    const promise = verifyRecaptcha(action).catch((err) => {
        preVerifyCache.delete(action);
        throw err;
    });
    preVerifyCache.set(action, { promise, createdAt: Date.now() });
}

/**
 * Uses a pre-verified assessment if fresh (< 75s), otherwise verifies immediately.
 */
export async function consumeOrVerifyRecaptcha(
    action: string
): Promise<{ success: boolean; score: number }> {
    const cached = preVerifyCache.get(action);
    if (cached) {
        preVerifyCache.delete(action);
        if (Date.now() - cached.createdAt < 75000) {
            return await cached.promise;
        }
    }
    return verifyRecaptcha(action);
}
