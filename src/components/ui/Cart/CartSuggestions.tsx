"use client";

import React, { useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useProducts } from '@/hooks/useFirestore';
import { useCart } from '@/contexts/CartContext';
import styles from './CartSuggestions.module.css';

const MAX_SUGGESTIONS = 6;

/** "You may also like" row for the cart drawer: in-stock products not already in the cart. */
export default function CartSuggestions() {
    const { products } = useProducts(true);
    const { cartItems, addToCart, setIsCartOpen } = useCart();

    const suggestions = useMemo(() => {
        const inCart = new Set(cartItems.map(i => i.productId || i.id));
        return products
            .filter(p => !inCart.has(p.id) && p.status !== 'Out of Stock' && p.isActive !== false)
            .sort((a, b) =>
                Number(!!b.isTopProduct) - Number(!!a.isTopProduct) ||
                (b.salesCount || 0) - (a.salesCount || 0)
            )
            .slice(0, MAX_SUGGESTIONS);
    }, [products, cartItems]);

    if (suggestions.length === 0) return null;

    return (
        <section className={styles.wrap} aria-label="Suggested products">
            <h4 className={styles.title}>You may also like</h4>
            <div className={styles.row}>
                {suggestions.map(p => {
                    const img = p.imageURL || p.image || p.imageURLs?.[0] || '/Logo Munch Tokri.png';
                    const hasVariants = Array.isArray((p as any).variants) && (p as any).variants.length > 0;
                    const baseWeight = p.baseWeight || (p.stock ? Number(String(p.stock).replace(/[^0-9]/g, '')) || 100 : 100);
                    const href = `/product/${p.id}`;

                    return (
                        <div key={p.id} className={styles.card}>
                            <Link href={href} className={styles.imgLink} onClick={() => setIsCartOpen(false)}>
                                <Image src={img} alt={p.name} width={120} height={90} className={styles.img} />
                            </Link>
                            <Link href={href} className={styles.name} onClick={() => setIsCartOpen(false)}>
                                {p.name}
                            </Link>
                            <div className={styles.bottom}>
                                <span className={styles.price}>₹{p.price}</span>
                                {hasVariants ? (
                                    <Link href={href} className={styles.addBtn} onClick={() => setIsCartOpen(false)}>
                                        View
                                    </Link>
                                ) : (
                                    <button
                                        type="button"
                                        className={styles.addBtn}
                                        aria-label={`Add ${p.name} to cart`}
                                        onClick={() =>
                                            addToCart({
                                                id: p.id,
                                                productId: p.id,
                                                name: p.name,
                                                price: p.price,
                                                originalPrice: p.originalPrice,
                                                category: p.category || 'General',
                                                imageURL: img,
                                                maxStock: 5000,
                                                baseWeight,
                                            }, baseWeight, true)
                                        }
                                    >
                                        <Plus size={14} strokeWidth={3} /> Add
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
