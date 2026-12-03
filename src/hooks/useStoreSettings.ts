"use client";

import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export type CodMode = 'partial' | 'full' | 'none';

export interface StoreSettingsState {
    shippingRate: number;
    freeShippingThreshold: number;
    codPrice: number;
    enableCOD: boolean;
    enablePartialCOD: boolean;
    enableFullCOD: boolean;
    enableFlatRateShipping: boolean;
    enableShiprocket: boolean;
    enableVelocity: boolean;
    codMode: CodMode;
}

const DEFAULT_STORE_SETTINGS: StoreSettingsState = {
    shippingRate: 80,
    freeShippingThreshold: 450,
    codPrice: 50,
    enableCOD: true,
    enablePartialCOD: true,
    enableFullCOD: false,
    enableFlatRateShipping: true,
    enableShiprocket: true,
    enableVelocity: true,
    codMode: 'partial',
};

export function resolveCodMode(data: Record<string, any> | null | undefined): CodMode {
    if (!data) return 'partial';
    if (data.enableFullCOD === true) return 'full';
    if (data.enablePartialCOD === true) return 'partial';
    if (data.enablePartialCOD === false && data.enableFullCOD === false) return 'none';
    if (data.enableCOD === false) return 'none';
    return 'partial';
}

export function useStoreSettings() {
    const [settings, setSettings] = useState<StoreSettingsState>(DEFAULT_STORE_SETTINGS);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const unsub = onSnapshot(
            doc(db, 'settings', 'store'),
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    const codMode = resolveCodMode(data);
                    setSettings({
                        shippingRate: data.shippingRate !== undefined ? Number(data.shippingRate) : 80,
                        freeShippingThreshold: data.freeShippingThreshold !== undefined ? Number(data.freeShippingThreshold) : 450,
                        codPrice: data.codPrice !== undefined ? Number(data.codPrice) : 50,
                        enableCOD: codMode !== 'none',
                        enablePartialCOD: codMode === 'partial',
                        enableFullCOD: codMode === 'full',
                        enableFlatRateShipping: data.enableFlatRateShipping !== false,
                        enableShiprocket: data.enableShiprocket !== false,
                        enableVelocity: data.enableVelocity !== false,
                        codMode,
                    });
                }
                setLoading(false);
            },
            () => {
                setLoading(false);
            }
        );

        return () => unsub();
    }, []);

    return { settings, loading };
}
