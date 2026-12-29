// apps/web/src/components/TouchControls.tsx
"use client";

import { useEffect, useState } from "react";
import type { TouchControlState } from "@/engine/input";

interface TouchControlsProps {
    visible: boolean;
    onChange: (partial: Partial<TouchControlState>) => void;
}

function EdgePad({
    label,
    className,
    activeClass,
    onActiveChange,
}: {
    label: string;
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
            className={`touch-none select-none flex items-center justify-center rounded-xl border font-mono font-black transition-transform ${pressed ? `${activeClass} scale-95` : className
                }`}
        >
            {label}
        </button>
    );
}

export function TouchControls({ visible, onChange }: TouchControlsProps) {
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
            {/* BOTTOM-LEFT: Translucent Steering Pads */}
            <div
                className="pointer-events-auto absolute bottom-3 left-3 flex items-center gap-2"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
                <EdgePad
                    label="◀"
                    className="h-16 w-16 border-white/20 bg-black/30 text-xl text-white/85"
                    activeClass="h-16 w-16 border-sky-400 bg-sky-500/45 text-xl text-white"
                    onActiveChange={(v) => onChange({ steerLeft: v })}
                />
                <EdgePad
                    label="▶"
                    className="h-16 w-16 border-white/20 bg-black/30 text-xl text-white/85"
                    activeClass="h-16 w-16 border-sky-400 bg-sky-500/45 text-xl text-white"
                    onActiveChange={(v) => onChange({ steerRight: v })}
                />
            </div>

            {/* BOTTOM-RIGHT: Manual BRAKE + GAS + ERS */}
            <div
                className="pointer-events-auto absolute bottom-3 right-3 flex flex-col items-end gap-2"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
                <EdgePad
                    label="ERS"
                    className="h-10 w-16 border-sky-400/40 bg-sky-500/20 text-xs text-sky-200"
                    activeClass="h-10 w-16 border-sky-300 bg-sky-400/70 text-xs text-zinc-950"
                    onActiveChange={(v) => onChange({ ersBoost: v })}
                />

                <div className="flex items-end gap-2">
                    <EdgePad
                        label="BRK"
                        className="h-16 w-16 border-red-500/45 bg-red-600/25 text-xs text-red-100"
                        activeClass="h-16 w-16 border-red-400 bg-red-600/70 text-xs text-white"
                        onActiveChange={(v) => onChange({ brake: v })}
                    />
                    <EdgePad
                        label="GAS"
                        className="h-16 w-16 border-emerald-400/50 bg-emerald-500/25 text-xs text-emerald-100"
                        activeClass="h-16 w-16 border-emerald-300 bg-emerald-500/75 text-xs text-zinc-950"
                        onActiveChange={(v) => onChange({ throttle: v })}
                    />
                </div>
            </div>
        </div>
    );
}