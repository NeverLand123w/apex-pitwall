// apps/web/src/components/TouchControls.tsx
"use client";

import { useEffect, useState } from "react";
import type { TouchControlState } from "@/engine/input";

interface TouchControlsProps {
    visible: boolean;
    onChange: (partial: Partial<TouchControlState>) => void;
}

function HoldPad({
    label,
    sub,
    className,
    activeClass,
    onActiveChange,
}: {
    label: string;
    sub?: string;
    className: string;
    activeClass: string;
    onActiveChange: (pressed: boolean) => void;
}) {
    const [pressed, setPressed] = useState(false);

    const release = () => {
        setPressed(false);
        onActiveChange(false);
    };

    return (
        <button
            type="button"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                setPressed(true);
                onActiveChange(true);
            }}
            onPointerUp={(e) => {
                e.preventDefault();
                release();
            }}
            onPointerCancel={release}
            onLostPointerCapture={release}
            className={`touch-none select-none flex flex-col items-center justify-center rounded-2xl border-2 font-mono font-black backdrop-blur-xs transition-transform ${pressed ? `${activeClass} scale-95` : className
                }`}
        >
            <span className="leading-none">{label}</span>
            {sub && <span className="mt-1 text-[10px] font-bold tracking-wider opacity-80">{sub}</span>}
        </button>
    );
}

export function TouchControls({ visible, onChange }: TouchControlsProps) {
    const [isPortrait, setIsPortrait] = useState(false);
    const [dismissedTip, setDismissedTip] = useState(false);

    useEffect(() => {
        const check = () => setIsPortrait(window.innerHeight > window.innerWidth);
        check();
        window.addEventListener("resize", check);
        return () => window.removeEventListener("resize", check);
    }, []);

    // Release any held touch buttons if overlay hides (e.g., pit menu or pause opens)
    useEffect(() => {
        if (!visible) {
            onChange({
                steerLeft: false,
                steerRight: false,
                throttle: false,
                brake: false,
                ersBoost: false,
            });
        }
    }, [visible, onChange]);

    if (!visible) return null;

    return (
        <div className="pointer-events-none fixed inset-0 z-30 select-none">
            {/* Gentle Dismissible Landscape Suggestion in Portrait Mode */}
            {isPortrait && !dismissedTip && (
                <div className="pointer-events-auto absolute top-28 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/40 bg-[#12161c]/90 px-3.5 py-1.5 font-mono text-[11px] text-amber-200 shadow-lg">
                    <span>Rotate sideways for wider view</span>
                    <button
                        type="button"
                        onClick={() => setDismissedTip(true)}
                        className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* LEFT THUMB: STEERING */}
            <div
                className="pointer-events-auto absolute bottom-4 left-4 flex items-center gap-3"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
                <HoldPad
                    label="◀"
                    className="h-20 w-20 border-white/25 bg-[#12161c]/65 text-2xl text-white"
                    activeClass="h-20 w-20 border-sky-400 bg-sky-500/45 text-2xl text-white"
                    onActiveChange={(v) => onChange({ steerLeft: v })}
                />
                <HoldPad
                    label="▶"
                    className="h-20 w-20 border-white/25 bg-[#12161c]/65 text-2xl text-white"
                    activeClass="h-20 w-20 border-sky-400 bg-sky-500/45 text-2xl text-white"
                    onActiveChange={(v) => onChange({ steerRight: v })}
                />
            </div>

            {/* RIGHT THUMB: ERS + BRAKE + GAS */}
            <div
                className="pointer-events-auto absolute bottom-4 right-4 flex flex-col items-end gap-2.5"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
                <HoldPad
                    label="ERS"
                    sub="BOOST"
                    className="h-12 w-24 border-sky-400/45 bg-sky-500/20 text-xs text-sky-200"
                    activeClass="h-12 w-24 border-sky-300 bg-sky-400/65 text-xs text-zinc-950"
                    onActiveChange={(v) => onChange({ ersBoost: v })}
                />

                <div className="flex items-end gap-3">
                    <HoldPad
                        label="BRK"
                        className="h-20 w-18 border-red-500/50 bg-red-600/25 text-sm text-red-100"
                        activeClass="h-20 w-18 border-red-400 bg-red-600/70 text-sm text-white"
                        onActiveChange={(v) => onChange({ brake: v })}
                    />
                    <HoldPad
                        label="GAS"
                        className="h-24 w-20 border-emerald-400/55 bg-emerald-500/25 text-sm text-emerald-100"
                        activeClass="h-24 w-20 border-emerald-300 bg-emerald-500/75 text-sm text-zinc-950"
                        onActiveChange={(v) => onChange({ throttle: v })}
                    />
                </div>
            </div>
        </div>
    );
}