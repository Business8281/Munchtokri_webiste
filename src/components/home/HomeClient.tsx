"use client";

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ShieldCheck, Leaf, Droplets, History, Sprout, Hammer, Star, ChevronLeft, ChevronRight, Mouse, ArrowRight, ChevronDown } from 'lucide-react';
import { motion, useScroll, useTransform, useMotionValue, useReducedMotion } from 'framer-motion';
import { useProducts } from '@/hooks/useFirestore';
import Button from '@/components/ui/Button/Button';
import ProductCard from '@/components/ui/Card/ProductCard';
import { Product } from '@/types';
import MembershipSection from '@/components/home/MembershipSection';
import HeroFrameCanvas from '@/components/home/HeroFrameCanvas';
import FunkyTicker from '@/components/ui/FunkyTicker/FunkyTicker';
import styles from '@/app/(public)/page.module.css';

const featureIcons: Record<string, React.ReactNode> = {
    "NO PRESERVATIVES": <ShieldCheck size={24} />,
    "NO PALM OIL": <Leaf size={24} />,
    "RICE BRAN OIL": <Droplets size={24} />,
    "60+ YEARS HERITAGE": <History size={24} />,
    "NATURAL INGREDIENTS": <Sprout size={24} />,
    "HANDCRAFTED QUALITY": <Hammer size={24} />
};

const testimonials = [
    { name: "Srinivasa Murthy", role: "Malleswaram Resident", review: "The taste of Hurigalu here takes me back to my childhood. Authentic and fresh every time!" },
    { name: "Laxmi Rao", role: "Home Maker", review: "I love their Mixture. It's not oily like others and the spices are perfectly balanced." },
    { name: "Prakash Raj", role: "Software Engineer", review: "Great snacks for the office. The Masoor Dhamaka is my absolute favorite!" },
    { name: "Vinutha S.", role: "Teacher", review: "Quality ingredients and traditional taste. Best snacks in Bangalore, hands down." },
    { name: "Girish Karnad", role: "Cultural Historian", review: "Hurigalu Angadi is a part of our heritage. Glad they are keeping the tradition alive." },
    { name: "Anupama Hegde", role: "Food Blogger", review: "If you want real Karnataka snacks, this is the place. Their Sabu Dana Puff is so light and tasty." },
    { name: "Venkatramana K.", role: "Retired Officer", review: "Been buying from here for 40 years. The quality has never changed. Highly recommended." },
    { name: "Kavitha Gowda", role: "Student", review: "Affordable and delicious! The Corn Craze is addictive. Love the packaging too." },
    { name: "Raghavendra Rao", role: "Banker", review: "Perfect for tea time. Their snacks are crunchy and full of flavor. My kids love it." },
    { name: "Sudha Murthy", role: "Writer", review: "Simple, honest, and traditional. Exactly how Bangalore's heritage snacks should be." },
    { name: "Manjunath Swamy", role: "Business Owner", review: "Consistent taste and great service. We order in bulk for all our family functions." },
    { name: "Deepa Narayan", role: "Artist", review: "The Red Roast Hurigalu is unique and very healthy. Best snacking option for fitness lovers." }
];

interface HomeClientProps {
    bestSellers: Product[];
}

