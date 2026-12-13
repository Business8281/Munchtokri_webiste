"use client";

import React, { useEffect, useState } from 'react';
import MembershipCard from '@/components/membership/MembershipCard';
import { Sparkles, ShieldCheck, Zap, Heart, Loader2, Edit3, Clock, Truck, Gift, Cake, Package } from 'lucide-react';
import Link from 'next/link';
import { useFirebase } from '@/contexts/FirebaseContext';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db, adminAuth } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';

interface MembershipPlan {
    id: string;
    name: string;
    price: number;
    priceLabel: string;
    tagline: string;
    razorpayPlanId: string;
    benefits: string[];
    isLive: boolean;
}

export default function MembershipSection() {
    const { auth } = useFirebase();
    const user = auth.currentUser;
    const [primaryPlan, setPrimaryPlan] = useState<MembershipPlan | null>(null);
    const [pageContent, setPageContent] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    const [isAdmin, setIsAdmin] = useState(false);

    useEffect(() => {
        // 1. Live listener for membership plans (to get pricing)
        const unsubSettings = onSnapshot(doc(db, 'settings', 'membership'), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                if (data.plans && Array.isArray(data.plans)) {
                    const live = data.plans.find((p: any) => p.isLive);
                    setPrimaryPlan(live || data.plans[0]);
                } else if (data.price !== undefined) {
                    setPrimaryPlan({ id: 'default', ...data } as MembershipPlan);
                }
            }
        }, (err) => {
            console.error('Membership settings listen error:', err);
        });

        // 2. Live listener for membership page content (Title, Desc, Benefits)
        const unsubPage = onSnapshot(doc(db, 'settings', 'membership_page'), (snap) => {
            if (snap.exists()) {
                setPageContent(snap.data());
            }
            setLoading(false);
        }, (err) => {
            console.error('Membership page settings listen error:', err);
            setLoading(false);
        });

        const unsubAdmin = onAuthStateChanged(adminAuth, (u) => {
            setIsAdmin(!!u);
        });

        return () => {
            unsubSettings();
            unsubPage();
            unsubAdmin();
        };
    }, []);

    const displayHero = pageContent?.hero || {
        label: "Exclusive Club",
        title: "The Ultimate \nSnacking Privilege",
        desc: `Join the Munch Tokri Club ${primaryPlan ? `for just ₹${primaryPlan.price}${primaryPlan.priceLabel}` : ''} and unlock a world of authentic flavors with VIP benefits.`
    };

    const defaultBenefits = [
        { title: "Free Delivery", desc: "On every single order, no limits.", icon: <Zap size={24} />, color: 'primary' },
        { title: "10% Extra Off", desc: "Stackable with existing offers.", icon: <ShieldCheck size={24} />, color: 'emerald' },
        { title: "Early Access", desc: "To new launches & combos.", icon: <Sparkles size={24} />, color: 'accent' },
        { title: "Priority Care", desc: "Direct VIP support line.", icon: <Heart size={24} />, color: 'secondary' },
    ];

    const displayBenefits = pageContent?.benefits?.slice(0, 4).map((b: any, i: number) => {
        const iconMap = [
            { icon: <Zap size={24} />, color: 'primary' },
            { icon: <ShieldCheck size={24} />, color: 'emerald' },
            { icon: <Sparkles size={24} />, color: 'accent' },
            { icon: <Heart size={24} />, color: 'secondary' },
            { icon: <Clock size={24} />, color: 'amber' },
            { icon: <Truck size={24} />, color: 'sky' },
            { icon: <Gift size={24} />, color: 'rose' },
            { icon: <Package size={24} />, color: 'indigo' },
            { icon: <Cake size={24} />, color: 'pink' },
        ];
        const style = iconMap[i % iconMap.length];
        return { ...b, icon: style.icon, className: style.color };
    }) || defaultBenefits;

    const getColorClass = (color: string) => {
        switch (color) {
            case 'emerald': return 'bg-[#e2f2ee] text-[#1d2321]';
            case 'accent': return 'bg-[#fbf1dc] text-[#1d2321]';
            case 'secondary': return 'bg-[var(--secondary)] text-white';
            case 'amber': return 'bg-[#fde8d6] text-[#1d2321]';
            case 'sky': return 'bg-[#e3eff6] text-[#1d2321]';
            case 'rose': return 'bg-[#fde6df] text-[#1d2321]';
            case 'indigo': return 'bg-[#eee9f7] text-[#1d2321]';
            case 'pink': return 'bg-[#fde6df] text-[#1d2321]';
            default: return 'bg-[var(--primary)] text-white';
        }
    };

    return (
        <section className="relative py-16 md:py-24 overflow-hidden bg-[#eef7f6]">
            {/* Background Decorative Elements */}
            

            <div className="container relative z-10">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-center">
                    {/* Left: Content */}
                    <div className="max-w-2xl animate-fade-in">
                        <div className="flex items-center gap-4 mb-8">
                            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white text-[#1d2321] text-xs font-bold uppercase tracking-widest border border-[#e9e3d8] shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)]">
                                <Sparkles size={14} className="animate-pulse" />
                                <span>{displayHero.label}</span>
                            </div>

                            {isAdmin && (
                                <Link 
                                    href="/admin/memberships?tab=page"
                                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/10 text-amber-600 text-[10px] font-bold uppercase tracking-wider border border-amber-500/20 hover:bg-amber-500 hover:text-white transition-all group/edit"
                                    title="Edit Membership Content"
                                >
                                    <Edit3 size={12} className="group-hover/edit:rotate-12 transition-transform" />
                                    <span>Edit Section</span>
                                </Link>
                            )}
                        </div>
                        
                        <h2 className="text-4xl md:text-7xl font-bold text-[#1d2321] mb-8 tracking-tight leading-[0.95]">
                            {displayHero.title.split('\n').map((line: string, i: number) => (
                                <React.Fragment key={i}>
                                    {i > 0 && <br />}
                                    {line.includes(' Privilege') ? (
                                        <>
                                            {line.replace(' Privilege', '')}
                                            <span className="inline-block mt-2 px-3 pb-1 bg-[var(--primary)] text-white border border-[#e9e3d8] rounded-2xl shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)]"> Privilege</span>
                                        </>
                                    ) : (
                                        line
                                    )}
                                </React.Fragment>
                            ))}
                        </h2>
                        
                        <p className="text-xl text-[#1d2321] mb-10 font-medium leading-relaxed max-w-xl whitespace-pre-line">
                            {displayHero.desc}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-10">
                            {displayBenefits.map((benefit: any, i: number) => (
                                <div key={i} className="flex items-start gap-4 p-4 rounded-2xl bg-white border border-[#e9e3d8] shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)] hover:-translate-y-1 transition-transform group">
                                    <div className={`h-12 w-12 rounded-full border border-[#e9e3d8] flex items-center justify-center flex-shrink-0 group-hover:-rotate-12 transition-transform ${getColorClass(benefit.className)}`}>
                                        {benefit.icon}
                                    </div>
                                    <div className="pt-1">
                                        <h4 className="font-extrabold text-[#1d2321] text-lg leading-tight">{benefit.title}</h4>
                                        <p className="text-sm text-zinc-700 mt-1">{benefit.desc}</p>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="flex flex-col sm:flex-row items-center gap-8">
                            {!user && (
                                <div className="flex items-center gap-3 text-[#1d2321] text-base font-semibold">
                                    <Link href="/login" className="font-extrabold underline decoration-[3px] decoration-[var(--secondary)] underline-offset-4">Sign in</Link> to check your status
                                </div>
                            )}
                            <Link href="/membership" className="mt-btn mt-btn--teal">
                                Explore All Plans <ArrowRight size={18} />
                            </Link>
                        </div>
                    </div>

                    {/* Right: Membership Card */}
                    <div className="relative flex justify-center lg:justify-end animate-fade-in" style={{ animationDelay: '0.2s' }}>
                        <div className="relative z-10 w-full max-w-[400px]">
                            {loading ? (
                                <div className="h-[500px] flex items-center justify-center bg-white rounded-3xl border border-[#e9e3d8] border-dashed">
                                    <Loader2 className="animate-spin text-[var(--primary)]" />
                                </div>
                            ) : (
                                <MembershipCard planId={primaryPlan?.id} />
                            )}
                        </div>
                        
                    </div>
                </div>
            </div>
        </section>
    );
}

const ArrowRight = ({ size, className }: { size: number, className?: string }) => (
    <svg 
        xmlns="http://www.w3.org/2000/svg" 
        width={size} 
        height={size} 
        viewBox="0 0 24 24" 
        fill="none" 
        stroke="currentColor" 
        strokeWidth="2" 
        strokeLinecap="round" 
        strokeLinejoin="round" 
        className={className}
    >
        <path d="M5 12h14m-7-7 7 7-7 7"/>
    </svg>
);
