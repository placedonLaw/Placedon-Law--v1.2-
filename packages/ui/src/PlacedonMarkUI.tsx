"use client";

import React, { useSyncExternalStore } from "react";

const TINTS = {
    sky: "#0ea5e9",
    violet: "#8b5cf6",
    amber: "#f59e0b",
    pink: "#ec4899",
    teal: "#14b8a6",
    indigo: "#6366f1",
} as const;

export type PlacedonMarkTint = keyof typeof TINTS;
export const PLACEDON_MARK_TINTS = Object.keys(TINTS) as PlacedonMarkTint[];

const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;

function subscribe(listener: () => void) {
    listeners.add(listener);
    if (!observer && typeof MutationObserver !== "undefined") {
        observer = new MutationObserver(() => listeners.forEach((notify) => notify()));
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }
    return () => {
        listeners.delete(listener);
        if (!listeners.size) {
            observer?.disconnect();
            observer = null;
        }
    };
}

function darkTheme() {
    return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

/** Placedon's own mark for assistant and workflow status. */
export function PlacedonMarkUI({
    spin = false,
    done = false,
    error = false,
    tint,
    size = 24,
    className = "",
}: {
    spin?: boolean;
    done?: boolean;
    error?: boolean;
    tint?: PlacedonMarkTint;
    size?: number;
    className?: string;
}) {
    const dark = useSyncExternalStore(subscribe, darkTheme, () => false);
    const background = error ? "#ef4444" : done ? "#22c55e" : tint ? TINTS[tint] : dark ? "#ffffff" : "#0a0a0a";
    const foreground = dark && !error && !done && !tint ? "#0a0a0a" : "#ffffff";

    return (
        <span
            aria-hidden="true"
            className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[22%] ${spin ? "animate-[spin_3s_linear_infinite]" : ""} ${className}`}
            style={{ width: size, height: size, backgroundColor: background }}
        >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%" focusable="false">
                <path
                    fill={foreground}
                    d="M18.2 74.4 40.4 89.5 40.6 74.7h44.2l-9.2-25.9H62.4L62.2 63 51.6 56.2 40.6 63l-.1-14.2H27.3Zm0-59.8 9.2 25.8h13.1V30.3l.8-1.3 1.4-.5 18.6.3.7.6.6 1v10h13.1l9.2-25.6Z"
                />
            </svg>
        </span>
    );
}
