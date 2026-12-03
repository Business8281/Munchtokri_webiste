"use client";

import React from 'react';
import { Loader2 } from 'lucide-react';
import styles from './RazorpayMagicCheckoutWidget.module.css';

interface RazorpayMagicCheckoutWidgetProps {
    onBuyNow: () => void;
    disabled?: boolean;
    loading?: boolean;
    buttonText?: string;
    showProtectionBar?: boolean;
}

export default function RazorpayMagicCheckoutWidget({
    onBuyNow,
    disabled = false,
    loading = false,
    buttonText = "Pay Online (Full Amount)",
}: RazorpayMagicCheckoutWidgetProps) {
    return (
        <div className={styles.container}>
            {/* Pitch-Black Buy Now Button (Magic Checkout) */}
            <button
                type="button"
                className={styles.buyNowButton}
                onClick={onBuyNow}
                disabled={disabled || loading}
            >
                {loading ? (
                    <>
                        <Loader2 className="animate-spin" size={20} />
                        <span>Opening Magic Checkout...</span>
                    </>
                ) : (
                    <>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className={styles.boltIcon}>
                            <path d="M13 1L3 13.5H10.5L6 23L19 9.5H11.5L14.5 1H13Z" fill="#ffffff" />
                        </svg>
                        <span>{buttonText}</span>
                    </>
                )}
            </button>

            {/* Secured by Razorpay Footer */}
            <div className={styles.securedFooter}>
                <span className={styles.securedText}>Secured by</span>
                <img
                    src="/razorpay.svg"
                    alt="Razorpay"
                    className={styles.razorpayLogo}
                />
            </div>
        </div>
    );
}
