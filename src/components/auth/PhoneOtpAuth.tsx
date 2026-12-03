'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
    ConfirmationResult,
    RecaptchaVerifier,
    signInWithPhoneNumber,
    updateProfile,
    User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { Phone, ShieldCheck, ArrowRight, RotateCcw } from 'lucide-react';
import { auth, db } from '@/lib/firebase';
import { verifyRecaptcha } from '@/lib/recaptcha';
import { syncUnifiedCustomerAccount } from '@/lib/customerSync';
import { normalizeIndianPhone10 } from '@/lib/phone';

interface PhoneOtpAuthProps {
    onSuccess?: (user: User) => void | Promise<void>;
    ctaLabel?: string;
    compact?: boolean;
    defaultPhone?: string;
}

const normalizeIndianPhone = (raw: string): string => {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) {
        return digits.slice(2);
    }
    if (digits.length === 11 && digits.startsWith('0')) {
        return digits.slice(1);
    }
    return digits.slice(0, 10);
};

const mapPhoneAuthError = (error: unknown): string => {
    const code = (error as { code?: string })?.code || '';
    const message = (error as { message?: string })?.message || '';

    switch (code) {
        case 'auth/invalid-phone-number':
            return 'Please enter a valid 10-digit Indian mobile number.';
        case 'auth/invalid-verification-code':
            return 'Incorrect OTP code. Please check and try again.';
        case 'auth/code-expired':
            return 'OTP expired. Please request a new code.';
        case 'auth/too-many-requests':
            return 'Too many OTP requests for this number/device. Please wait a few minutes or sign in with Google.';
        case 'auth/quota-exceeded':
            return 'SMS quota reached. Please try again shortly or use Google Sign-In.';
        case 'auth/captcha-check-failed':
        case 'auth/invalid-app-credential':
        case 'auth/missing-client-identifier':
            return `Phone verification security check failed (${code}). Please refresh and try again.`;
        case 'auth/sms-unsupported-for-region':
        case 'auth/operation-not-allowed':
            return `SMS OTP is currently unavailable for this region/project (${code}). Please use Google Sign-In.`;
        case 'auth/network-request-failed':
            return 'Network error while connecting to SMS gateway. Check your connection and retry.';
        case 'functions/permission-denied':
            return message || 'Security verification blocked this request. Please retry.';
        default:
            return code ? `${message || 'Could not send OTP.'} (${code})` : (message || 'Could not complete phone verification. Please try again.');
    }
};

