"use client";

import React, { useEffect, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { onAuthStateChanged, signInWithPopup, User } from 'firebase/auth';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import { auth, db, googleProvider } from '@/lib/firebase';
import { syncUnifiedCustomerAccount } from '@/lib/customerSync';
import { useCart } from '@/contexts/CartContext';
import { useMagicCheckout } from '@/hooks/useMagicCheckout';
import { useStoreSettings } from '@/hooks/useStoreSettings';
import { useNotification } from '@/contexts/NotificationContext';
import RazorpayMagicCheckoutWidget from '@/components/ui/RazorpayMagicCheckoutWidget/RazorpayMagicCheckoutWidget';
import InfluencerCouponPanel, { AppliedInfluencerCoupon } from './InfluencerCouponPanel';
import LegacyCheckoutForm from './LegacyCheckoutForm';
import PhoneOtpAuth from '@/components/auth/PhoneOtpAuth';
import {
    ShoppingBag,
    ShieldCheck,
    Truck,
    ArrowLeft,
    CheckCircle2,
    Lock,
    Zap,
    Loader2,
    LogIn
} from 'lucide-react';
import styles from './magicCheckoutPage.module.css';

function CheckoutContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const isCodParam = searchParams.get('method') === 'cod';
    const codeParam = (searchParams.get('code') || '').trim().toUpperCase();
    const [influencerCoupon, setInfluencerCoupon] = useState<AppliedInfluencerCoupon | null>(null);

    const { cartItems, cartTotal } = useCart();
    const { openMagicCheckout, isLoading } = useMagicCheckout();
    const { settings: storeSettings, loading: settingsLoading } = useStoreSettings();
    const { showNotification } = useNotification();
    const autoTriggeredRef = useRef(false);

    const [authUser, setAuthUser] = useState<User | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const [signingIn, setSigningIn] = useState(false);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, (u) => {
            setAuthUser(u);
            setAuthChecked(true);
        });
        return () => unsub();
    }, []);

    // Auto-trigger Razorpay Magic Checkout popup ONLY when NOT in Full 100% COD mode
    useEffect(() => {
        if (settingsLoading) return;
        if (storeSettings.codMode === 'full') return;

        // Skip the Razorpay auto-popup when arriving with an influencer code link
        if (!autoTriggeredRef.current && cartItems.length > 0 && !codeParam) {
            autoTriggeredRef.current = true;
            // Short timeout ensures DOM and scripts are fully initialized
            const timer = setTimeout(() => {
                openMagicCheckout({ isCod: isCodParam && storeSettings.codMode === 'partial' });
            }, 300);
            return () => clearTimeout(timer);
        }
    }, [settingsLoading, storeSettings.codMode, cartItems, isCodParam, openMagicCheckout, codeParam]);

    const handleLoginForFullCod = async () => {
        if (!auth || !googleProvider) {
            router.push('/login?redirect=/checkout');
            return;
        }
        setSigningIn(true);
        try {
            const result = await signInWithPopup(auth, googleProvider);
            const user = result.user;
            if (user.email) {
                const synced = await syncUnifiedCustomerAccount(user, {
                    fallbackName: user.displayName || 'Customer',
                    emailHint: user.email,
                });
                if (!synced?.success) {
                    await setDoc(doc(db, 'customers', user.uid), {
                        name: user.displayName || 'Customer',
                        email: user.email.toLowerCase(),
                        photoURL: user.photoURL,
                        joinedDate: Timestamp.now(),
                    }, { merge: true });
                }
                showNotification('Signed in! Please enter your delivery details below.', 'success', {
                    title: 'Login Successful',
                });
            }
        } catch (err: any) {
            if (err?.code === 'auth/popup-blocked') {
                router.push('/login?redirect=/checkout');
            } else if (err?.code !== 'auth/popup-closed-by-user') {
                showNotification(err?.message || 'Sign-in failed. Please try again.', 'error', {
                    title: 'Login Error',
                });
            }
        } finally {
            setSigningIn(false);
        }
    };

    if (settingsLoading) {
        return (
            <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Loader2 className="animate-spin" size={32} color="#2563eb" />
            </div>
        );
    }

    if (cartItems.length === 0) {
        return (
            <div className={styles.pageWrapper}>
                <div className={styles.emptyState}>
                    <ShoppingBag className={styles.emptyIcon} size={56} />
                    <h1 className={styles.emptyTitle}>Your Cart is Empty</h1>
                    <p className={styles.emptySubtitle}>
                        Add delicious Karnataka snacks & sweets to your cart before proceeding to checkout.
                    </p>
                    <Link href="/shop" className={styles.shopButton}>
                        Explore Our Snacks
                    </Link>
                </div>
            </div>
        );
    }

    // ── Mode: Full 100% COD when user selects COD (?method=cod) ──
    if (storeSettings.codMode === 'full' && isCodParam) {
        if (!authChecked) {
            return (
                <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Loader2 className="animate-spin" size={32} color="#0d9488" />
                </div>
            );
        }

        if (!authUser) {
            return (
                <div className={styles.pageWrapper}>
                    <div className={styles.container} style={{ maxWidth: '540px', margin: '2rem auto' }}>
                        <div className={styles.card} style={{ padding: '2.25rem', textAlign: 'center' }}>
                            <div style={{
                                width: '64px',
                                height: '64px',
                                borderRadius: '50%',
                                backgroundColor: '#fffbeb',
                                border: '2px solid #fcd34d',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                margin: '0 auto 1.25rem',
                                color: '#b45309',
                            }}>
                                <LogIn size={30} />
                            </div>
                            <h1 style={{ margin: '0 0 0.6rem', fontSize: '1.5rem', fontWeight: 800, color: '#0f172a' }}>
                                Login Required to Place COD Order
                            </h1>
                            <p style={{ margin: '0 0 1.25rem', fontSize: '0.95rem', color: '#475569', lineHeight: 1.55 }}>
                                Please verify your mobile number via OTP or sign in with Google to confirm your identity, enter your full delivery details, and place your <strong>100% Cash on Delivery</strong> order ({cartItems.length} {cartItems.length === 1 ? 'item' : 'items'} • ₹{cartTotal.toFixed(2)}).
                            </p>

                            <div style={{ marginBottom: '1rem' }}>
                                <PhoneOtpAuth
                                    compact
                                    ctaLabel="Send OTP & Continue"
                                    onSuccess={(loggedInUser) => {
                                        setAuthUser(loggedInUser);
                                    }}
                                />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '0.85rem 0' }}>
                                <div style={{ flex: 1, height: '1px', backgroundColor: '#e2e8f0' }} />
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8', letterSpacing: '0.06em' }}>OR</span>
                                <div style={{ flex: 1, height: '1px', backgroundColor: '#e2e8f0' }} />
                            </div>

                            <button
                                type="button"
                                onClick={handleLoginForFullCod}
                                disabled={signingIn}
                                style={{
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.75rem',
                                    padding: '0.9rem 1.25rem',
                                    backgroundColor: '#0f172a',
                                    color: '#ffffff',
                                    border: 'none',
                                    borderRadius: '10px',
                                    fontSize: '0.95rem',
                                    fontWeight: 700,
                                    cursor: signingIn ? 'not-allowed' : 'pointer',
                                    opacity: signingIn ? 0.75 : 1,
                                    marginBottom: '0.85rem',
                                }}
                            >
                                {signingIn ? (
                                    <><Loader2 className="animate-spin" size={18} /> Signing in...</>
                                ) : (
                                    <>
                                        <svg width="18" height="18" viewBox="0 0 24 24">
                                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.27.81-.57z" />
                                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                                            <path fill="none" d="M1 1h22v22H1z" />
                                        </svg>
                                        <span>Continue with Google to Checkout</span>
                                    </>
                                )}
                            </button>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
                                <Link href="/shop" style={{ fontSize: '0.85rem', color: '#64748b', textDecoration: 'none', fontWeight: 600 }}>
                                    ← Back to Shop
                                </Link>
                                <Link href="/login?redirect=/checkout?method=cod" style={{ fontSize: '0.85rem', color: '#2563eb', textDecoration: 'underline', fontWeight: 600 }}>
                                    Open Login Page
                                </Link>
                            </div>
                        </div>
                    </div>
                </div>
            );
        }

        return <LegacyCheckoutForm fullCodOnly={true} />;
    }

    return (
        <div className={styles.pageWrapper}>
            <div className={styles.container}>
                {/* Header Banner */}
                <div className={styles.headerBanner}>
                    <div className={styles.badge}>
                        <Zap size={14} />
                        Razorpay 1-Click Magic Checkout
                    </div>
                    <h1 className={styles.title}>Fast & Secure Checkout</h1>
                    <p className={styles.subtitle}>
                        Enter your mobile number and delivery address directly inside the Razorpay modal. Choose UPI, Cards, NetBanking, or Cash on Delivery.
                    </p>
                </div>

                {/* 2-Column Grid: Order Summary & Magic Checkout Trigger */}
                <div className={styles.checkoutGrid}>
                    {/* Left: Cart Items & Order Summary */}
                    <div className={styles.card}>
                        <div className={styles.cardHeader}>
                            <h2 className={styles.cardTitle}>
                                <ShoppingBag size={20} color="#2563eb" />
                                Order Items
                            </h2>
                            <span className={styles.itemsCountBadge}>
                                {cartItems.length} {cartItems.length === 1 ? 'item' : 'items'}
                            </span>
                        </div>

                        <div className={styles.itemsList}>
                            {cartItems.map((item) => {
                                const isCustomMix = item.category === 'Custom Mix' || item.name.startsWith('Custom Mix (');
                                const isCombo = item.category === 'Combos' && !isCustomMix;
                                const itemTotal = isCustomMix ? item.price : (item.price / (item.baseWeight || 100)) * item.quantity;
                                const weightText = isCombo
                                    ? `${item.quantity} ${item.quantity === 1 ? 'unit' : 'units'}`
                                    : `${item.quantity}g`;

                                return (
                                    <div key={item.id} className={styles.itemRow}>
                                        <img
                                            src={item.imageURL || '/Logo Munch Tokri.png'}
                                            alt={item.name}
                                            className={styles.itemImage}
                                        />
                                        <div className={styles.itemInfo}>
                                            <h3 className={styles.itemName}>
                                                {isCustomMix ? 'Custom Mix' : item.name}
                                            </h3>
                                            {isCustomMix && item.products && (
                                                <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>
                                                    {item.products.map(p => `${p.name} (${p.grams}g)`).join(', ')}
                                                </div>
                                            )}
                                            <div className={styles.itemMeta}>
                                                <span>Qty: {weightText}</span>
                                                {item.variant && !isCustomMix && <span>• {item.variant}</span>}
                                            </div>
                                        </div>
                                        <div className={styles.itemPrice}>
                                            ₹{itemTotal.toFixed(2)}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <div className={styles.summarySection}>
                            <div className={styles.summaryRow}>
                                <span>Subtotal</span>
                                <span>₹{cartTotal.toFixed(2)}</span>
                            </div>
                            {influencerCoupon && (
                                <div className={styles.summaryRow} style={{ color: '#a21caf' }}>
                                    <span>Coupon ({influencerCoupon.code})</span>
                                    <span>- ₹{cartTotal.toFixed(2)}</span>
                                </div>
                            )}
                            <div className={styles.summaryRow}>
                                <span>Delivery</span>
                                <span className={styles.freeShippingTag}>
                                    {influencerCoupon ? 'FREE SHIPPING' : 'Calculated in Razorpay'}
                                </span>
                            </div>
                            <div className={styles.summaryTotalRow}>
                                <span>Total Amount</span>
                                <span>₹{(influencerCoupon ? 0 : cartTotal).toFixed(2)}</span>
                            </div>
                        </div>

                        <Link href="/shop" className={styles.returnLink}>
                            <ArrowLeft size={16} /> Continue Shopping
                        </Link>
                    </div>

                    {/* Right: Razorpay Magic Checkout Launcher & Buyer Protection */}
                    <div className={styles.ctaCard}>
                        {/* 1-Click Razorpay Magic Checkout Widget with Buyer Protection */}
                        <div className={styles.card}>
                            {!influencerCoupon && (<>
                            <RazorpayMagicCheckoutWidget
                                onBuyNow={() => openMagicCheckout({ isCod: false })}
                                buttonText="Pay Online (Full Amount)"
                                loading={isLoading}
                                showProtectionBar={false}
                            />

                            {storeSettings.codMode === 'full' && (
                            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #e2e8f0', textAlign: 'left' }}>
                                <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem', color: '#64748b', textAlign: 'center' }}>
                                    Prefer Cash on Delivery?
                                </p>
                                {(() => {
                                    const isFreeShip = !storeSettings.enableFlatRateShipping || cartTotal >= storeSettings.freeShippingThreshold;
                                    const shipFee = isFreeShip ? 0 : storeSettings.shippingRate;
                                    const codExtra = storeSettings.codPrice || 0;
                                    const effectiveCodTotal = cartTotal + shipFee + codExtra;
                                    return (
                                        <>
                                            <div style={{
                                                margin: '0 0 0.6rem 0',
                                                padding: '0.65rem 0.85rem',
                                                backgroundColor: '#fffbeb',
                                                border: '1px dashed #f59e0b',
                                                borderRadius: '8px',
                                                fontSize: '0.82rem',
                                                color: '#92400e',
                                            }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: '0.25rem' }}>
                                                    <span>📦 Cash on Delivery (100% COD)</span>
                                                    <span>Total: ₹{effectiveCodTotal.toFixed(2)}</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b45309', fontWeight: 600 }}>
                                                    <span>• Pay Online Now:</span>
                                                    <span>₹0.00</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#78350f', fontWeight: 600 }}>
                                                    <span>• Payable on Delivery (100%):</span>
                                                    <span>₹{effectiveCodTotal.toFixed(2)}</span>
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => router.push('/checkout?method=cod')}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '0.5rem',
                                                    width: '100%',
                                                    padding: '0.85rem 1rem',
                                                    backgroundColor: '#ffffff',
                                                    border: '2px solid #ef4444',
                                                    borderRadius: '8px',
                                                    color: '#ef4444',
                                                    fontWeight: 700,
                                                    fontSize: '0.9rem',
                                                    cursor: 'pointer',
                                                    boxSizing: 'border-box',
                                                    transition: 'all 0.2s ease',
                                                }}
                                            >
                                                <Truck size={18} />
                                                Cash on Delivery (100% COD — ₹{effectiveCodTotal.toFixed(2)})
                                            </button>
                                        </>
                                    );
                                })()}
                            </div>
                            )}

                            {storeSettings.codMode === 'partial' && (
                            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #e2e8f0', textAlign: 'left' }}>
                                <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem', color: '#64748b', textAlign: 'center' }}>
                                    Prefer Cash on Delivery?
                                </p>
                                {(() => {
                                    const isFreeShip = !storeSettings.enableFlatRateShipping || cartTotal >= storeSettings.freeShippingThreshold;
                                    const shipFee = isFreeShip ? 0 : storeSettings.shippingRate;
                                    const codExtra = storeSettings.codPrice || 0;
                                    const effectiveCodTotal = cartTotal + shipFee + codExtra;
                                    const codAdvance = Math.max(1, Math.round(effectiveCodTotal * 0.20 * 100) / 100);
                                    const codBalance = Math.max(0, Math.round((effectiveCodTotal - codAdvance) * 100) / 100);
                                    return (
                                        <>
                                            <div style={{
                                                margin: '0 0 0.6rem 0',
                                                padding: '0.65rem 0.85rem',
                                                backgroundColor: '#fff7ed',
                                                border: '1px dashed #fb923c',
                                                borderRadius: '8px',
                                                fontSize: '0.82rem',
                                                color: '#9a3412',
                                            }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginBottom: '0.25rem' }}>
                                                    <span>📦 COD Pricing Breakdown</span>
                                                    <span>Total: ₹{effectiveCodTotal.toFixed(2)}</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#ea580c', fontWeight: 600 }}>
                                                    <span>• 20% Advance Online:</span>
                                                    <span>₹{codAdvance.toFixed(2)}</span>
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#7c2d12', fontWeight: 600 }}>
                                                    <span>• 80% Cash on Delivery:</span>
                                                    <span>₹{codBalance.toFixed(2)}</span>
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => openMagicCheckout({ isCod: true })}
                                                disabled={isLoading}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '0.5rem',
                                                    width: '100%',
                                                    padding: '0.85rem 1rem',
                                                    backgroundColor: '#ffffff',
                                                    border: '2px solid #ef4444',
                                                    borderRadius: '8px',
                                                    color: '#ef4444',
                                                    fontWeight: 700,
                                                    fontSize: '0.9rem',
                                                    cursor: isLoading ? 'not-allowed' : 'pointer',
                                                    boxSizing: 'border-box',
                                                    transition: 'all 0.2s ease',
                                                }}
                                            >
                                                <Truck size={18} />
                                                Cash on Delivery (Pay ₹{codAdvance.toFixed(2)} Advance)
                                            </button>
                                        </>
                                    );
                                })()}
                            </div>
                            )}

                            </>)}

                            <InfluencerCouponPanel applied={influencerCoupon} onApplied={setInfluencerCoupon} initialCode={codeParam || undefined} />

                            <div className={styles.trustList}>
                                <div className={styles.trustItem}>
                                    <CheckCircle2 className={styles.trustIcon} size={18} />
                                    <span>Instant checkout with saved addresses via OTP</span>
                                </div>
                                <div className={styles.trustItem}>
                                    <CheckCircle2 className={styles.trustIcon} size={18} />
                                    <span>UPI (Google Pay, PhonePe, Paytm), Cards & NetBanking</span>
                                </div>
                                {(storeSettings.codMode === 'partial' || storeSettings.codMode === 'full') && (
                                    <div className={styles.trustItem}>
                                        <CheckCircle2 className={styles.trustIcon} size={18} />
                                        <span>Cash on Delivery (COD) supported</span>
                                    </div>
                                )}
                                <div className={styles.trustItem}>
                                    <Lock className={styles.trustIcon} size={18} />
                                    <span>256-bit bank-grade encryption & Razorpay Buyer Protection</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function CheckoutPage() {
    return (
        <Suspense fallback={
            <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Loader2 className="animate-spin" size={32} color="#2563eb" />
            </div>
        }>
            <CheckoutContent />
        </Suspense>
    );
}
