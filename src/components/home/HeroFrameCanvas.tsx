"use client";

import React, { useEffect, useRef } from 'react';
import { MotionValue, useMotionValueEvent } from 'framer-motion';

/**
 * Scroll-scrubbed hero "video": draws a pre-extracted image sequence
 * (public/hero-frames/{desktop,mobile}/001.webp ... NNN.webp) onto a canvas,
 * picking the frame from the scroll progress (0..1).
 *
 * Smoothness:
 *  - the shown position eases toward the scroll position (no jumps on fast
 *    wheel ticks), and
 *  - between two neighbouring frames it cross-fades, so motion looks continuous.
 *
 * Frames were exported from /herovideo.mp4 with ffmpeg:
 *   desktop: -vf "fps=240/18.5,scale=1920:-2:flags=lanczos" -frames:v 240 -c:v libwebp -quality 66
 *   mobile:  -vf "fps=240/18.5,crop=608:1080,scale=540:960" -frames:v 240 -c:v libwebp -quality 60
 */
const FRAME_COUNT = 240;
const MOBILE_BREAKPOINT = 768;
/** 0..1 — how much of the remaining distance to cover per animation frame. */
const EASE = 0.12;
/**
 * On landscape screens the opening frames are zoomed slightly and pushed right
 * so the product isn't hidden behind the headline. The offset eases back to
 * centre over the first SHIFT_UNTIL of the sequence (the text has faded by then).
 */
const SHIFT_ZOOM = 1.14;
const SHIFT_CENTER_X = 0.66;
const SHIFT_UNTIL = 0.12;

type FrameSet = 'desktop' | 'mobile';

const frameSrc = (set: FrameSet, i: number) =>
    `/hero-frames/${set}/${String(i + 1).padStart(3, '0')}.webp`;

interface Props {
    progress: MotionValue<number>;
    className?: string;
}

export default function HeroFrameCanvas({ progress, className }: Props) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const framesRef = useRef<(HTMLImageElement | null)[]>([]);
    /** Target position (fractional frame index) from scroll. */
    const targetRef = useRef(0);
    /** Position currently on screen (eases toward target). */
    const shownRef = useRef(0);
    const lastDrawnRef = useRef(-1);
    const rafRef = useRef<number | null>(null);

    /** Nearest loaded frame at or before i (falls back forward if none). */
    const frameAt = (i: number) => {
        const frames = framesRef.current;
        for (let k = i; k >= 0; k--) if (frames[k]) return frames[k];
        for (let k = i + 1; k < frames.length; k++) if (frames[k]) return frames[k];
        return null;
    };

    const drawCover = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, cw: number, ch: number, pos: number) => {
        // 1 at the start of the sequence, 0 once past SHIFT_UNTIL (smoothstep).
        const landscape = cw / ch > 1.2;
        const t = Math.min(1, pos / ((FRAME_COUNT - 1) * SHIFT_UNTIL));
        const shift = landscape ? 1 - t * t * (3 - 2 * t) : 0;
        const zoom = 1 + (SHIFT_ZOOM - 1) * shift;
        const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight) * zoom;
        const w = img.naturalWidth * scale;
        const h = img.naturalHeight * scale;
        const centerX = 0.5 + (SHIFT_CENTER_X - 0.5) * shift;
        // Keep the image covering the canvas.
        const x = Math.min(0, Math.max(cw - w, cw * centerX - w / 2));
        ctx.drawImage(img, x, (ch - h) / 2, w, h);
    };

    const draw = (pos: number, force = false) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        // Quantise so tiny sub-pixel changes don't redraw.
        const key = Math.round(pos * 20) / 20;
        if (!force && key === lastDrawnRef.current) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const base = Math.floor(pos);
        const frac = pos - base;
        const a = frameAt(base);
        if (!a) return;
        const b = frac > 0.01 && base + 1 < FRAME_COUNT ? framesRef.current[base + 1] : null;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.globalAlpha = 1;
        drawCover(ctx, a, canvas.width, canvas.height, pos);
        if (b) {
            ctx.globalAlpha = frac;
            drawCover(ctx, b, canvas.width, canvas.height, pos);
            ctx.globalAlpha = 1;
        }
        lastDrawnRef.current = key;
    };

    const tick = () => {
        const target = targetRef.current;
        const shown = shownRef.current;
        const diff = target - shown;
        if (Math.abs(diff) < 0.02) {
            shownRef.current = target;
            draw(target);
            rafRef.current = null;
            return;
        }
        shownRef.current = shown + diff * EASE;
        draw(shownRef.current);
        rafRef.current = requestAnimationFrame(tick);
    };

    const kick = () => {
        if (rafRef.current == null) rafRef.current = requestAnimationFrame(tick);
    };

    useEffect(() => {
        let cancelled = false;
        let currentSet: FrameSet | null = null;

        const sizeCanvas = () => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const rect = canvas.getBoundingClientRect();
            canvas.width = Math.max(1, Math.round(rect.width * dpr));
            canvas.height = Math.max(1, Math.round(rect.height * dpr));
            draw(shownRef.current, true);
        };

        const loadSet = (set: FrameSet) => {
            currentSet = set;
            framesRef.current = new Array(FRAME_COUNT).fill(null);
            lastDrawnRef.current = -1;

            const loadOne = (i: number) =>
                new Promise<void>((resolve) => {
                    const img = new Image();
                    img.decoding = 'async';
                    img.onload = () => {
                        if (!cancelled && currentSet === set) {
                            framesRef.current[i] = img;
                            if (i === 0 || Math.abs(i - shownRef.current) < 2) draw(shownRef.current, true);
                        }
                        resolve();
                    };
                    img.onerror = () => resolve();
                    img.src = frameSrc(set, i);
                });

            // First frame immediately, then the rest a few at a time, in order.
            loadOne(0).then(async () => {
                let next = 1;
                const worker = async () => {
                    while (!cancelled && currentSet === set && next < FRAME_COUNT) {
                        await loadOne(next++);
                    }
                };
                await Promise.all(Array.from({ length: 6 }, worker));
            });
        };

        const pickSet = (): FrameSet => (window.innerWidth < MOBILE_BREAKPOINT ? 'mobile' : 'desktop');

        loadSet(pickSet());
        sizeCanvas();

        const onResize = () => {
            const set = pickSet();
            if (set !== currentSet) loadSet(set);
            sizeCanvas();
        };
        window.addEventListener('resize', onResize);
        return () => {
            cancelled = true;
            window.removeEventListener('resize', onResize);
            if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useMotionValueEvent(progress, 'change', (p) => {
        targetRef.current = Math.min(1, Math.max(0, p)) * (FRAME_COUNT - 1);
        kick();
    });

    return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
