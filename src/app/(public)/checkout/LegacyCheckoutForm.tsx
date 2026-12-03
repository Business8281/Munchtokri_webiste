"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '@/lib/firebase';
import { doc, getDoc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { useOrders, useMembership, useCustomer, updateCustomerProfile } from '@/hooks/useFirestore';
import { useCart } from '@/contexts/CartContext';
import {
    Trash2, Plus, Minus, Zap, ShoppingBag, Truck, IndianRupee,
    Star, Coins, ShieldCheck, Loader2, Sparkles, ArrowRight,
    Pencil, Calendar, CheckCircle2, Tag
} from 'lucide-react';
import { useNotification } from '@/contexts/NotificationContext';
import {
    SHIPPING_FREE_THRESHOLD,
    SHIPPING_RATE,
    TAX_RATE,
    getShippingCost,
    getTax,
    getOrderTotal,
} from '@/lib/constants';
import { tracker } from '@/lib/analytics/tracker';
import { verifyRecaptcha } from '@/lib/recaptcha';
import { normalizeIndianPhone10 } from '@/lib/phone';
import styles from './checkout.module.css';

const loadScript = (src: string): Promise<boolean> =>
    new Promise((resolve) => {
        if (document.querySelector(`script[src="${src}"]`)) {
            resolve(true);
            return;
        }
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
    });

export default function LegacyCheckoutForm({ fullCodOnly = false }: { fullCodOnly?: boolean }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const isCodParam = fullCodOnly || searchParams?.get('method') === 'cod';
    const [step, setStep] = useState(1);
    const [userId, setUserId] = useState<string | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const { addOrder } = useOrders();
    const { cartItems, cartTotal, clearCart, removeFromCart, updateQuantity } = useCart();
    const { showNotification } = useNotification();

    // Promo code state
    const [promoCode, setPromoCode] = useState('');
    const [promoError, setPromoError] = useState('');
    const [appliedCoupon, setAppliedCoupon] = useState<any | null>(null);
    const [discount, setDiscount] = useState(0);

    const [formData, setFormData] = useState({
        fullName: '',
        email: '',
        mobile: '',
        pincode: '',
        address: '',
        city: '',
        state: 'Karnataka',
        paymentMethod: isCodParam ? 'Cash on Delivery (COD)' : 'UPI / QR',
    });

    const isCod = fullCodOnly || formData.paymentMethod === 'Cash on Delivery (COD)';
    const totalSteps = 2;
    const stepNames = useMemo(() => fullCodOnly
        ? ['Shipping & Delivery', 'Review & Confirm COD']
        : isCod
            ? ['Shipping & Delivery', 'Review & Pay 20%']
            : ['Shipping & Delivery', 'Review & Payment'],
    [fullCodOnly, isCod]);

    // Estimated delivery calculation (3-5 business days)
    const deliveryEstimate = useMemo(() => {
        const today = new Date();
        const addDays = (d: Date, days: number) => {
            const copy = new Date(d);
            copy.setDate(copy.getDate() + days);
            return copy;
        };
        const minDate = addDays(today, 3);
        const maxDate = addDays(today, 5);

        const options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
        return {
            minFormatted: minDate.toLocaleDateString('en-IN', options),
            maxFormatted: maxDate.toLocaleDateString('en-IN', options),
            text: `Estimated 3–5 Business Days (${minDate.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })} – ${maxDate.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })})`,
        };
    }, []);

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formError, setFormError] = useState('');
    const stepRef = React.useRef(step);
    const isOrderPlacedRef = React.useRef(false);

    useEffect(() => {
        stepRef.current = step;
    }, [step]);

    useEffect(() => {
        tracker.track('checkout_start', {
            step: 1,
            stepName: stepNames[0],
            cartTotal,
            itemCount: cartItems.length
        });

        return () => {
            if (!isOrderPlacedRef.current) {
                const s = stepRef.current;
                tracker.track('checkout_abandon', {
                    lastStep: s,
                    stepName: stepNames[s - 1] || 'Unknown',
                    cartTotal,
                    itemCount: cartItems.length,
                    reasonSignal: 'User left checkout flow'
                });
            }
        };
    }, [stepNames]);

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            if (currentUser) {
                setUserId(currentUser.uid);
                const normalizedPhone = currentUser.phoneNumber
                    ? currentUser.phoneNumber.replace(/^\+91/, '').replace(/\D/g, '').slice(-10)
                    : '';
                setFormData(prev => ({
                    ...prev,
                    fullName: prev.fullName || currentUser.displayName || '',
                    email: prev.email || currentUser.email || '',
                    mobile: prev.mobile || normalizedPhone,
                }));
            } else {
                setUserId(null);
            }
            setAuthChecked(true);
        });
        return () => unsubscribe();
    }, []);

    const handleInputChange = (
        e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
    ) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        if (formError) setFormError('');
    };

    const validateShippingForm = (): string => {
        if (!formData.fullName.trim()) return 'Full Name is required';
        if (formData.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim()))
            return 'Please enter a valid email address';
        if (!formData.mobile.trim()) return 'Mobile Number is required for delivery & tracking updates';
        if (formData.mobile.replace(/\D/g, '').length < 10)
            return 'Please enter a valid 10-digit mobile number';
        if (!formData.pincode.trim()) return 'Pincode is required';
        if (!/^\d{6}$/.test(formData.pincode.trim()))
            return 'Please enter a valid 6-digit pincode';
        if (!formData.address.trim()) return 'Street Address is required';
        if (!formData.city.trim()) return 'City is required';
        if (fullCodOnly && !formData.state.trim()) return 'State is required';
        return '';
    };

    // Membership & Loyalty states
    const { membership, loading: membershipLoading } = useMembership(userId);
    const [membershipConfig, setMembershipConfig] = useState<any>(null);
    const [membershipDiscount, setMembershipDiscount] = useState(0);
    const [membershipDiscountPct, setMembershipDiscountPct] = useState(0);
    const [earnedPoints, setEarnedPoints] = useState(0);
    const { customer: customerData } = useCustomer(userId);
    const [pointsToRedeem, setPointsToRedeem] = useState(0);
    const [redeemDiscount, setRedeemDiscount] = useState(0);
    const [storeSettings, setStoreSettings] = useState<any>(null);

    // Address Book states
    const [useManualAddress, setUseManualAddress] = useState(false);
    const [saveAddressToBook, setSaveAddressToBook] = useState(true);

    // Available coupons from Firestore
    const [availableCoupons, setAvailableCoupons] = useState<any[]>([]);

    useEffect(() => {
        const q = query(collection(db, 'coupons'), where('status', '==', 'active'));
        const unsub = onSnapshot(q, (snapshot) => {
            const now = new Date();
            const list = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }))
                .filter((c: any) => {
                    if (c.status !== 'active') return false;
                    if (c.isInfluencer) return false;
                    if (c.expiryDate) {
                        const exp = c.expiryDate.toDate ? c.expiryDate.toDate() : new Date(c.expiryDate);
                        if (now > exp) return false;
                    }
                    if (c.maxUses && (c.usedCount || 0) >= c.maxUses) return false;
                    return true;
                });
            setAvailableCoupons(list);
        }, (err) => {
            console.error("Coupons fetch error:", err);
        });
        return () => unsub();
    }, []);

    // Prefill checkout fields from unified Firestore customer profile (across Phone / Google / Magic Checkout)
    useEffect(() => {
        if (!customerData) return;
        const profPhone = normalizeIndianPhone10(
            customerData.normalizedPhone || customerData.phone || customerData.phoneNumber
        );
        setFormData(prev => ({
            ...prev,
            fullName: prev.fullName || (customerData.name && customerData.name !== 'Customer' ? customerData.name : ''),
            email: prev.email || customerData.email || '',
            mobile: prev.mobile || profPhone,
            address: prev.address || customerData.address || '',
            city: prev.city || customerData.city || '',
            state: prev.state || customerData.state || 'Karnataka',
            pincode: prev.pincode || customerData.pincode || '',
        }));
    }, [customerData]);

    // Auto-save address helper
    const autoSaveAddress = useCallback(async () => {
        if (!formData.address.trim() || !formData.pincode.trim()) return;

        // Save locally for guest/returning customer prefill
        try {
            if (typeof window !== 'undefined') {
                localStorage.setItem('munch_saved_address', JSON.stringify({
                    fullName: formData.fullName,
                    email: formData.email,
                    mobile: formData.mobile,
                    address: formData.address,
                    city: formData.city,
                    state: formData.state,
                    pincode: formData.pincode,
                }));
            }
        } catch (_) {}

        // Save to user's address book in Firestore if logged in
        if (userId) {
            try {
                const existing = customerData?.addresses || [];
                const isDuplicate = existing.some(
                    a => a.address.trim().toLowerCase() === formData.address.trim().toLowerCase() &&
                         a.pincode.trim() === formData.pincode.trim()
                );
                if (!isDuplicate) {
                    const newAddress = {
                        id: Date.now().toString(),
                        label: existing.length === 0 ? 'Home' : 'Address ' + (existing.length + 1),
                        fullName: formData.fullName,
                        mobile: formData.mobile,
                        address: formData.address,
                        city: formData.city,
                        state: formData.state,
                        pincode: formData.pincode,
                        isDefault: existing.length === 0,
                    };
                    await updateCustomerProfile(userId, { addresses: [...existing, newAddress] });
                }
            } catch (err) {
                console.error("Auto-save address error:", err);
            }
        }
    }, [formData, userId, customerData?.addresses]);

    // Restore saved address from localStorage if form fields are empty
    useEffect(() => {
        try {
            if (typeof window !== 'undefined') {
                const saved = localStorage.getItem('munch_saved_address');
                if (saved) {
                    const parsed = JSON.parse(saved);
                    setFormData(prev => ({
                        ...prev,
                        fullName: prev.fullName || parsed.fullName || '',
                        email: prev.email || parsed.email || '',
                        mobile: prev.mobile || parsed.mobile || '',
                        address: prev.address || parsed.address || '',
                        city: prev.city || parsed.city || '',
                        state: prev.state || parsed.state || 'Karnataka',
                        pincode: prev.pincode || parsed.pincode || '',
                    }));
                }
            }
        } catch (_) {}
    }, []);

    // Fetch live config from Firestore settings (Real-time)
    useEffect(() => {
        const unsubMembership = onSnapshot(doc(db, 'settings', 'membership'), (snap) => {
            if (snap.exists()) setMembershipConfig(snap.data());
        });

        const unsubStore = onSnapshot(doc(db, 'settings', 'store'), (snap) => {
            if (snap.exists()) setStoreSettings(snap.data());
        });

        return () => {
            unsubMembership();
            unsubStore();
        };
    }, []);

    // Ensure payment method matches store COD configuration
    useEffect(() => {
        if (fullCodOnly) {
            if (formData.paymentMethod !== 'Cash on Delivery (COD)') {
                setFormData(prev => ({ ...prev, paymentMethod: 'Cash on Delivery (COD)' }));
            }
            return;
        }
        if (storeSettings?.enableCOD === false && formData.paymentMethod === 'Cash on Delivery (COD)') {
            setFormData(prev => ({ ...prev, paymentMethod: 'UPI / QR' }));
        }
    }, [fullCodOnly, storeSettings, formData.paymentMethod]);

    const handleNextStep = () => {
        if (cartItems.length === 0) {
            showNotification('Please add items to your cart.', 'error', { title: 'Empty Cart' });
            router.push('/shop');
            return;
        }
        if (step === 1) {
            const error = validateShippingForm();
            if (error) {
                setFormError(error);
                tracker.track('checkout_step', {
                    step: 1,
                    stepName: stepNames[0],
                    hasValidationError: true,
                    validationError: error
                });
                return;
            }
            // Automatically save address to Address Book
            autoSaveAddress();
        }
        if (step < totalSteps) {
            const nextStep = step + 1;
            tracker.track('checkout_step', {
                step: nextStep,
                stepName: stepNames[nextStep - 1],
                cartTotal: effectiveSubtotal,
                itemCount: cartItems.length,
                paymentMethod: formData.paymentMethod
            });
            setStep(nextStep);
            if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        }
    };

    // ── Wholesale & Tiered Logic ──
    const [effectiveSubtotal, setEffectiveSubtotal] = useState(cartTotal);
    const [isWholesaleActive, setIsWholesaleActive] = useState(false);

    // 1. Calculate REAL Weight (Grams) - Defined here for use in both logic and UI
    const totalGrams = useMemo(() => {
        return cartItems.reduce((acc, item) => {
            const cat = item.category?.toLowerCase();
            const isCombo = cat === 'combos' || cat === 'combo';
            const isCustomMix = cat === 'custom mix' || item.category === 'Custom Mix';

            if (isCombo && !isCustomMix) {
                // Combos use quantity * baseWeight (e.g. 2 Units * 1kg)
                // If baseWeight is 1, it means it's unit-based but weight is not set, 
                // we should try to sum the products if they exist
                let unitWeight = Number((item as any).grams) || Number((item as any).variantGrams) || Number(item.baseWeight) || 0;
                if (unitWeight <= 1 && item.products) {
                    unitWeight = item.products.reduce((s: number, p: any) => s + (p.grams || 0), 0);
                }
                if (unitWeight === 0) unitWeight = 1000; // Default to 1kg if unknown combo weight

                return acc + unitWeight * item.quantity;
            } else {
                // Flexible products and Custom Mix use quantity DIRECTLY as grams
                return acc + Number(item.quantity);
            }
        }, 0);
    }, [cartItems]);

    useEffect(() => {
        // ── Wholesale & Tiered Logic (Member-Only) ──
        const wc = membershipConfig?.wholesale || { thresholdKg: 10, pricePerKg: 350, packagingFeePer250g: 15 };

        const totalKg = totalGrams / 1000;
        const threshold = Number(wc.thresholdKg) || 10;

        // 2. Only trigger if ABOVE threshold AND threshold is valid (> 0) AND user is Member
        if (membership && threshold > 0 && totalKg >= threshold) {
            // Wholesale Math: (Total Weight in KG * Rate) + (Packaging Fee per units)
            const wholesaleRate = Number(wc.pricePerKg) || 350;
            const packagingFeeRate = Number(wc.packagingFeePer250g) || 15;
            const pkgBase = Number(membershipConfig.packagingBaseGrams) || 250;

            const rawPrice = totalKg * wholesaleRate;
            const pkgTotal = (totalGrams / pkgBase) * packagingFeeRate;

            setEffectiveSubtotal(rawPrice + pkgTotal);
            setIsWholesaleActive(true);
        } else {
            // Retail Mode: Normal cart total
            setEffectiveSubtotal(cartTotal);
            setIsWholesaleActive(false);
        }
    }, [cartItems, cartTotal, membershipConfig, membership, totalGrams]);

    // Calculate dynamic tiered membership discount & loyalty points
    useEffect(() => {
        // Reset if not member or config missing
        if (!membership || !membershipConfig) {
            setMembershipDiscount(0);
            setEarnedPoints(0);
            return;
        }

        // 1. Tiered Discounts (Member-only)
        const tiers = membershipConfig.discountTiers || [];
        // Find highest matching tier (sorted by threshold desc)
        const sortedTiers = [...tiers].sort((a, b) => b.threshold - a.threshold);
        // Use effectiveSubtotal for checking threshold
        const matchingTier = sortedTiers.find(t => effectiveSubtotal >= t.threshold);

        let pct = 0;
        if (matchingTier) {
            pct = matchingTier.percentage;
        }

        setMembershipDiscountPct(pct);
        const disc = (effectiveSubtotal * pct) / 100;
        setMembershipDiscount(disc);

        // 2. Loyalty points generation
        const ppr = membershipConfig.loyalty?.pointsPerRupee || 0;
        const baseAmount = membershipConfig.loyalty?.baseSpendingAmount || 1;

        // Only earn points if the subtotal meets the setup base amount
        const earned = effectiveSubtotal >= baseAmount
            ? Math.floor(effectiveSubtotal * ppr)
            : 0;

        setEarnedPoints(earned);

    }, [membership, membershipConfig, effectiveSubtotal]);

    // 3. Reactive Promo Coupon Calculation
    useEffect(() => {
        if (!appliedCoupon) {
            setDiscount(0);
            return;
        }

        // Auto-remove if subtotal drops below minimum required
        if (effectiveSubtotal < (appliedCoupon.minOrderValue || 0)) {
            setAppliedCoupon(null);
            setDiscount(0);
            showNotification(`Coupon removed: Minimum order of ₹${appliedCoupon.minOrderValue} required.`, 'info');
            return;
        }

        const { discountType, discountValue } = appliedCoupon;
        let calculatedDiscount = 0;
        if (discountType === 'percentage') {
            calculatedDiscount = (effectiveSubtotal * discountValue) / 100;
        } else {
            calculatedDiscount = Math.min(discountValue, effectiveSubtotal);
        }
        setDiscount(calculatedDiscount);
    }, [appliedCoupon, effectiveSubtotal]);

    // 4. Reactive Loyalty Point Deduction
    useEffect(() => {
        const valuePerPoint = membershipConfig?.loyalty?.pointsValueInRupees || 5;
        // Cap redemption if subtotal drops
        const rawRedeem = pointsToRedeem * valuePerPoint;
        setRedeemDiscount(Math.min(rawRedeem, effectiveSubtotal - (discount + membershipDiscount)));
    }, [pointsToRedeem, membershipConfig, effectiveSubtotal, discount, membershipDiscount]);

    // ── Consolitdated Math Logic ──
    const shippingCost = useMemo(() => {
        if (storeSettings && storeSettings.enableFlatRateShipping === false) return 0;

        const threshold = storeSettings?.freeShippingThreshold ?? SHIPPING_FREE_THRESHOLD;
        const rate = storeSettings?.shippingRate ?? SHIPPING_RATE;

        return effectiveSubtotal >= threshold ? 0 : rate;
    }, [effectiveSubtotal, storeSettings]);

    const codFee = useMemo(() => {
        if (fullCodOnly) {
            return Number(storeSettings?.codPrice) || 0;
        }
        if (formData.paymentMethod === 'Cash on Delivery (COD)' && storeSettings?.enableCOD !== false) {
            return storeSettings?.codPrice || 0;
        }
        return 0;
    }, [fullCodOnly, formData.paymentMethod, storeSettings]);

    const totalAdjustments = Number(discount) + Number(membershipDiscount) + Number(redeemDiscount);
    const discountedValue = Math.max(0, effectiveSubtotal - totalAdjustments);

    // Tax is 5% of the discounted value
    const totalTax = Math.round(discountedValue * TAX_RATE * 100) / 100;
    const cgst = Math.floor((totalTax / 2) * 100) / 100;
    const sgst = Math.round((totalTax - cgst) * 100) / 100;

    // Final Ground Total
    const orderTotal = Math.round((discountedValue + shippingCost + codFee + totalTax) * 100) / 100;
    const orderTotalStr = `₹${orderTotal.toFixed(2)}`;

    // 20% Advance Calculation for Partial COD, or 0 for 100% Full COD
    const advanceAmount = useMemo(() => {
        if (fullCodOnly) return 0;
        if (!isCod) return orderTotal;
        return Math.max(1, Math.round(orderTotal * 0.20 * 100) / 100);
    }, [fullCodOnly, isCod, orderTotal]);

    const codBalance = useMemo(() => {
        if (fullCodOnly) return orderTotal;
        if (!isCod) return 0;
        return Math.max(0, Math.round((orderTotal - advanceAmount) * 100) / 100);
    }, [fullCodOnly, isCod, orderTotal, advanceAmount]);

    const buildOrderItems = useCallback(() =>
        cartItems.map(item => {
            let realProductId = item.productId || item.id;
            if (realProductId.includes('_v_')) {
                realProductId = realProductId.split('_v_')[0];
            } else if (item.category === 'Combos' && realProductId.includes('_')) {
                realProductId = realProductId.split('_')[0];
            }

            const orderItem: Record<string, unknown> = {
                productId: realProductId,
                cartItemId: item.id,
                name: item.name,
                price: item.price,
                quantity: item.quantity,
                baseWeight: item.baseWeight ?? 100,
                imageURL: item.imageURL ?? null,
            };
            if (item.category) orderItem.category = item.category;
            if (item.products) orderItem.products = item.products;
            if (item.variant) orderItem.variant = item.variant;
            const itemGrams = (item as any).grams || (item as any).variantGrams;
            if (itemGrams) orderItem.grams = itemGrams;
            return orderItem;
        }),
        [cartItems]);

    const buildShippingDetails = useCallback(() => {
        const clean10 = normalizeIndianPhone10(formData.mobile) || formData.mobile.replace(/\D/g, '');
        return {
            mobile: clean10,
            address: formData.address.trim(),
            city: formData.city.trim(),
            state: formData.state.trim(),
            pincode: formData.pincode.trim(),
        };
    }, [formData]);

    const handleApplyPromo = async (codeOverride?: string) => {
        const codeToTest = (codeOverride || promoCode).trim().toUpperCase();
        setPromoError('');
        if (!codeToTest) return;
        setPromoCode(codeToTest);

        try {
            // 1. Check in availableCoupons from Firestore listener
            let found = availableCoupons.find(
                (c: any) => (c.code || '').toUpperCase() === codeToTest || (c.id || '').toUpperCase() === codeToTest
            );

            // 2. If not found in memory, query Firestore coupons collection directly
            if (!found) {
                try {
                    const { doc, getDoc, collection, query, where, getDocs, limit } = await import('firebase/firestore');
                    const directSnap = await getDoc(doc(db, 'coupons', codeToTest));
                    if (directSnap.exists()) {
                        found = { id: directSnap.id, ...directSnap.data() };
                    } else {
                        const qSnap = await getDocs(query(collection(db, 'coupons'), where('code', '==', codeToTest), limit(1)));
                        if (!qSnap.empty) {
                            found = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
                        }
                    }
                } catch (e) {
                    console.warn("Direct Firestore coupon lookup failed:", e);
                }
            }

            // 3. Fallback to Cloud Function if still not found
            if (!found) {
                try {
                    const { httpsCallable } = await import('firebase/functions');
                    const { functions } = await import('@/lib/firebase');
                    const validateFn = httpsCallable(functions, 'validateCoupon');
                    const res = await validateFn({ code: codeToTest, subtotal: effectiveSubtotal }) as any;
                    if (res?.data?.valid) {
                        found = {
                            code: codeToTest,
                            discountType: res.data.discountType,
                            discountValue: res.data.discountValue,
                            minOrderValue: res.data.minOrderValue,
                        };
                    }
                } catch (err: any) {
                    throw new Error(err?.message || 'Invalid coupon code');
                }
            }

            if (!found) {
                throw new Error('Invalid coupon code');
            }

            if (found.isInfluencer) {
                throw new Error('Influencer codes can only be applied on the main checkout page');
            }

            // Status check
            if (found.status && found.status !== 'active') {
                throw new Error('This coupon is no longer active');
            }

            // Expiry check
            if (found.expiryDate) {
                const exp = found.expiryDate.toDate ? found.expiryDate.toDate() : new Date(found.expiryDate);
                if (new Date() > exp) {
                    throw new Error('This coupon has expired');
                }
            }

            // Usage limit check
            if (found.maxUses && (found.usedCount || 0) >= found.maxUses) {
                throw new Error('Coupon usage limit reached');
            }

            // Minimum order value check
            const minOrder = Number(found.minOrderValue) || 0;
            if (minOrder > 0 && effectiveSubtotal < minOrder) {
                throw new Error(`Minimum order of ₹${minOrder} required for coupon ${codeToTest}`);
            }

            const discountType: 'fixed' | 'percentage' = found.discountType === 'percentage' ? 'percentage' : 'fixed';
            const discountValue = Number(found.discountValue) || 0;

            setAppliedCoupon({
                code: found.code || codeToTest,
                discountType,
                discountValue,
                minOrderValue: minOrder,
            });
            setPromoError('');

            tracker.track('coupon_apply', {
                code: found.code || codeToTest,
                discountType,
                discountValue,
                minOrderValue: minOrder,
            });

            showNotification(`Coupon ${found.code || codeToTest} applied!`, 'success', {
                title: 'Discount Applied',
            });
        } catch (err: any) {
            const msg = err?.message || 'Invalid coupon code';
            setPromoError(msg);
            setAppliedCoupon(null);
            tracker.track('coupon_error', {
                code: codeToTest,
                message: msg,
            });
            showNotification(msg, 'error', { title: 'Coupon Error' });
        }
    };

    const autoMagicTriggeredRef = React.useRef(false);

    const handlePlaceOrder = async (isMagicDirect = false) => {
        if (isSubmitting) return; // Double-click guard
        if (cartItems.length === 0) {
            showNotification('Please add items to your cart.', 'error', { title: 'Empty Cart' });
            router.push('/shop');
            return;
        }
        if (fullCodOnly && !userId) {
            showNotification('Please sign in to place a Cash on Delivery order.', 'error', { title: 'Login Required' });
            router.push('/login?redirect=/checkout');
            return;
        }

        tracker.track('payment_initiate', {
            paymentMethod: fullCodOnly
                ? 'Cash on Delivery (100% COD)'
                : isMagicDirect
                    ? 'Magic Checkout (1-Click)'
                    : formData.paymentMethod,
            amount: orderTotal
        });

        setIsSubmitting(true); // Set BEFORE any async work

        const shippingDetails = buildShippingDetails();
        const items = buildOrderItems();
        const methodDetails = {
            delivery: shippingCost > 0
                ? `Standard Delivery (₹${shippingCost})`
                : 'Standard Delivery (Free)',
            payment: fullCodOnly
                ? 'Cash on Delivery (100% COD)'
                : isMagicDirect
                    ? 'Razorpay Magic Checkout'
                    : formData.paymentMethod,
        };

        // Automatically save address to user's address book and local storage
        if (!isMagicDirect) {
            autoSaveAddress();
        }

        // ── 100% Full COD (Old Method — Direct Order Placement without Razorpay) ─────────────────
        if (fullCodOnly) {
            try {
                await verifyRecaptcha('FULL_COD_ORDER');
                const resolvedCustomerEmail = formData.email.trim() || auth.currentUser?.email || `${formData.mobile.replace(/\D/g, '')}@munchtokri.in`;
                const result = await addOrder({
                    userId: userId || undefined,
                    customerName: formData.fullName.trim() || 'Customer',
                    customerEmail: resolvedCustomerEmail,
                    status: 'Processing',
                    amount: orderTotalStr,
                    shippingDetails,
                    method: methodDetails,
                    items: items as never,
                    date: null,
                    codPrice: codFee > 0 ? codFee : undefined,
                    couponCode: discount > 0 ? promoCode.trim().toUpperCase() : undefined,
                    discount: discount > 0 ? discount : undefined,
                    membershipDiscount: membershipDiscount > 0 ? membershipDiscount : undefined,
                    earnedPoints: earnedPoints,
                    redeemedPoints: redeemDiscount > 0 ? pointsToRedeem : undefined,
                    redeemDiscount: redeemDiscount > 0 ? redeemDiscount : undefined,
                    paymentDetails: {
                        method: 'cod',
                        isCod: true,
                        isFullCod: true,
                        advancePaid: 0,
                        codBalance: orderTotal,
                    },
                });

                isOrderPlacedRef.current = true;
                tracker.track('purchase_complete', {
                    orderNumber: result.orderNumber,
                    amount: orderTotal,
                    paymentMethod: 'Cash on Delivery (100% COD)',
                    isCod: true,
                    isFullCod: true,
                    itemCount: items.length
                });

                clearCart();
                router.push(`/checkout/success?orderNumber=${result.orderNumber}`);
            } catch (err) {
                console.error('Failed to place 100% COD order:', err);
                const errMsg = (err as Error)?.message || 'Failed to place COD order. Please try again.';
                showNotification(errMsg, 'error', {
                    title: 'Order Error',
                });
                setIsSubmitting(false);
            }
            return;
        }

        const isCodOrder = !isMagicDirect && formData.paymentMethod === 'Cash on Delivery (COD)';
        const amountToCharge = isCodOrder ? advanceAmount : orderTotal;

        // ── Online Payment (Full Online or 20% Advance for COD via Razorpay) ─────────────────────────
        try {
            const loaded =
                (await loadScript('https://checkout.razorpay.com/v1/magic-checkout.js')) ||
                (await loadScript('https://checkout.razorpay.com/v1/checkout.js'));
            if (!loaded) {
                showNotification('Payment gateway failed to load. Check your internet.', 'error', {
                    title: 'Network Error',
                });
                setIsSubmitting(false);
                return;
            }

            const { httpsCallable } = await import('firebase/functions');
            const { functions } = await import('@/lib/firebase');

            const createPayOrder = httpsCallable(functions, 'createPayOrder');
            const response = await createPayOrder({ amount: amountToCharge }) as {
                data: { success: boolean; order?: { id: string; amount: number; currency: string }; message?: string };
            };

            const orderData = response.data;
            if (!orderData?.success || !orderData.order?.id) {
                showNotification(
                    orderData?.message ?? 'Failed to create payment order.',
                    'error',
                    { title: 'Server Error' }
                );
                setIsSubmitting(false);
                return;
            }

            const razorpayKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
            if (!razorpayKey) {
                showNotification('Payment configuration missing. Contact support.', 'error', {
                    title: 'Config Error',
                });
                setIsSubmitting(false);
                return;
            }

            const options = {
                key: razorpayKey,
                amount: orderData.order.amount,
                currency: orderData.order.currency,
                name: 'Munch Tokri',
                description: isCodOrder 
                    ? `20% Advance Payment for COD Order (Balance ₹${codBalance.toFixed(2)} on delivery)` 
                    : 'Order Payment',
                order_id: orderData.order.id,
                one_click_checkout: true,
                handler: async (razorpayResponse: {
                    razorpay_order_id: string;
                    razorpay_payment_id: string;
                    razorpay_signature: string;
                }) => {
                    try {
                        // ── STEP 1: Verify signature on backend before saving order ──
                        const verifyPayment = httpsCallable(functions, 'verifyPayment');
                        const verifyResult = await verifyPayment({
                            razorpay_order_id: razorpayResponse.razorpay_order_id,
                            razorpay_payment_id: razorpayResponse.razorpay_payment_id,
                            razorpay_signature: razorpayResponse.razorpay_signature,
                        }) as { data: { status: string } };

                        if (verifyResult.data?.status !== 'success') {
                            tracker.track('payment_failure', {
                                paymentMethod: isCodOrder ? 'Cash on Delivery (20% Advance)' : 'UPI / QR',
                                amount: amountToCharge,
                                errorReason: 'Backend signature verification failed'
                            });
                            showNotification(
                                'Payment verification failed. Contact support with your payment ID.',
                                'error',
                                { title: 'Verification Failed' }
                            );
                            setIsSubmitting(false);
                            return;
                        }

                        tracker.track('payment_success', {
                            paymentMethod: isCodOrder ? 'Cash on Delivery (20% Advance)' : 'UPI / QR',
                            amount: amountToCharge,
                            razorpayOrderId: razorpayResponse.razorpay_order_id,
                            razorpayPaymentId: razorpayResponse.razorpay_payment_id
                        });

                        // ── STEP 2: Save order only after verified ───────────────────
                        const cleanMobile = formData.mobile.replace(/\D/g, '');
                        const fallbackEmail = `${cleanMobile}@munchtokri.in`;
                        const resolvedCustomerEmail = formData.email.trim() || fallbackEmail;

                        const result = await addOrder({
                            userId: userId || undefined,
                            customerName: formData.fullName.trim() || 'Guest',
                            customerEmail: resolvedCustomerEmail,
                            status: 'Processing',
                            amount: orderTotalStr,
                            shippingDetails,
                            method: {
                                ...methodDetails,
                                payment: isCodOrder ? 'Cash on Delivery (20% Advance Paid)' : methodDetails.payment,
                            },
                            items: items as never,
                            date: null,
                            codPrice: codFee > 0 ? codFee : undefined,
                            couponCode: discount > 0 ? promoCode.trim().toUpperCase() : undefined,
                            discount: discount > 0 ? discount : undefined,
                            membershipDiscount: membershipDiscount > 0 ? membershipDiscount : undefined,
                            earnedPoints: earnedPoints,
                            redeemedPoints: redeemDiscount > 0 ? pointsToRedeem : undefined,
                            redeemDiscount: redeemDiscount > 0 ? redeemDiscount : undefined,
                            paymentDetails: {
                                razorpayOrderId: razorpayResponse.razorpay_order_id,
                                razorpayPaymentId: razorpayResponse.razorpay_payment_id,
                                razorpaySignature: razorpayResponse.razorpay_signature,
                                method: isCodOrder ? 'cod' : 'online',
                                isCod: isCodOrder,
                                advancePaid: isCodOrder ? advanceAmount : orderTotal,
                                codBalance: isCodOrder ? codBalance : 0,
                            },
                        });

                        isOrderPlacedRef.current = true;
                        tracker.track('purchase_complete', {
                            orderNumber: result.orderNumber,
                            amount: orderTotal,
                            paymentMethod: isCodOrder ? 'Cash on Delivery (COD)' : 'UPI / QR',
                            isCod: isCodOrder,
                            itemCount: items.length
                        });

                        clearCart();
                        router.push(`/checkout/success?orderNumber=${result.orderNumber}`);
                    } catch (saveErr) {
                        console.error('Order save failed after payment:', saveErr);
                        tracker.track('payment_failure', {
                            paymentMethod: 'UPI / QR',
                            amount: orderTotal,
                            errorReason: 'Order record save failed after payment authorization'
                        });
                        showNotification(
                            `Payment successful (ID: ${razorpayResponse.razorpay_payment_id}) but order save failed. Please contact support.`,
                            'error',
                            { title: 'Order Save Failed' }
                        );
                        setIsSubmitting(false);
                    }
                },
                prefill: {
                    name: formData.fullName.trim() || 'Guest',
                    email: formData.email.trim() || `${formData.mobile.replace(/\D/g, '')}@munchtokri.in`,
                    contact: formData.mobile.replace(/\D/g, '') || '',
                },
                theme: { color: '#ef4444' },
                modal: {
                    ondismiss: () => {
                        setIsSubmitting(false);
                        tracker.track('payment_cancel', {
                            paymentMethod: 'UPI / QR',
                            amount: orderTotal,
                            reason: 'User closed payment popup'
                        });
                        showNotification('Payment cancelled. You can try again.', 'info', {
                            title: 'Payment Cancelled',
                        });
                    },
                },
            };

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const RazorpayClass = (window as any).Razorpay;
            const paymentObject = new RazorpayClass(options);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            paymentObject.on('payment.failed', (r: any) => {
                const failReason = r?.error?.description || 'Payment failed';
                tracker.track('payment_failure', {
                    paymentMethod: 'UPI / QR',
                    amount: orderTotal,
                    errorReason: failReason,
                    errorCode: r?.error?.code
                });
                showNotification('Payment failed. ' + failReason, 'error', {
                    title: 'Payment Failed',
                });
                setIsSubmitting(false);
            });
            paymentObject.open();
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Failed to initiate payment.';
            console.error('Payment initiation error:', err);
            tracker.track('payment_failure', {
                paymentMethod: formData.paymentMethod,
                amount: orderTotal,
                errorReason: msg
            });
            showNotification(msg, 'error', { title: 'Payment Error' });
            setIsSubmitting(false);
        }
    };

    // Auto-launch Magic Checkout if arriving via ?magic=1 (disabled in Full COD mode)
    useEffect(() => {
        if (fullCodOnly || typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        if (params.get('magic') === '1' && cartItems.length > 0 && orderTotal > 0 && !autoMagicTriggeredRef.current) {
            autoMagicTriggeredRef.current = true;
            const timer = setTimeout(() => {
                handlePlaceOrder(true);
            }, 350);
            return () => clearTimeout(timer);
        }
    }, [fullCodOnly, cartItems.length, orderTotal]);

    // ── Helper: combo vs regular quantity step ───────────────────────────
    const isComboItem = (item: typeof cartItems[0]) => {
        const cat = item.category?.toLowerCase();
        return cat === 'combos' || cat === 'combo' || item.baseWeight === 1;
    };

    const isCustomMixItem = (item: typeof cartItems[0]) => {
        const cat = item.category?.toLowerCase();
        return cat === 'custom mix' || item.name.startsWith('Custom Mix (');
    };

    const getStep = (item: typeof cartItems[0]) => {
        if (isComboItem(item)) return 1;
        if (isCustomMixItem(item)) return 50;
        return item.baseWeight || 100;
    };

    const renderPriceRow = (
        label: string,
        value: string | number | React.ReactNode,
        icon?: React.ReactNode,
        color?: string,
        isBold?: boolean,
        isNegative?: boolean
    ) => (
        <div className={styles.priceRow} style={{ color: color || 'inherit', fontWeight: isBold ? 700 : 'inherit' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ opacity: 0.6 }}>{icon}</span>
                <span>{label}</span>
            </div>
            <span style={{ fontWeight: 600 }}>{isNegative ? '-' : ''} {typeof value === 'number' ? `₹${value.toFixed(2)}` : value}</span>
        </div>
    );

    return (
        <div className={styles.checkoutContainer}>
            {/* Stepper Navigation */}
            <nav className={styles.stepperNav} style={{ marginBottom: '1.5rem' }}>
                {stepNames.map((label, i) => (
                    <div
                        key={label}
                        className={`${styles.step} ${step >= i + 1 ? styles.stepActive : ''}`}
                        onClick={() => {
                            if (step > i + 1) setStep(i + 1);
                        }}
                        style={{ cursor: step > i + 1 ? 'pointer' : 'default' }}
                    >
                        <span
                            className={`${styles.stepIcon} ${step >= i + 1 ? styles.stepIconActive : ''}`}
                        >
                            {i + 1}
                        </span>
                        <span
                            className={`${styles.stepLabel} ${step >= i + 1 ? styles.stepLabelActive : ''}`}
                        >
                            {label}
                        </span>
                    </div>
                ))}
            </nav>

            <div className={styles.grid}>
                {/* Left Column (Address in Step 1, Review & Payment in Step 2) */}
                <div className={styles.mainContent}>
                    {/* Step 1: Shipping & Delivery */}
                    {step === 1 && (
                        <section style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                            <div className={styles.sectionHeader}>
                                <h2>Shipping Address</h2>
                                <p>Please enter your accurate delivery details below.</p>
                            </div>

                            {customerData?.addresses && customerData.addresses.length > 0 && !useManualAddress && (
                                <div style={{ marginBottom: '1rem' }}>
                                    <h4 style={{ marginBottom: '1rem', color: '#334155' }}>Select from Saved Addresses</h4>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '1rem' }}>
                                        {customerData.addresses.map(addr => (
                                            <div
                                                key={addr.id}
                                                onClick={() => {
                                                    setFormData(prev => ({
                                                        ...prev,
                                                        fullName: addr.fullName,
                                                        mobile: addr.mobile,
                                                        address: addr.address,
                                                        city: addr.city,
                                                        state: addr.state,
                                                        pincode: addr.pincode
                                                    }));
                                                    setFormError('');
                                                }}
                                                style={{
                                                    padding: '1rem',
                                                    border: formData.address === addr.address && formData.mobile === addr.mobile ? '2px solid var(--primary)' : '1px solid #cbd5e1',
                                                    borderRadius: '0.5rem',
                                                    cursor: 'pointer',
                                                    backgroundColor: formData.address === addr.address && formData.mobile === addr.mobile ? '#f0fdf4' : 'white'
                                                }}
                                            >
                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                                                    <strong style={{ color: '#1e293b' }}>{addr.label}</strong>
                                                    {addr.isDefault && <span style={{ fontSize: '0.7rem', backgroundColor: '#e2e8f0', padding: '0.1rem 0.4rem', borderRadius: '1rem' }}>Default</span>}
                                                </div>
                                                <p style={{ margin: '0 0 0.25rem', fontSize: '0.9rem', color: '#334155', fontWeight: 500 }}>{addr.fullName}</p>
                                                <p style={{ margin: '0 0 0.25rem', fontSize: '0.85rem', color: '#000' }}>{addr.address}</p>
                                                <p style={{ margin: '0 0 0.25rem', fontSize: '0.85rem', color: '#000' }}>{addr.city}, {addr.state} {addr.pincode}</p>
                                                <p style={{ margin: 0, fontSize: '0.85rem', color: '#000' }}>Phone: {addr.mobile}</p>
                                            </div>
                                        ))}
                                    </div>
                                    <button
                                        onClick={() => {
                                            setUseManualAddress(true);
                                            setFormData(prev => ({ ...prev, address: '', city: '', state: '', pincode: '' }));
                                        }}
                                        style={{ marginTop: '1rem', background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                                    >
                                        + Enter a new address
                                    </button>
                                </div>
                            )}

                            {(!customerData?.addresses || customerData.addresses.length === 0 || useManualAddress) && (
                                <>
                                    {customerData?.addresses && customerData.addresses.length > 0 && (
                                        <button
                                            onClick={() => setUseManualAddress(false)}
                                            style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', padding: 0, marginBottom: '-0.5rem' }}
                                        >
                                            ← Back to saved addresses
                                        </button>
                                    )}
                                    <div className={styles.formGrid}>
                                        <div className={`${styles.inputGroup} ${styles.inputGroupFull}`}>
                                            <label className={styles.inputLabel}>Full Name</label>
                                            <input className={styles.inputField} name="fullName" value={formData.fullName} onChange={handleInputChange} placeholder="Arjun Sharma" type="text" />
                                        </div>
                                        <div className={`${styles.inputGroup} ${styles.inputGroupFull}`}>
                                            <label className={styles.inputLabel}>
                                                Email Address {fullCodOnly ? '*' : <span style={{ fontWeight: 400, color: '#6b7280', fontSize: '0.85em' }}>(Optional)</span>}
                                            </label>
                                            <input className={styles.inputField} name="email" value={formData.email} onChange={handleInputChange} placeholder={fullCodOnly ? 'yourname@example.com' : 'yourname@example.com (optional)'} type="email" />
                                        </div>
                                        <div className={styles.inputGroup}>
                                            <label className={styles.inputLabel}>Mobile Number *</label>
                                            <div className={styles.inputRelative}>
                                                <span className={styles.inputPrefix}>+91</span>
                                                <input className={`${styles.inputField} ${styles.inputWithPrefix}`} name="mobile" value={formData.mobile} onChange={handleInputChange} placeholder="98765 43210" type="tel" maxLength={10} />
                                            </div>
                                            <span style={{ fontSize: '0.78rem', color: '#059669', marginTop: '0.35rem', display: 'block', fontWeight: 500 }}>
                                                📱 Tracking & delivery updates sent to this number
                                            </span>
                                        </div>
                                        <div className={styles.inputGroup}>
                                            <label className={styles.inputLabel}>Pincode</label>
                                            <input className={styles.inputField} name="pincode" value={formData.pincode} onChange={handleInputChange} placeholder="560001" type="text" maxLength={6} />
                                        </div>
                                        <div className={`${styles.inputGroup} ${styles.inputGroupFull}`}>
                                            <label className={styles.inputLabel}>Street Address / Landmark</label>
                                            <input className={styles.inputField} name="address" value={formData.address} onChange={handleInputChange} placeholder="House No, Street, Locality..." type="text" />
                                        </div>
                                        <div className={styles.inputGroup}>
                                            <label className={styles.inputLabel}>City</label>
                                            <input className={styles.inputField} name="city" value={formData.city} onChange={handleInputChange} placeholder="Bengaluru" type="text" />
                                        </div>
                                        <div className={styles.inputGroup}>
                                            <label className={styles.inputLabel}>State</label>
                                            <select className={styles.inputField} name="state" value={formData.state} onChange={handleInputChange}>
                                                {['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'].map(s => (
                                                    <option key={s} value={s}>{s}</option>
                                                ))}
                                                <option disabled>── Union Territories ──</option>
                                                {['Andaman and Nicobar Islands', 'Chandigarh', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'].map(s => (
                                                    <option key={s} value={s}>{s}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    {(!customerData?.addresses || customerData.addresses.length === 0 || useManualAddress) && (
                                        <div style={{ marginTop: '0.5rem', gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 0.85rem', backgroundColor: '#f0fdf4', borderRadius: '0.5rem', border: '1px solid #bbf7d0', color: '#166534', fontSize: '0.85rem', fontWeight: 600 }}>
                                            <CheckCircle2 size={16} color="#16a34a" />
                                            <span>This address will be automatically saved for future checkouts</span>
                                        </div>
                                    )}
                                </>
                            )}

                            {/* Delivery Estimate Box */}
                            <div style={{
                                marginTop: '0.75rem',
                                padding: '1.25rem',
                                borderRadius: '0.75rem',
                                border: '2px solid #0d9488',
                                backgroundColor: '#f0fdfa',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.75rem',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <div style={{
                                            width: '2.5rem',
                                            height: '2.5rem',
                                            borderRadius: '50%',
                                            backgroundColor: '#ccfbf1',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#0f766e',
                                        }}>
                                            <Truck size={20} />
                                        </div>
                                        <div>
                                            <h4 style={{ margin: 0, fontWeight: 700, fontSize: '1rem', color: '#0f766e' }}>
                                                Standard Express Delivery
                                            </h4>
                                            <p style={{ margin: '0.15rem 0 0', fontSize: '0.85rem', color: '#134e4a', fontWeight: 600 }}>
                                                ⚡ Estimated 3–5 Business Days
                                            </p>
                                        </div>
                                    </div>
                                    <span style={{
                                        fontSize: '0.85rem',
                                        fontWeight: 800,
                                        color: shippingCost === 0 ? '#16a34a' : '#0f766e',
                                        backgroundColor: shippingCost === 0 ? '#dcfce7' : '#e6fffa',
                                        padding: '0.25rem 0.6rem',
                                        borderRadius: '9999px',
                                        border: shippingCost === 0 ? '1px solid #86efac' : '1px solid #99f6e4',
                                    }}>
                                        {shippingCost === 0 ? 'FREE DELIVERY' : `₹${shippingCost}`}
                                    </span>
                                </div>

                                <div style={{
                                    padding: '0.6rem 0.85rem',
                                    backgroundColor: '#ffffff',
                                    borderRadius: '0.5rem',
                                    border: '1px solid #99f6e4',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    fontSize: '0.85rem',
                                    color: '#0f766e',
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        <Calendar size={15} style={{ color: '#0d9488' }} />
                                        <span>Expected Arrival:</span>
                                        <strong style={{ color: '#115e59' }}>{deliveryEstimate.minFormatted} – {deliveryEstimate.maxFormatted}</strong>
                                    </div>
                                    <span style={{ fontSize: '0.75rem', color: '#0d9488', fontWeight: 600 }}>Velocity Express</span>
                                </div>

                                <p style={{ margin: 0, fontSize: '0.78rem', color: '#115e59', opacity: 0.9 }}>
                                    📦 Packed fresh upon order and dispatched within 24 hours. Live SMS and WhatsApp tracking updates will be sent.
                                </p>
                            </div>

                            {formError && (
                                <div style={{ color: '#ef4444', fontSize: '0.875rem', padding: '0.75rem', backgroundColor: '#fef2f2', borderRadius: '0.375rem', border: '1px solid #fecaca' }}>
                                    {formError}
                                </div>
                            )}

                            <div style={{ marginTop: '1.5rem' }}>
                                <button type="button" className={styles.submitBtn} onClick={handleNextStep}>
                                    <span>{fullCodOnly ? 'Continue to Review (100% COD)' : isCod ? 'Continue to Review (Pay 20% Advance)' : 'Continue to Review & Payment'}</span>
                                    <span>→</span>
                                </button>
                            </div>
                        </section>
                    )}

                    {/* Step 2: Review & Confirm */}
                    {step === 2 && (
                        <section style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                            <div className={styles.sectionHeader}>
                                <h2>{fullCodOnly ? 'Review & Confirm COD Order' : isCod ? 'Review & Pay 20% Advance' : 'Review & Place Order'}</h2>
                                <p>
                                    {fullCodOnly
                                        ? 'Review your delivery details and confirm your 100% Cash on Delivery order.'
                                        : isCod
                                            ? 'Review your delivery details and pay 20% advance online to confirm your Cash on Delivery order.'
                                            : 'Confirm your order details before making payment.'}
                                </p>
                            </div>

                            {/* Shipping To Summary */}
                            <div style={{
                                backgroundColor: '#ffffff',
                                padding: '1.25rem',
                                borderRadius: '0.75rem',
                                border: '1px solid #e2e8f0',
                                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.5rem' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        <Truck size={18} style={{ color: 'var(--primary, #0d9488)' }} />
                                        <h4 style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem', color: '#1e293b' }}>Delivering To</h4>
                                    </div>
                                    <button
                                        onClick={() => setStep(1)}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            color: 'var(--primary, #0d9488)',
                                            fontSize: '0.85rem',
                                            fontWeight: 600,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.25rem',
                                        }}
                                    >
                                        <Pencil size={14} /> Change Address
                                    </button>
                                </div>
                                <p style={{ margin: '0 0 0.35rem', fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>{formData.fullName}</p>
                                <p style={{ margin: '0 0 0.35rem', color: '#334155', fontSize: '0.9rem', lineHeight: 1.4 }}>
                                    {formData.address}, {formData.city}, {formData.state} - <strong>{formData.pincode}</strong>
                                </p>
                                <p style={{ margin: '0 0 0.6rem', color: '#64748b', fontSize: '0.85rem' }}>
                                    📞 Mobile: <strong style={{ color: '#0f172a' }}>+91 {formData.mobile}</strong>
                                    {formData.email.trim() ? (
                                        <span> • ✉️ {formData.email.trim()}</span>
                                    ) : (
                                        <span style={{ color: '#059669' }}> • Updates via WhatsApp / SMS</span>
                                    )}
                                </p>
                                <div style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.4rem',
                                    backgroundColor: '#f0fdfa',
                                    padding: '0.35rem 0.65rem',
                                    borderRadius: '6px',
                                    border: '1px solid #99f6e4',
                                    fontSize: '0.82rem',
                                    color: '#0f766e',
                                    fontWeight: 600,
                                }}>
                                    <Calendar size={14} />
                                    <span>Standard Express (3–5 Business Days) • Expected: <strong>{deliveryEstimate.minFormatted} – {deliveryEstimate.maxFormatted}</strong></span>
                                </div>
                            </div>

                            {/* Payment Section (100% Full COD vs COD 20% Advance Breakdown vs Online) */}
                            {fullCodOnly ? (
                                <div style={{
                                    backgroundColor: '#fffbeb',
                                    padding: '1.25rem',
                                    borderRadius: '0.75rem',
                                    border: '1.5px solid #fcd34d',
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                            <span style={{ fontSize: '1.2rem' }}>💵</span>
                                            <h4 style={{ margin: 0, fontWeight: 700, fontSize: '1rem', color: '#92400e' }}>
                                                Cash on Delivery (100% COD)
                                            </h4>
                                        </div>
                                        <span style={{
                                            fontSize: '0.75rem',
                                            fontWeight: 700,
                                            backgroundColor: '#fef3c7',
                                            color: '#92400e',
                                            padding: '0.2rem 0.55rem',
                                            borderRadius: '4px',
                                            border: '1px solid #f59e0b',
                                        }}>
                                            PAY ON DELIVERY
                                        </span>
                                    </div>

                                    <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: '#78350f', lineHeight: 1.5 }}>
                                        No online payment required now. Pay the full order amount of <strong>₹{orderTotal.toFixed(2)}</strong> in cash or UPI to the courier partner upon delivery.
                                    </p>

                                    <div style={{
                                        backgroundColor: '#ffffff',
                                        padding: '1rem',
                                        borderRadius: '0.5rem',
                                        border: '2px solid #f59e0b',
                                        marginBottom: '0.75rem',
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                    }}>
                                        <div>
                                            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>
                                                Amount Payable on Delivery
                                            </p>
                                            <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                                                100% Cash on Delivery (₹0.00 paid online now)
                                            </p>
                                        </div>
                                        <p style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>
                                            ₹{orderTotal.toFixed(2)}
                                        </p>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: '#78350f' }}>
                                        <ShieldCheck size={16} color="#b45309" />
                                        <span>Grand Total: <strong>₹{orderTotal.toFixed(2)}</strong> (Includes all taxes &amp; delivery charges)</span>
                                    </div>
                                </div>
                            ) : isCod ? (
                                <div style={{
                                    backgroundColor: '#fef2f2',
                                    padding: '1.25rem',
                                    borderRadius: '0.75rem',
                                    border: '1.5px solid #fecaca',
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                            <span style={{ fontSize: '1.2rem' }}>💵</span>
                                            <h4 style={{ margin: 0, fontWeight: 700, fontSize: '1rem', color: '#991b1b' }}>
                                                Cash on Delivery (20% Advance)
                                            </h4>
                                        </div>
                                        <span style={{
                                            fontSize: '0.75rem',
                                            fontWeight: 700,
                                            backgroundColor: '#fee2e2',
                                            color: '#991b1b',
                                            padding: '0.2rem 0.55rem',
                                            borderRadius: '4px',
                                            border: '1px solid #fca5a5',
                                        }}>
                                            COD CONFIRMATION
                                        </span>
                                    </div>

                                    <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: '#7f1d1d', lineHeight: 1.5 }}>
                                        To confirm your Cash on Delivery order, please pay <strong>20% advance</strong> online now. The remaining <strong>80%</strong> will be collected in cash at your doorstep upon delivery.
                                    </p>

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                                        <div style={{
                                            backgroundColor: '#ffffff',
                                            padding: '1rem',
                                            borderRadius: '0.5rem',
                                            border: '2px solid #ef4444',
                                            boxShadow: '0 2px 4px rgba(239,68,68,0.08)',
                                        }}>
                                            <p style={{ margin: '0 0 0.25rem', fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                1. Pay Now Online (20%)
                                            </p>
                                            <p style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#b91c1c' }}>
                                                ₹{advanceAmount.toFixed(2)}
                                            </p>
                                            <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                                                UPI, GPay, PhonePe, Cards
                                            </p>
                                        </div>

                                        <div style={{
                                            backgroundColor: '#ffffff',
                                            padding: '1rem',
                                            borderRadius: '0.5rem',
                                            border: '1px solid #cbd5e1',
                                        }}>
                                            <p style={{ margin: '0 0 0.25rem', fontSize: '0.8rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                2. Pay on Delivery (80%)
                                            </p>
                                            <p style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#1e293b' }}>
                                                ₹{codBalance.toFixed(2)}
                                            </p>
                                            <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                                                Cash to courier at delivery
                                            </p>
                                        </div>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: '#7f1d1d' }}>
                                        <ShieldCheck size={16} color="#b91c1c" />
                                        <span>Grand Total: <strong>₹{orderTotal.toFixed(2)}</strong> (Includes all taxes & delivery charges)</span>
                                    </div>
                                </div>
                            ) : (
                                <div style={{
                                    backgroundColor: '#f8fafc',
                                    padding: '1.25rem',
                                    borderRadius: '0.75rem',
                                    border: '1px solid #e2e8f0',
                                }}>
                                    <h4 style={{ margin: '0 0 0.5rem', fontWeight: 700, color: '#1e293b' }}>Online Payment</h4>
                                    <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569' }}>
                                        Full amount of <strong>₹{orderTotal.toFixed(2)}</strong> payable online via Razorpay (UPI, Google Pay, PhonePe, Cards, NetBanking).
                                    </p>
                                </div>
                            )}

                            {/* Action Buttons */}
                            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', width: '100%', alignItems: 'stretch' }}>
                                <button
                                    type="button"
                                    className={styles.backBtn}
                                    onClick={() => setStep(1)}
                                    disabled={isSubmitting}
                                >
                                    ← Back
                                </button>
                                <button
                                    type="button"
                                    className={styles.submitBtn}
                                    onClick={() => handlePlaceOrder(false)}
                                    disabled={isSubmitting}
                                    style={{ flex: 1 }}
                                >
                                    {isSubmitting ? (
                                        <><Loader2 className="animate-spin" size={18} /> Processing...</>
                                    ) : fullCodOnly ? (
                                        <><Truck size={20} /> Confirm &amp; Place COD Order (₹{orderTotal.toFixed(2)})</>
                                    ) : isCod ? (
                                        <><ShieldCheck size={20} /> Pay ₹{advanceAmount.toFixed(2)} (20% Advance) &amp; Confirm COD</>
                                    ) : (
                                        <><ShieldCheck size={20} /> Pay ₹{orderTotal.toFixed(2)} &amp; Place Order</>
                                    )}
                                </button>
                            </div>
                        </section>
                    )}
                </div>

                {/* Right Column: Order Summary */}
                <aside className={styles.sidebar}>
                    <div className={styles.orderSummaryBox}>
                        <div className={styles.summaryHeader}>
                            <h2>Order Summary</h2>
                            <span className={styles.itemBadge}>{cartItems.length} Items</span>
                        </div>

                        <div className={styles.productList}>
                            {cartItems.map((item) => {
                                const step = getStep(item);
                                const combo = isComboItem(item);
                                const comboGrams = (item as any).grams || (item as any).variantGrams || (item.products?.reduce((s: number, p: any) => s + (Number(p.grams) || 0), 0) || 0);
                                const unitDisplay = isComboItem(item)
                                    ? `${item.quantity} Pack${item.quantity > 1 ? 's' : ''}${comboGrams > 0 ? ` (${comboGrams * item.quantity}g)` : ''}`
                                    : isCustomMixItem(item) 
                                        ? `${item.quantity}g` 
                                        : `${item.quantity / (item.baseWeight || 100)} (${item.quantity}g)`;

                                // Proper pricing calculation
                                const itemTotal = (item.price / (item.baseWeight || 100)) * item.quantity;
                                return (
                                    <div key={item.id} className={styles.productItem}>
                                        <div className={styles.productImageWrapper}>
                                            <img src={item.imageURL || '/logo.png'} alt={item.name} onError={(e) => { (e.target as HTMLImageElement).src = '/logo.png'; }} />
                                        </div>
                                        <div className={styles.productDetails} style={{ flex: 1 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                <h4 style={{ margin: '0 0 0.15rem 0', fontSize: '0.85rem', fontWeight: 700, maxWidth: '80%', flex: 1 }}>{item.name}</h4>
                                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                                    {isCustomMixItem(item) && (
                                                        <button
                                                            onClick={() => router.push(`/build-mixture?edit=${item.id}`)}
                                                            style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', padding: '0.25rem' }}
                                                            title="Edit Mix"
                                                        >
                                                            <Pencil size={16} />
                                                        </button>
                                                    )}
                                                    <button onClick={() => removeFromCart(item.id)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '0.25rem' }} title="Remove">
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </div>

                                            {item.products && item.products.length > 0 && (
                                                <div style={{ margin: '0.35rem 0 0.5rem', padding: '0.4rem 0.6rem', background: '#f8fafc', borderLeft: '3px solid #0d9488', borderRadius: '4px' }}>
                                                    <p style={{ margin: '0 0 0.25rem', fontSize: '0.72rem', fontWeight: 700, color: '#0f766e' }}>
                                                        Pack of {item.products.length} includes:
                                                    </p>
                                                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '0.72rem', color: '#334155', lineHeight: 1.4 }}>
                                                        {item.products.map((p: any, i: number) => (
                                                            <li key={i} style={{ marginBottom: '0.15rem' }}>
                                                                <span style={{ color: '#0d9488', fontWeight: 'bold' }}>• </span>
                                                                <span style={{ fontWeight: 600 }}>{p.name}</span> <span style={{ color: '#64748b' }}>({p.grams || 0}g)</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            )}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                {isCustomMixItem(item) ? (
                                                    <span style={{ fontSize: '0.9rem', color: '#000', fontWeight: 700 }}>{unitDisplay}</span>
                                                ) : (
                                                    <div className={styles.qtyControls}>
                                                        <button
                                                            className={styles.qtyBtn}
                                                            onClick={() => updateQuantity(item.id, item.quantity - step)}
                                                            disabled={item.quantity <= step}
                                                        >
                                                            <Minus size={14} />
                                                        </button>
                                                        <span className={styles.qtyValue}>{unitDisplay}</span>
                                                        <button
                                                            className={styles.qtyBtn}
                                                            onClick={() => updateQuantity(item.id, item.quantity + step)}
                                                            disabled={item.quantity >= (item.maxStock || (item.category === 'Combos' ? 50 : 20000))}
                                                        >
                                                            <Plus size={14} />
                                                        </button>
                                                    </div>
                                                )}
                                                <p style={{ margin: 0, fontWeight: 600 }}>₹{itemTotal.toFixed(2)}</p>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                            {cartItems.length === 0 && (
                                <p style={{ color: '#000', textAlign: 'center', margin: '2rem 0' }}>Your cart is empty.</p>
                            )}
                        </div>

                        {/* Price Breakdown */}
                        <div className={styles.priceBreakdown}>
                            {renderPriceRow('Subtotal', cartTotal, <ShoppingBag size={14} />, undefined, false, false)}

                            {isWholesaleActive && membershipConfig?.wholesale && (
                                <div style={{ backgroundColor: '#f0fdf4', padding: '0.75rem', borderRadius: '0.4rem', marginBottom: '0.5rem', border: '1px dashed #22c55e' }}>
                                    <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.7rem', color: '#166534', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Wholesale Pricing Applied</h4>
                                    <div className={styles.priceRow} style={{ fontSize: '0.85rem', marginBottom: '0.25rem', color: '#166534' }}>
                                        <span>Total Weight</span>
                                        <span style={{ fontWeight: 600 }}>{(totalGrams / 1000).toFixed(2)} KG</span>
                                    </div>
                                    <div className={styles.priceRow} style={{ fontSize: '0.9rem', marginTop: '0.4rem', paddingTop: '0.4rem', borderTop: '1px solid #dcfce7', fontWeight: 'bold', color: '#166534' }}>
                                        <span>Corrected Subtotal</span>
                                        <span>₹{effectiveSubtotal.toFixed(2)}</span>
                                    </div>
                                </div>
                            )}

                            {membershipDiscount > 0 && renderPriceRow(`Club Discount (${membershipDiscountPct}%)`, membershipDiscount, <Star size={14} />, 'var(--primary)', true, true)}
                            {discount > 0 && renderPriceRow(`Coupon (${appliedCoupon?.code || promoCode})`, discount, <Zap size={14} />, '#16a34a', true, true)}
                            {redeemDiscount > 0 && renderPriceRow(`${pointsToRedeem === 1 ? 'Coin' : 'Coins'} Redeemed`, redeemDiscount, <Coins size={14} />, '#eb5a3c', true, true)}

                            {renderPriceRow('Shipping', (shippingCost === 0 ? <span className={styles.freeText}>FREE</span> : shippingCost), <Truck size={14} />)}
                            {codFee > 0 && renderPriceRow('COD Extra Charge', codFee, <Coins size={14} />)}
                            {renderPriceRow('Tax (CGST + SGST)', (cgst + sgst), <IndianRupee size={14} />)}

                            <div className={styles.totalRow}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <ShieldCheck size={20} className="text-[var(--primary)]" />
                                    <span>Grand Total</span>
                                </div>
                                <span>₹{orderTotal.toFixed(2)}</span>
                            </div>

                            {isCod && (
                                fullCodOnly ? (
                                    <div style={{ marginTop: '0.75rem', padding: '0.75rem', backgroundColor: '#fffbeb', borderRadius: '0.5rem', border: '1px solid #fcd34d' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', fontWeight: 700, color: '#92400e', marginBottom: '0.2rem' }}>
                                            <span>Payable on Delivery (100% COD):</span>
                                            <span>₹{orderTotal.toFixed(2)}</span>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#78350f' }}>
                                            <span>Online Payment Required Now:</span>
                                            <span style={{ fontWeight: 600 }}>₹0.00</span>
                                        </div>
                                    </div>
                                ) : (
                                    <div style={{ marginTop: '0.75rem', padding: '0.75rem', backgroundColor: '#fef2f2', borderRadius: '0.5rem', border: '1px solid #fecaca' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', fontWeight: 700, color: '#b91c1c', marginBottom: '0.25rem' }}>
                                            <span>20% Advance to Pay Now:</span>
                                            <span>₹{advanceAmount.toFixed(2)}</span>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#4b5563' }}>
                                            <span>Remaining on Delivery (COD):</span>
                                            <span style={{ fontWeight: 600 }}>₹{codBalance.toFixed(2)}</span>
                                        </div>
                                    </div>
                                )
                            )}

                            {earnedPoints > 0 && (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', backgroundColor: 'var(--primary-light, #f0fdfa)', padding: '0.5rem', borderRadius: '0.5rem', marginTop: '0.5rem', border: '1px solid rgba(0, 128, 128, 0.1)' }}>
                                    <Sparkles size={14} className="text-[var(--primary)]" />
                                    <span style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 700 }}>You'll earn {earnedPoints} {earnedPoints === 1 ? 'Coin' : 'Coins'} on this order!</span>
                                </div>
                            )}
                        </div>

                        {/* ── Coupon & Promo Code Section (Placed AFTER Amounts) ── */}
                        <div style={{
                            marginTop: '1rem',
                            padding: '1rem',
                            borderRadius: '0.75rem',
                            backgroundColor: '#ffffff',
                            border: '1px solid #e2e8f0',
                            boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '0.88rem', color: '#1e293b' }}>
                                    <Tag size={16} style={{ color: 'var(--primary, #0d9488)' }} />
                                    <span>Coupons & Offers</span>
                                </div>
                                {appliedCoupon && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAppliedCoupon(null);
                                            setPromoCode('');
                                            setDiscount(0);
                                            showNotification('Coupon removed', 'info');
                                        }}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            color: '#ef4444',
                                            fontSize: '0.75rem',
                                            fontWeight: 600,
                                            cursor: 'pointer',
                                            padding: '0.2rem 0.4rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.2rem'
                                        }}
                                    >
                                        ✕ Remove
                                    </button>
                                )}
                            </div>

                            {appliedCoupon ? (
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    padding: '0.65rem 0.85rem',
                                    backgroundColor: '#f0fdf4',
                                    borderRadius: '0.5rem',
                                    border: '1px solid #86efac',
                                }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                            <span style={{ fontWeight: 800, color: '#166534', fontSize: '0.85rem' }}>
                                                🎉 {appliedCoupon.code || promoCode}
                                            </span>
                                            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#15803d', backgroundColor: '#dcfce7', padding: '0.15rem 0.4rem', borderRadius: '4px', border: '1px solid #86efac' }}>
                                                APPLIED
                                            </span>
                                        </div>
                                        <div style={{ fontSize: '0.78rem', color: '#15803d', fontWeight: 500, marginTop: '0.15rem' }}>
                                            Saved ₹{discount.toFixed(2)} on this order
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div>
                                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                                        <input
                                            placeholder="Enter coupon code"
                                            type="text"
                                            value={promoCode}
                                            onChange={e => { setPromoCode(e.target.value.toUpperCase()); setPromoError(''); }}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleApplyPromo();
                                                }
                                            }}
                                            style={{
                                                flex: 1,
                                                textTransform: 'uppercase',
                                                fontSize: '0.82rem',
                                                fontWeight: 600,
                                                letterSpacing: '0.04em',
                                                padding: '0.55rem 0.75rem',
                                                borderRadius: '0.5rem',
                                                border: promoError ? '1.5px solid #ef4444' : '1px solid #cbd5e1',
                                                backgroundColor: '#f8fafc',
                                                outline: 'none',
                                                color: '#0f172a',
                                            }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleApplyPromo()}
                                            style={{
                                                padding: '0.55rem 1.1rem',
                                                fontSize: '0.82rem',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                                borderRadius: '0.5rem',
                                                border: 'none',
                                                backgroundColor: 'var(--primary, #0d9488)',
                                                color: '#ffffff',
                                                boxShadow: '0 1px 3px rgba(13, 148, 136, 0.25)',
                                            }}
                                        >
                                            Apply
                                        </button>
                                    </div>

                                    {promoError && (
                                        <div style={{
                                            marginTop: '0.4rem',
                                            padding: '0.35rem 0.6rem',
                                            borderRadius: '0.35rem',
                                            backgroundColor: '#fef2f2',
                                            border: '1px solid #fecaca',
                                            color: '#dc2626',
                                            fontSize: '0.76rem',
                                            fontWeight: 500
                                        }}>
                                            ⚠️ {promoError}
                                        </div>
                                    )}

                                    {/* Available Coupons list */}
                                    {availableCoupons.length > 0 && (
                                        <div style={{ marginTop: '0.75rem', paddingTop: '0.65rem', borderTop: '1px solid #f1f5f9' }}>
                                            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.45rem' }}>
                                                Available Coupons:
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                                                {availableCoupons.map((c) => {
                                                    const isEligible = effectiveSubtotal >= (c.minOrderValue || 0);
                                                    return (
                                                        <div
                                                            key={c.id || c.code}
                                                            onClick={() => handleApplyPromo(c.code)}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'space-between',
                                                                padding: '0.5rem 0.65rem',
                                                                borderRadius: '0.5rem',
                                                                border: isEligible ? '1px solid #99f6e4' : '1px solid #e2e8f0',
                                                                backgroundColor: isEligible ? '#f0fdfa' : '#f8fafc',
                                                                cursor: 'pointer',
                                                                transition: 'all 0.15s ease',
                                                            }}
                                                        >
                                                            <div>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                                    <span style={{
                                                                        fontWeight: 800,
                                                                        fontSize: '0.75rem',
                                                                        letterSpacing: '0.04em',
                                                                        color: isEligible ? '#0f766e' : '#475569',
                                                                        backgroundColor: isEligible ? '#ccfbf1' : '#e2e8f0',
                                                                        padding: '0.15rem 0.45rem',
                                                                        borderRadius: '0.3rem',
                                                                        border: isEligible ? '1px dashed #0d9488' : '1px dashed #94a3b8',
                                                                    }}>
                                                                        {c.code}
                                                                    </span>
                                                                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: isEligible ? '#0f766e' : '#334155' }}>
                                                                        {c.discountType === 'percentage' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                                                                    </span>
                                                                </div>
                                                                {c.minOrderValue > 0 && (
                                                                    <div style={{ fontSize: '0.7rem', color: isEligible ? '#0d9488' : '#64748b', marginTop: '0.15rem' }}>
                                                                        {isEligible ? `Valid on orders above ₹${c.minOrderValue}` : `Min. order ₹${c.minOrderValue} (Add ₹${(c.minOrderValue - effectiveSubtotal).toFixed(0)})`}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <button
                                                                type="button"
                                                                style={{
                                                                    padding: '0.3rem 0.7rem',
                                                                    borderRadius: '9999px',
                                                                    border: 'none',
                                                                    fontSize: '0.72rem',
                                                                    fontWeight: 700,
                                                                    backgroundColor: isEligible ? 'var(--primary, #0d9488)' : '#e2e8f0',
                                                                    color: isEligible ? '#ffffff' : '#64748b',
                                                                    cursor: 'pointer',
                                                                    flexShrink: 0,
                                                                }}
                                                            >
                                                                {isEligible ? 'APPLY' : 'Add ₹' + (c.minOrderValue - effectiveSubtotal).toFixed(0)}
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Redemption Section */}
                        {customerData && (customerData.loyaltyPoints || 0) > 0 && (
                            <div style={{ marginTop: '1rem', marginBottom: '0.5rem', padding: '1rem', backgroundColor: '#f0fdf4', borderRadius: '0.75rem', border: '1px solid #bbf7d0' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                                    <Zap size={16} fill="var(--primary)" color="var(--primary)" />
                                    <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem', color: '#166534' }}>
                                        You have {(customerData.loyaltyPoints || 0).toLocaleString()} Coins!
                                    </p>
                                </div>
                                <p style={{ fontSize: '0.75rem', color: '#166534', margin: '0 0 0.75rem', lineHeight: 1.4 }}>
                                    1 Coin = ₹{membershipConfig?.loyalty?.pointsValueInRupees || 5} discount.
                                    {membershipConfig?.loyalty?.minRedeemPoints > 1 && ` Min redemption: ${membershipConfig.loyalty.minRedeemPoints}.`}
                                </p>

                                {redeemDiscount > 0 ? (
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'white', padding: '0.5rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #bbf7d0' }}>
                                        <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: '#166534' }}>
                                            Applied {pointsToRedeem} Coins
                                        </p>
                                        <button
                                            onClick={() => { setRedeemDiscount(0); setPointsToRedeem(0); }}
                                            style={{ fontSize: '0.75rem', color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontWeight: 600 }}
                                        >
                                            Remove
                                        </button>
                                    </div>
                                ) : (
                                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                                        <input
                                            type="number"
                                            placeholder="Points..."
                                            style={{ flex: 1, padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                                            defaultValue={customerData.loyaltyPoints}
                                            id="pointsInput"
                                        />
                                        <button
                                            onClick={() => {
                                                const val = Number((document.getElementById('pointsInput') as HTMLInputElement).value) || 0;
                                                const min = membershipConfig?.loyalty?.minRedeemPoints || 1;
                                                if (val < min) {
                                                    showNotification(`Minimum ${min} coins required to redeem.`, 'error');
                                                    return;
                                                }
                                                if (val > (customerData.loyaltyPoints || 0)) {
                                                    showNotification("You don't have enough coins.", 'error');
                                                    return;
                                                }
                                                const valuePerPoint = membershipConfig?.loyalty?.pointsValueInRupees || 5;
                                                setPointsToRedeem(val);
                                                showNotification(`Redeemed ${val} coins!`, 'success');
                                            }}
                                            style={{ padding: '0.5rem 0.75rem', backgroundColor: 'var(--primary)', color: 'white', border: 'none', borderRadius: '0.5rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
                                        >
                                            Apply
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className={styles.trustIndicators}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'center', textAlign: 'center', padding: '1rem', background: '#f8fafc', borderRadius: '0.5rem', border: '1px solid #e2e8f0' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{ color: '#16a34a', fontSize: '1.2rem' }}>{fullCodOnly ? '🚚' : '🔒'}</span>
                                    <h4 style={{ margin: 0, fontWeight: 'bold' }}>{fullCodOnly ? '100% Cash on Delivery' : '100% Secure Checkout'}</h4>
                                </div>
                                <p style={{ margin: 0, fontSize: '0.8rem', color: '#000' }}>
                                    {fullCodOnly ? 'Pay full amount in cash or UPI upon delivery' : '256-bit encryption • Verified by Razorpay'}
                                </p>
                            </div>
                            <div className={styles.returnPolicy}>
                                <span>ℹ️</span> Free returns within 7 days of delivery
                            </div>
                        </div>
                    </div>
                </aside>
            </div>

            {/* Mobile Footer */}
            <div className={styles.mobileFooter}>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <p className={styles.mobileTotalLabel}>Ground Total</p>
                    <p className={styles.mobileTotalValue}>₹{orderTotal.toFixed(2)}</p>
                </div>
                <button className={styles.mobileNextBtn} onClick={step < totalSteps ? handleNextStep : () => handlePlaceOrder(false)} disabled={isSubmitting}>
                    {isSubmitting ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Loader2 className="animate-spin" size={18} />
                            <span>Processing</span>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            {step < totalSteps ? <ArrowRight size={18} /> : fullCodOnly ? <Truck size={18} /> : <ShieldCheck size={18} />}
                            <span>{step < totalSteps ? 'Proceed to Review' : fullCodOnly ? 'Confirm COD Order' : (isCod ? `Pay ₹${advanceAmount.toFixed(2)} (20% Advance)` : 'Place Order')}</span>
                        </div>
                    )}
                </button>
            </div>
        </div>
    );
}
