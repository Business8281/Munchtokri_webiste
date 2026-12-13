"use client";

import React, { useEffect, useState } from 'react';
import { Check, Star, Zap, Shield, Loader2 } from 'lucide-react';
import JoinButton from './JoinButton';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';

interface MembershipPlan {
    id: string;
    name: string;
    price: number;
    priceLabel: string;
    tagline: string;
    razorpayPlanId: string;
    razorpayPaymentLink: string;
    benefits: string[];
    isLive: boolean;
}

export default function MembershipCard({ planId }: { planId?: string }) {
    const [plan, setPlan] = useState<MembershipPlan | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Live listener for membership plan
        const unsub = onSnapshot(doc(db, 'settings', 'membership'), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                if (data.plans && Array.isArray(data.plans)) {
                    const selected = planId 
                        ? data.plans.find((p: any) => p.id === planId)
                        : data.plans.find((p: any) => p.isLive);
                    setPlan(selected || data.plans[0]);
                } else if (data.price !== undefined) {
                    // Legacy format
                    setPlan({
                        id: 'default',
                        name: 'Munch Tokri Membership',
                        ...data
                    } as MembershipPlan);
                }
            }
            setLoading(false);
        }, (error) => {
            console.error("Error listening to membership plan:", error);
            setLoading(false);
        });

        return () => unsub();
    }, [planId]);

    if (loading) {
      return (
        <div className="w-full max-w-sm h-[500px] bg-white rounded-3xl border border-[#e9e3d8] shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)] flex flex-col items-center justify-center">
          <Loader2 className="animate-spin text-[var(--primary)]" size={32} />
          <p className="mt-4 text-zinc-500 font-medium">Loading membership info...</p>
        </div>
      );
    }

    if (!plan) return null;

    return (
        <div className="relative group max-w-sm w-full mx-auto">
            {/* Background Decorative element */}
            
            
            <div className="relative bg-white border border-[#e9e3d8] rounded-3xl overflow-hidden flex flex-col p-8 h-full min-h-[500px] shadow-[0_24px_60px_-24px_rgba(29,35,33,0.28)]">
                {/* Header */}
                <div className="flex justify-between items-center gap-3 mb-6">
                    <div className="min-w-0">
                        {plan.price > 0 && (
                            <div className="inline-flex items-center gap-1 mb-3 -rotate-2 bg-[var(--secondary)] text-white text-[11px] font-bold px-3 py-1.5 rounded-full border-2 border-[#0b3b3b] shadow-[3px_3px_0_#f4b41a] whitespace-nowrap">
                                <Zap size={10} fill="currentColor" />
                                <span>BEST VALUE</span>
                            </div>
                        )}
                        <h3 className="text-3xl font-bold text-[#1d2321] tracking-tight">{plan.name}</h3>
                        <p className="inline-block mt-2 px-2 py-0.5 bg-[#e2f2ee] border border-[#e9e3d8] rounded-full text-[#1d2321] font-bold tracking-widest text-[10px] uppercase">Membership</p>
                    </div>
                    <div className="flex-shrink-0">
                        <div className="h-12 w-12 rounded-full bg-[#fbf1dc] border border-[#e9e3d8] shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)] flex items-center justify-center">
                            <Star className="text-[#1d2321] fill-[#1d2321]" size={22} />
                        </div>
                    </div>
                </div>

                {/* Price */}
                <div className="mb-8 p-4 bg-[#eef7f6] border border-[#d6e9e7] rounded-2xl">
                    <div className="flex items-baseline">
                        <span className="text-5xl font-bold text-[var(--primary)] tracking-tight">₹{plan.price}</span>
                        <span className="text-[#1d2321] ml-2 font-bold">{plan.priceLabel}</span>
                    </div>
                    <p className="text-zinc-700 text-sm mt-2 font-semibold">{plan.tagline}</p>
                </div>

                {/* Benefits List */}
                <div className="space-y-4 mb-10 flex-grow">
                    {plan.benefits.map((benefit, index) => (
                        <div key={index} className="flex items-center gap-3">
                            <div className="h-6 w-6 bg-[#fbf1dc] border border-[#e9e3d8] rounded-full flex items-center justify-center flex-shrink-0">
                                <Check className="text-[#1d2321]" size={12} strokeWidth={4} />
                            </div>
                            <span className="text-[#1d2321] font-semibold"> {benefit} </span>
                        </div>
                    ))}
                </div>

                {/* Footer/CTA */}
                <div className="mt-auto space-y-4">
                    <JoinButton 
                        planId={plan.id}
                        paymentLink={plan.razorpayPaymentLink}
                        className="w-full py-4 text-lg bg-[var(--secondary)] text-white font-bold rounded-full border border-[#e9e3d8] shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)] hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-12px_rgba(29,35,33,0.2)] active:translate-x-1 active:translate-y-1 active:shadow-none transition-all" 
                    />
                    
                    <div className="flex items-center justify-center gap-2 text-xs text-zinc-600 font-bold uppercase tracking-wide">
                        <Shield size={12} />
                        <span>Secure Payment by Razorpay</span>
                    </div>
                </div>

            </div>
            
        </div>
    );
}
