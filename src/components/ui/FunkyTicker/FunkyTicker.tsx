import React from 'react';
import styles from './FunkyTicker.module.css';

interface FunkyTickerProps {
    /** Phrases on the front (yellow) ribbon. */
    front: string[];
    /** Phrases on the back (red) ribbon, scrolling the other way. */
    back: string[];
    className?: string;
}

/**
 * Two crossed, tilted brand ribbons with seamless scrolling text.
 * Each group repeats its phrases enough to cover wide screens and is
 * rendered twice so the -50% loop never shows a gap.
 */
export default function FunkyTicker({ front, back, className }: FunkyTickerProps) {
    const track = (items: string[]) => {
        const group = Array.from({ length: 4 }, () => items).flat();
        return (
            <div className={styles.track}>
                {[0, 1].map((g) => (
                    <div className={styles.group} key={g}>
                        {group.map((t, i) => (
                            <span key={i}>
                                {t}
                                <i>✺</i>
                            </span>
                        ))}
                    </div>
                ))}
            </div>
        );
    };

    return (
        <div className={`${styles.band} ${className ?? ''}`} aria-hidden="true">
            <div className={`${styles.ribbon} ${styles.back}`}>{track(back)}</div>
            <div className={`${styles.ribbon} ${styles.front}`}>{track(front)}</div>
        </div>
    );
}