export default function HomeClient({ bestSellers }: HomeClientProps) {
    const { products: liveProducts, loading } = useProducts(true);
    const [products, setProducts] = useState<Product[]>(() =>
        bestSellers.filter(p => p.isActive !== false && p.status !== 'Inactive')
    );
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Scroll-driven hero: the video starts as an inset rounded frame and grows to full-bleed,
    // the headline drifts away and a short caption takes its place.
    const heroScrollRef = useRef<HTMLElement>(null);
    const reduceMotion = useReducedMotion();
    const { scrollYProgress: heroProgress } = useScroll({
        target: heroScrollRef,
        offset: ['start start', 'end end'],
    });
    const [heroInsetStart, setHeroInsetStart] = useState({ top: 132, side: 24, bottom: 24, radius: 28 });
    // Mirror of heroInsetStart as a motion value, so the clip recomputes as soon as
    // the header is measured (a plain useTransform output range only updates on scroll).
    const insetTopMV = useMotionValue(heroInsetStart.top);
    const insetSideMV = useMotionValue(heroInsetStart.side);
    const insetBottomMV = useMotionValue(heroInsetStart.bottom);
    const insetRadiusMV = useMotionValue(heroInsetStart.radius);
    useEffect(() => {
        insetTopMV.set(heroInsetStart.top);
        insetSideMV.set(heroInsetStart.side);
        insetBottomMV.set(heroInsetStart.bottom);
        insetRadiusMV.set(heroInsetStart.radius);
    }, [heroInsetStart, insetTopMV, insetSideMV, insetBottomMV, insetRadiusMV]);
    useEffect(() => {
        // Start the frame just below the fixed header (announcement bar + nav),
        // measured live because its height varies with screen size and fonts.
        const header = document.querySelector('header');
        const update = () => {
            const mobile = window.innerWidth < 768;
            const headerH = header ? Math.ceil(header.getBoundingClientRect().height) : (mobile ? 112 : 136);
            setHeroInsetStart(mobile
                ? { top: headerH, side: 0, bottom: 0, radius: 0 }
                : { top: headerH + 16, side: 24, bottom: 24, radius: 28 });
        };
        update();
        window.addEventListener('resize', update);
        const ro = header && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
        if (header && ro) ro.observe(header);
        return () => {
            window.removeEventListener('resize', update);
            ro?.disconnect();
        };
    }, []);
    const heroClip = useTransform(
        [heroProgress, insetTopMV, insetSideMV, insetBottomMV, insetRadiusMV],
        ([p, top, side, bottom, radius]: number[]) => {
            const k = 1 - Math.min(1, Math.max(0, p / 0.12)); // 1 at top → 0 once expanded
            return `inset(${top * k}px ${side * k}px ${bottom * k}px ${side * k}px round ${radius * k}px)`;
        }
    );
    // The image sequence plays across almost the whole scroll track.
    const heroFrameProgress = useTransform(heroProgress, [0.02, 0.97], [0, 1]);
    const heroTextOpacity = useTransform(heroProgress, [0.06, 0.14], [1, 0]);
    const heroTextY = useTransform(heroProgress, [0, 0.14], [0, -80]);
    const heroCaptionOpacity = useTransform(heroProgress, [0.84, 0.92, 1], [0, 1, 1]);
    const heroCaptionY = useTransform(heroProgress, [0.84, 0.92], [40, 0]);
    const heroHintOpacity = useTransform(heroProgress, [0, 0.03], [1, 0]);

    useEffect(() => {
        if (!loading && liveProducts.length > 0) {
            // Filter to just 8 featured products for the home page carousel
            setProducts(liveProducts.slice(0, 8));
        }
    }, [liveProducts, loading]);

    const scroll = (direction: 'left' | 'right') => {
        if (scrollContainerRef.current) {
            const { scrollLeft, clientWidth } = scrollContainerRef.current;
            const scrollTo = direction === 'left'
                ? scrollLeft - clientWidth * 0.8
                : scrollLeft + clientWidth * 0.8;

            scrollContainerRef.current.scrollTo({
                left: scrollTo,
                behavior: 'smooth'
            });
        }
    };
    return (
        <main className={styles.main}>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "VideoObject",
                        "name": "Authentic Karnataka Snacks - Munch Tokri Since 1961",
                        "description": "Experience the heritage of handcrafted traditional snacks from Bangalore's iconic Hurigalu Angadi.",
                        "thumbnailUrl": [
                            "https://munchtokri.com/images/hero_snacks.png"
                        ],
                        "uploadDate": "2024-01-01T08:00:00+08:00",
                        "duration": "PT0M30S",
                        "contentUrl": "https://munchtokri.com/herovideo.webm",
                        "embedUrl": "https://munchtokri.com/",
                        "interactionStatistic": {
                            "@type": "InteractionCounter",
                            "interactionType": { "@type": "WatchAction" },
                            "userInteractionCount": 1024
                        }
                    })
                }}
            />
            <section
                ref={heroScrollRef}
                className={styles.heroScroll}
                style={{ '--hero-top': `${heroInsetStart.top}px` } as React.CSSProperties}
            >
                <div className={styles.heroSticky}>
                    <motion.div
                        className={styles.heroFrame}
                        style={reduceMotion ? undefined : { clipPath: heroClip }}
                    >
                        <HeroFrameCanvas progress={heroFrameProgress} className={styles.heroVideo} />
                        <div className={styles.heroOverlay}></div>

                        <motion.div
                            className={`${styles.heroContainer} container`}
                            style={reduceMotion ? undefined : { opacity: heroTextOpacity, y: heroTextY }}
                        >
                            <div className={styles.heroContent}>
                                <motion.span
                                    className={styles.heroEyebrow}
                                    initial={{ opacity: 0, y: 20 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.6 }}
                                >
                                    <i className={styles.heroEyebrowDot} aria-hidden="true" />
                                    <span>Established 1961 · Malleswaram<span className={styles.heroEyebrowCity}>, Bengaluru</span></span>
                                </motion.span>
                                <motion.h1
                                    className={styles.heroTitle}
                                    initial={{ opacity: 0, y: 30 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.8, delay: 0.2 }}
                                >
                                    Authentic<br /> <span className={styles.heroTitleMid}>Karnataka <em className={styles.heroSquiggle}>Snacks</em></span> <span className={styles.heroTitleAccent}>Since 1961</span>
                                </motion.h1>
                                <motion.p
                                    className={styles.heroDesc}
                                    initial={{ opacity: 0, y: 30 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.8, delay: 0.4 }}
                                >
                                    Handcrafted traditional snacks made with natural ingredients, roasted
                                    in fire breeze and backed by 60+ years of heritage.
                                </motion.p>
                                <motion.div
                                    className={styles.heroCtas}
                                    initial={{ opacity: 0, y: 30 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.8, delay: 0.6 }}
                                >
                                    <Link href="/shop" className={styles.heroCtaPrimary}>
                                        <span>Shop Now</span>
                                        <i className={styles.heroCtaIcon} aria-hidden="true"><ArrowRight size={18} /></i>
                                    </Link>
                                    <Link href="/combos" className={styles.heroCtaGhost}>
                                        Explore Combos
                                    </Link>
                                </motion.div>

                                {/* Spinning brand sticker */}
                                <motion.div
                                    className={styles.heroBadge}
                                    aria-hidden="true"
                                    initial={{ opacity: 0, scale: 0.6, rotate: -20 }}
                                    animate={{ opacity: 1, scale: 1, rotate: 0 }}
                                    transition={{ duration: 0.7, delay: 0.9, type: 'spring' }}
                                >
                                    <svg viewBox="0 0 200 200" className={styles.heroBadgeRing}>
                                        <defs>
                                            <path id="heroBadgeCircle" d="M100,100 m-70,0 a70,70 0 1,1 140,0 a70,70 0 1,1 -140,0" />
                                        </defs>
                                        <circle cx="100" cy="100" r="95" fill="#e31e24" stroke="#0b3b3b" strokeWidth="4" />
                                        <circle cx="100" cy="100" r="52" fill="#f4b41a" stroke="#0b3b3b" strokeWidth="3" />
                                        <text fill="#fff" fontSize="17" fontWeight="800" letterSpacing="3">
                                            <textPath href="#heroBadgeCircle">60+ YEARS OF CRUNCH ✺ FIRE ROASTED ✺</textPath>
                                        </text>
                                    </svg>
                                    <span className={styles.heroBadgeCenter}>
                                        <small>since</small>
                                        1961
                                    </span>
                                </motion.div>
                            </div>

                        </motion.div>

                        {!reduceMotion && (
                            <motion.div className={styles.heroCaption} style={{ opacity: heroCaptionOpacity, y: heroCaptionY }}>
                                <span>Roasted fresh.</span>
                                <span>Packed with 60+ years of crunch.</span>
                            </motion.div>
                        )}

                        {!reduceMotion && (
                            <motion.div className={styles.scrollHint} style={{ opacity: heroHintOpacity }} aria-hidden="true">
                                <Mouse size={18} className={styles.scrollHintMouse} />
                                <span>Scroll</span>
                                <span className={styles.scrollHintPhone}>
                                    Scroll to explore <ChevronDown size={16} strokeWidth={3} />
                                </span>
                            </motion.div>
                        )}
                    </motion.div>
                </div>
            </section>

            {/* Funky crossed ribbons */}
            <FunkyTicker
                className={styles.homeTicker}
                front={['Stay Munchy', 'Crunch Loud', 'Snack Happy', 'Since 1961']}
                back={['Fire Roasted', 'Made in Bengaluru', 'Fresh Batches', 'Pure Crunch']}
            />

            {/* Best Sellers */}
            <section className={styles.bestSellers}>
                <div className="container">
                    <motion.div
                        className={styles.sectionHeader}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.6 }}
                    >
                        <h2 className={styles.sectionTitle}>Best Sellers</h2>
                        <Link href="/shop" className={styles.viewAll}>View all products →</Link>
                    </motion.div>
                    <motion.p
                        className={styles.sectionSubtitle}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.6, delay: 0.1 }}
                    >
                        Our most loved traditional delicacies, fresh from the roastery.
                    </motion.p>

                    <motion.div
                        className={styles.carouselContainer}
                        initial={{ opacity: 0, scale: 0.98 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.8 }}
                    >
                        <button
                            className={`${styles.navBtn} ${styles.prevBtn}`}
                            onClick={() => scroll('left')}
                            aria-label="Previous products"
                        >
                            <ChevronLeft size={24} />
                        </button>

                        <div className={styles.productCarousel} ref={scrollContainerRef}>
                            {products.length > 0 ? (
                                products.map((product) => (
                                    <div key={product.id} className={styles.carouselItem}>
                                        <ProductCard {...product} />
                                    </div>
                                ))
                            ) : (
                                <div style={{ textAlign: 'center', padding: '3rem', color: '#64748b', width: '100%' }}>
                                    Live products coming soon! Check back later.
                                </div>
                            )}
                        </div>

                        <button
                            className={`${styles.navBtn} ${styles.nextBtn}`}
                            onClick={() => scroll('right')}
                            aria-label="Next products"
                        >
                            <ChevronRight size={24} />
                        </button>
                    </motion.div>
                </div>
            </section>

            {/* Build Your Mixture Section */}
            <section className={styles.buildMix}>
                <div className={`${styles.buildMixContainer} container`}>
                    <motion.div
                        className={styles.buildMixContent}
                        initial={{ opacity: 0, x: -30 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.8 }}
                    >
                        <span className={styles.heroLabel}>NEW EXPERIENCE</span>
                        <h2 className={styles.sectionTitle}>Build Your <span>Own Mixture</span></h2>
                        <p>
                            Why settle for standard when you can create a masterpiece?
                            Choose from over 20+ authentic ingredients—from spicy boondi to
                            roasted cashews—and craft a mixture that&apos;s uniquely yours.
                        </p>
                        <ul className={styles.buildMixFeatures}>
                            <motion.li
                                initial={{ opacity: 0, x: -10 }}
                                whileInView={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.2 }}
                            >✓ Choose Your Ingredients</motion.li>
                            <motion.li
                                initial={{ opacity: 0, x: -10 }}
                                whileInView={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.3 }}
                            >✓ Control the Proportions</motion.li>
                            <motion.li
                                initial={{ opacity: 0, x: -10 }}
                                whileInView={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.4 }}
                            >✓ Freshly Mixed for You</motion.li>
                        </ul>
                        <div className={styles.heroBtns}>
                            <Link href="/build-mixture">
                                <Button variant="primary" size="lg">Start Building Your Mix</Button>
                            </Link>
                        </div>
                    </motion.div>
                    <motion.div
                        className={styles.buildMixImage}
                        initial={{ opacity: 0, x: 30, scale: 0.95 }}
                        whileInView={{ opacity: 1, x: 0, scale: 1 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.8 }}
                    >
                        <Image
                            src="/mixture_banner.png"
                            alt="Custom Mixture Ingredients"
                            className={styles.bannerImg}
                            width={800}
                            height={600}
                            priority
                            sizes="(max-width: 768px) 100vw, 50vw"
                            style={{ width: '100%', height: 'auto' }}
                        />
                    </motion.div>
                </div>
            </section>

            {/* Snack Combos Section */}
            <section className={styles.combos}>
                <div className={`${styles.combosContainer} container`}>
                    <motion.div
                        className={styles.combosImage}
                        initial={{ opacity: 0, x: -30, scale: 0.95 }}
                        whileInView={{ opacity: 1, x: 0, scale: 1 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.8 }}
                    >
                        <Image
                            src="/images/combo.png"
                            alt="Curated Snack Combos"
                            className={styles.comboImg}
                            width={800}
                            height={600}
                            sizes="(max-width: 768px) 100vw, 50vw"
                            style={{ width: '100%', height: 'auto' }}

                        />
                    </motion.div>
                    <motion.div
                        className={styles.combosContent}
                        initial={{ opacity: 0, x: 30 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.8 }}
                    >
                        <span className={styles.heroLabel}>CURATED FOR YOU</span>
                        <h2 className={styles.sectionTitle}>Snack Combos – <span>Perfect for Sharing</span></h2>
                        <p>
                            Our handpicked snack combinations are curated to give you a complete taste of Bangalore&apos;s roastery heritage. From festive boxes to everyday munching packs, find your perfect match.
                        </p>
                        <ul className={styles.buildMixFeatures}>
                            <motion.li initial={{ opacity: 0, x: 10 }} whileInView={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 }}>✓ Curated Selections</motion.li>
                            <motion.li initial={{ opacity: 0, x: 10 }} whileInView={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 }}>✓ Great Value Packs</motion.li>
                            <motion.li initial={{ opacity: 0, x: 10 }} whileInView={{ opacity: 1, x: 0 }} transition={{ delay: 0.4 }}>✓ Gift-Ready Packaging</motion.li>
                        </ul>
                        <div className={styles.heroBtns}>
                            <Link href="/combos">
                                <Button variant="primary" size="lg">Explore Snack Combos</Button>
                            </Link>
                        </div>
                    </motion.div>
                </div>
            </section>

            {/* Membership Integration */}
            <MembershipSection />

            {/* Heritage Section */}
            <section className={styles.heritage}>
                <div className={`${styles.heritageContainer} container`}>
                    <motion.div
                        className={styles.heritageImage}
                        initial={{ opacity: 0, scale: 0.9, rotate: -2 }}
                        whileInView={{ opacity: 1, scale: 1, rotate: 0 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 1 }}
                    >
                        <Image
                            src="/images/angadi_shop.png"
                            alt="Vintage Malleswaram Shop 1961"
                            className={styles.heritageImg}
                            width={800}
                            height={600}
                            sizes="(max-width: 768px) 100vw, 50vw"
                            style={{ width: '100%', height: 'auto' }}

                        />
                    </motion.div>
                    <motion.div
                        className={styles.heritageContent}
                        initial={{ opacity: 0, y: 30 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, margin: "-100px" }}
                        transition={{ duration: 0.8 }}
                    >
                        <h2 className={styles.sectionTitle}>From a 10×4 ft shop in Malleswaram...</h2>
                        <p>
                            In 1961, Hurigalu Angadi began as a small dream in a modest 10x4
                            feet stall in the heart of Malleswaram, Bangalore. Our founder,
                            driven by his passion for authentic tastes, spent years perfecting
                            the art of roasting nuts and spices.
                        </p>
                        <p>
                            Today, we are a beloved heritage brand, but our methods remain
                            unchanged. Every snack is still handcrafted with the same love,
                            using traditional snacks that have been passed down through
                            three generations.
                        </p>
                        <div className={styles.stats}>
                            <motion.div
                                className={styles.stat}
                                initial={{ opacity: 0, scale: 0.5 }}
                                whileInView={{ opacity: 1, scale: 1 }}
                                transition={{ delay: 0.2, type: "spring", stiffness: 100 }}
                            >
                                <strong>60+</strong>
                                <span>Years</span>
                            </motion.div>
                            <motion.div
                                className={styles.stat}
                                initial={{ opacity: 0, scale: 0.5 }}
                                whileInView={{ opacity: 1, scale: 1 }}
                                transition={{ delay: 0.4, type: "spring", stiffness: 100 }}
                            >
                                <strong>1M+</strong>
                                <span>Happy Customers</span>
                            </motion.div>
                            <motion.div
                                className={styles.stat}
                                initial={{ opacity: 0, scale: 0.5 }}
                                whileInView={{ opacity: 1, scale: 1 }}
                                transition={{ delay: 0.6, type: "spring", stiffness: 100 }}
                            >
                                <strong>50+</strong>
                                <span>Social Venues</span>
                            </motion.div>
                        </div>
                    </motion.div>
                </div>
            </section>

            {/* Why Choose Us */}
            <section className={styles.features}>
                <div className="container">
                    <motion.h2
                        className={styles.sectionTitle}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                    >Why Choose Us</motion.h2>
                    <div className={styles.featureGrid}>
                        {Object.keys(featureIcons).map((feature, i) => (
                            <motion.div
                                key={i}
                                className={styles.featureItem}
                                initial={{ opacity: 0, y: 30 }}
                                whileInView={{ opacity: 1, y: 0 }}
                                viewport={{ once: true }}
                                transition={{ delay: i * 0.1 }}
                            >
                                <div className={styles.featureIcon}>
                                    {featureIcons[feature]}
                                </div>
                                <span>{feature}</span>
                            </motion.div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Testimonials */}
            <section className={styles.testimonials}>
                <div className="container">
                    <motion.h2
                        className={styles.sectionTitle}
                        initial={{ opacity: 0, y: 20 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                    >What Our Customers Say</motion.h2>
                    <div className={styles.testimonialGrid}>
                        {testimonials.map((t, i) => (
                            <motion.div
                                key={i}
                                className={styles.testimonialCard}
                                initial={{ opacity: 0, x: 50 }}
                                whileInView={{ opacity: 1, x: 0 }}
                                viewport={{ once: true }}
                                transition={{ delay: i * 0.1 }}
                            >
                                <div className={styles.stars}>
                                    {[...Array(5)].map((_, starI) => (
                                        <Star key={starI} size={16} fill="currentColor" />
                                    ))}
                                </div>
                                <p>&quot;{t.review}&quot;</p>
                                <div className={styles.user}>
                                    <div>
                                        <strong>{t.name}</strong>
                                        <span>{t.role}</span>
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                </div>
            </section>

            {/* CTA Section */}
            <section className={styles.cta}>
                <div className="container">
                    <motion.div
                        className={styles.ctaBox}
                        initial={{ opacity: 0, scale: 0.9 }}
                        whileInView={{ opacity: 1, scale: 1 }}
                        viewport={{ once: true }}
                        transition={{ duration: 0.6 }}
                    >
                        <h2>Taste Tradition Today</h2>
                        <p>Fresh batches delivered straight from our traditional kitchen to your doorstep.</p>
                        <Button variant="ghost" size="lg" className={styles.ctaBtn}>Order Now</Button>
                    </motion.div>
                </div>
            </section>
        </main>
    );
}