export default function PhoneOtpAuth({
    onSuccess,
    ctaLabel = 'Send OTP',
    compact = false,
    defaultPhone = '',
}: PhoneOtpAuthProps) {
    const [phoneDigits, setPhoneDigits] = useState(() => normalizeIndianPhone10(defaultPhone));
    const [otpCode, setOtpCode] = useState('');
    const [customerName, setCustomerName] = useState('');
    const [step, setStep] = useState<'phone' | 'otp'>('phone');
    const [loading, setLoading] = useState(false);
    const [sendingResend, setSendingResend] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [resendSeconds, setResendSeconds] = useState(0);
    const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);

    useEffect(() => {
        const cleanDefault = normalizeIndianPhone10(defaultPhone);
        if (cleanDefault && !phoneDigits) {
            setPhoneDigits(cleanDefault);
        }
    }, [defaultPhone]);

    const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
    const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

    const clearVerifier = () => {
        if (recaptchaVerifierRef.current) {
            try {
                recaptchaVerifierRef.current.clear();
            } catch {
                // Ignore cleanup errors if DOM node already unmounted
            }
            recaptchaVerifierRef.current = null;
        }
        if (recaptchaContainerRef.current) {
            recaptchaContainerRef.current.innerHTML = '';
        }
    };

    useEffect(() => {
        return () => {
            clearVerifier();
        };
    }, []);

    useEffect(() => {
        if (resendSeconds <= 0) return;
        const timer = window.setTimeout(() => {
            setResendSeconds((prev) => prev - 1);
        }, 1000);
        return () => window.clearTimeout(timer);
    }, [resendSeconds]);

    const getOrCreateVerifier = (): RecaptchaVerifier => {
        clearVerifier();
        if (!recaptchaContainerRef.current) {
            throw new Error('Verification container not ready. Please retry.');
        }
        // Always mount onto a brand-new child element so Resend OTP / retries never
        // throw "reCAPTCHA has already been rendered in this element".
        const freshSlot = document.createElement('div');
        freshSlot.setAttribute('data-mt-recaptcha-slot', String(Date.now()));
        recaptchaContainerRef.current.appendChild(freshSlot);

        const verifier = new RecaptchaVerifier(auth, freshSlot, {
            size: 'invisible',
            'expired-callback': () => {
                clearVerifier();
            },
        });
        recaptchaVerifierRef.current = verifier;
        return verifier;
    };

    const handleSendOtp = async (e?: React.FormEvent, isResend = false) => {
        if (e) e.preventDefault();
        setErrorMsg('');

        const cleaned = normalizeIndianPhone(phoneDigits);
        if (!/^[6-9]\d{9}$/.test(cleaned) && cleaned.length !== 10) {
            const msg = 'Please enter a valid 10-digit mobile number.';
            setErrorMsg(msg);
            toast.error(msg);
            return;
        }

        const formattedPhone = `+91${cleaned}`;
        setLoading(true);
        setSendingResend(isResend);
        try {
            // 1. Protect OTP endpoint with isolated reCAPTCHA Enterprise assessment
            await verifyRecaptcha('LOGIN_OTP_SEND');

            // 2. Trigger Firebase Phone Auth live SMS OTP with a clean fresh RecaptchaVerifier slot
            const verifier = getOrCreateVerifier();
            const sendPromise = signInWithPhoneNumber(auth, formattedPhone, verifier);
            const timeoutPromise = new Promise<never>((_, reject) =>
                window.setTimeout(
                    () => reject(new Error('SMS gateway verification timed out. Please click Send OTP again.')),
                    30000
                )
            );
            const result = await Promise.race([sendPromise, timeoutPromise]);

            setConfirmationResult(result);
            if (isResend) {
                setOtpCode('');
            }
            setStep('otp');
            setResendSeconds(30);
            toast.success(isResend ? `New OTP sent to +91 ${cleaned}` : `OTP sent to +91 ${cleaned}`);
        } catch (error) {
            console.error('Phone OTP send error:', error);
            clearVerifier();
            const msg = mapPhoneAuthError(error);
            setErrorMsg(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
            setSendingResend(false);
        }
    };

    const syncCustomerRecord = async (user: User, fallbackName: string) => {
        try {
            const cleanName = fallbackName.trim();
            if (cleanName && !user.displayName) {
                await updateProfile(user, { displayName: cleanName }).catch(() => {
                    // Non-fatal if profile update fails
                });
            }

            const cleaned10 = normalizeIndianPhone10(user.phoneNumber || phoneDigits);
            const syncResult = await syncUnifiedCustomerAccount(user, {
                fallbackName: cleanName,
                phoneHint: cleaned10,
            });
            if (syncResult?.success) {
                return;
            }

            // Offline/transient fallback if Cloud Function could not be reached
            const userRef = doc(db, 'customers', user.uid);
            const userSnap = await getDoc(userRef);
            const resolvedName = user.displayName || cleanName || '';
            const payload = {
                uid: user.uid,
                name: resolvedName || 'Customer',
                phone: cleaned10,
                normalizedPhone: cleaned10,
                phoneNumber: user.phoneNumber || (cleaned10 ? `+91${cleaned10}` : ''),
                email: user.email || '',
                displayName: resolvedName,
                lastLogin: serverTimestamp(),
            };

            if (!userSnap.exists()) {
                await setDoc(userRef, {
                    ...payload,
                    role: 'customer',
                    createdAt: serverTimestamp(),
                    joinedDate: serverTimestamp(),
                });
            } else {
                await setDoc(userRef, payload, { merge: true });
            }
        } catch (err) {
            console.error('Failed to sync phone user record:', err);
        }
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg('');
        if (!confirmationResult) {
            const msg = 'Session expired. Please request a new OTP.';
            setErrorMsg(msg);
            toast.error(msg);
            setStep('phone');
            return;
        }

        const cleanedOtp = otpCode.replace(/\D/g, '');
        if (cleanedOtp.length !== 6) {
            const msg = 'Please enter the 6-digit OTP.';
            setErrorMsg(msg);
            toast.error(msg);
            return;
        }

        setLoading(true);
        try {
            const credential = await confirmationResult.confirm(cleanedOtp);
            await syncCustomerRecord(credential.user, customerName);
            toast.success('Phone number verified!');
            if (onSuccess) {
                await onSuccess(credential.user);
            }
        } catch (error) {
            console.error('OTP verify error:', error);
            const msg = mapPhoneAuthError(error);
            setErrorMsg(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div
            style={{
                width: '100%',
                textAlign: 'left',
                padding: compact ? '0.9rem' : '1.1rem',
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
            }}
        >
            <div ref={recaptchaContainerRef} />

            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '0.75rem',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Phone size={16} color="#004D40" />
                    <span style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0f172a' }}>
                        {step === 'phone' ? 'Sign in with Mobile OTP' : 'Enter 6-Digit OTP'}
                    </span>
                </div>
                <span
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        fontSize: '0.7rem',
                        color: '#047857',
                        fontWeight: 600,
                    }}
                >
                    <ShieldCheck size={13} />
                    reCAPTCHA Protected
                </span>
            </div>

            {errorMsg && (
                <div
                    role="alert"
                    style={{
                        marginBottom: '0.65rem',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        backgroundColor: '#fef2f2',
                        border: '1px solid #fecaca',
                        color: '#b91c1c',
                        fontSize: '0.82rem',
                        lineHeight: 1.4,
                    }}
                >
                    {errorMsg}
                </div>
            )}

            {step === 'phone' ? (
                <form onSubmit={handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            border: '1px solid #cbd5e1',
                            borderRadius: '8px',
                            backgroundColor: '#ffffff',
                            overflow: 'hidden',
                        }}
                    >
                        <span
                            style={{
                                padding: '0.68rem 0.75rem',
                                backgroundColor: '#f1f5f9',
                                borderRight: '1px solid #e2e8f0',
                                fontWeight: 600,
                                fontSize: '0.92rem',
                                color: '#334155',
                                userSelect: 'none',
                            }}
                        >
                            +91
                        </span>
                        <input
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel-national"
                            placeholder="Enter 10-digit mobile number"
                            value={phoneDigits}
                            onChange={(e) => setPhoneDigits(normalizeIndianPhone(e.target.value))}
                            disabled={loading}
                            maxLength={12}
                            style={{
                                flex: 1,
                                border: 'none',
                                outline: 'none',
                                padding: '0.68rem 0.75rem',
                                fontSize: '0.95rem',
                                color: '#0f172a',
                                backgroundColor: 'transparent',
                            }}
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={loading || normalizeIndianPhone(phoneDigits).length !== 10}
                        style={{
                            width: '100%',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.45rem',
                            padding: '0.72rem 1rem',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor:
                                loading || normalizeIndianPhone(phoneDigits).length !== 10
                                    ? '#94a3b8'
                                    : '#004D40',
                            color: '#ffffff',
                            fontWeight: 600,
                            fontSize: '0.92rem',
                            cursor:
                                loading || normalizeIndianPhone(phoneDigits).length !== 10
                                    ? 'not-allowed'
                                    : 'pointer',
                            transition: 'background-color 0.2s',
                        }}
                    >
                        <span>{loading ? 'Verifying & Sending OTP...' : ctaLabel}</span>
                        {!loading && <ArrowRight size={16} />}
                    </button>
                </form>
            ) : (
                <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                        Code sent to <strong>+91 {normalizeIndianPhone(phoneDigits)}</strong>
                    </div>

                    <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="Enter 6-digit OTP"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        disabled={loading}
                        maxLength={6}
                        style={{
                            width: '100%',
                            border: '1px solid #cbd5e1',
                            borderRadius: '8px',
                            padding: '0.68rem 0.85rem',
                            fontSize: '1.05rem',
                            letterSpacing: '0.28em',
                            fontWeight: 700,
                            textAlign: 'center',
                            backgroundColor: '#ffffff',
                            color: '#0f172a',
                            outline: 'none',
                        }}
                    />

                    <input
                        type="text"
                        autoComplete="name"
                        placeholder="Your full name (optional)"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        disabled={loading}
                        style={{
                            width: '100%',
                            border: '1px solid #cbd5e1',
                            borderRadius: '8px',
                            padding: '0.58rem 0.75rem',
                            fontSize: '0.88rem',
                            backgroundColor: '#ffffff',
                            color: '#0f172a',
                            outline: 'none',
                        }}
                    />

                    <button
                        type="submit"
                        disabled={loading || otpCode.replace(/\D/g, '').length !== 6}
                        style={{
                            width: '100%',
                            padding: '0.72rem 1rem',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor:
                                loading || otpCode.replace(/\D/g, '').length !== 6 ? '#94a3b8' : '#004D40',
                            color: '#ffffff',
                            fontWeight: 600,
                            fontSize: '0.92rem',
                            cursor:
                                loading || otpCode.replace(/\D/g, '').length !== 6
                                    ? 'not-allowed'
                                    : 'pointer',
                        }}
                    >
                        {sendingResend ? 'Resending OTP...' : loading ? 'Verifying OTP...' : 'Verify OTP & Continue'}
                    </button>

                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            fontSize: '0.8rem',
                            marginTop: '0.15rem',
                        }}
                    >
                        <button
                            type="button"
                            disabled={loading}
                            onClick={() => {
                                clearVerifier();
                                setStep('phone');
                                setOtpCode('');
                                setErrorMsg('');
                                setConfirmationResult(null);
                            }}
                            style={{
                                background: 'none',
                                border: 'none',
                                color: '#64748b',
                                cursor: 'pointer',
                                textDecoration: 'underline',
                                padding: 0,
                            }}
                        >
                            Change Number
                        </button>

                        <button
                            type="button"
                            disabled={loading || resendSeconds > 0}
                            onClick={() => handleSendOtp(undefined, true)}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                background: 'none',
                                border: 'none',
                                color: loading || resendSeconds > 0 ? '#94a3b8' : '#004D40',
                                fontWeight: 600,
                                cursor: loading || resendSeconds > 0 ? 'not-allowed' : 'pointer',
                                padding: 0,
                            }}
                        >
                            <RotateCcw size={12} />
                            {sendingResend
                                ? 'Resending...'
                                : resendSeconds > 0
                                ? `Resend in ${resendSeconds}s`
                                : 'Resend OTP'}
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}
