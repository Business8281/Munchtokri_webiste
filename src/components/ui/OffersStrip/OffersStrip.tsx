"use client";

import React, { useEffect, useState } from 'react';
import { BadgePercent, Copy, Check } from 'lucide-react';
import styles from './OffersStrip.module.css';

interface Offer {
    code: string;
    summary: string;
    description: string;
}

// One fetch per page load, shared by the PDP and the cart drawer.
let offersCache: Promise<Offer[]> | null = null;

function loadOffers(): Promise<Offer[]> {
    if (!offersCache) {
        offersCache = fetch('/api/magic-checkout/promotions', { method: 'POST' })
            .then(r => (r.ok ? r.json() : { promotions: [] }))
            .then(d => (Array.isArray(d?.promotions) ? d.promotions : []) as Offer[])
            .catch(() => {
                offersCache = null;
                return [];
            });
    }
    return offersCache;
}

/** Lists the store's active public coupon codes with a copy button. Renders nothing if there are none. */
export default function OffersStrip({ className }: { className?: string }) {
    const [offers, setOffers] = useState<Offer[]>([]);
    const [copied, setCopied] = useState<string | null>(null);

    useEffect(() => {
        let alive = true;
        loadOffers().then(o => alive && setOffers(o));
        return () => { alive = false; };
    }, []);

    if (offers.length === 0) return null;

    const copy = async (code: string) => {
        try {
            await navigator.clipboard.writeText(code);
        } catch {
            /* clipboard blocked: the code is still visible to type */
        }
        setCopied(code);
        setTimeout(() => setCopied(c => (c === code ? null : c)), 1800);
    };

    return (
        <section className={`${styles.wrap} ${className || ''}`} aria-label="Available offers">
            <h4 className={styles.title}>
                <BadgePercent size={16} /> Offers for you
            </h4>
            <ul className={styles.list}>
                {offers.map(o => (
                    <li key={o.code} className={styles.offer}>
                        <div className={styles.info}>
                            <strong>{o.summary}</strong>
                            <span>{o.description}</span>
                        </div>
                        <button
                            type="button"
                            className={styles.code}
                            onClick={() => copy(o.code)}
                            aria-label={`Copy coupon code ${o.code}`}
                        >
                            <span>{o.code}</span>
                            {copied === o.code ? <Check size={13} strokeWidth={3} /> : <Copy size={13} />}
                        </button>
                    </li>
                ))}
            </ul>
            <p className={styles.hint}>Apply the code at checkout.</p>
        </section>
    );
}
