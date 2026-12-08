"use client";

import { useEffect, useRef, useState } from "react";

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

/** Pull `/s/{slug}/c/{key}` out of a shelf-label QR (full URL or path). */
export function cardLinkKeyFromQrValue(raw: string, storeSlug: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = text.includes("://")
      ? new URL(text)
      : new URL(text.startsWith("/") ? text : `/${text}`, "https://label.local");
    const parts = url.pathname.split("/").filter(Boolean);
    // /s/{slug}/c/{key}
    if (
      parts.length >= 4 &&
      parts[0] === "s" &&
      parts[1] === storeSlug &&
      parts[2] === "c" &&
      parts[3]
    ) {
      return decodeURIComponent(parts[3]);
    }
  } catch {
    // fall through
  }
  // Bare key pasted into a scanner (rare)
  if (/^(?:\d+|m-[a-f0-9]{10})-(nm|lp|mp|hp|dmg|sealed)(?:-[a-z]{2})?(?:-f)?$/i.test(text)) {
    return text;
  }
  return null;
}

function CameraIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2l1.2-1.8A1.5 1.5 0 0 1 9.9 3.5h4.2a1.5 1.5 0 0 1 1.2.7L16.5 6h2A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-9Z" />
      <circle cx="12" cy="13" r="3.25" />
    </svg>
  );
}

/**
 * Full-screen camera that reads the next shelf-label QR and returns its card key.
 * Uses the browser BarcodeDetector API (Chrome / modern Safari on phones).
 */
export function ShelfLabelQrScanner({
  storeSlug,
  onDetected,
  onClose,
}: {
  storeSlug: string;
  onDetected: (key: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const detectedRef = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let cancelled = false;
    const video = videoRef.current;
    if (!video) return;

    async function start() {
      if (typeof window.BarcodeDetector !== "function") {
        setError(
          "This phone's browser can't scan labels in the app. Close this and use the Camera app on the next QR instead.",
        );
        return;
      }
      let detector: BarcodeDetectorLike;
      try {
        detector = new window.BarcodeDetector!({ formats: ["qr_code"] });
      } catch {
        setError(
          "This phone's browser can't scan labels in the app. Close this and use the Camera app on the next QR instead.",
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
      } catch {
        setError("Camera permission is needed to scan the next label.");
        return;
      }
      if (cancelled || !video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // autoplay can fail briefly; detect loop still waits for frames
      }
      if (!cancelled) setReady(true);

      const tick = async () => {
        if (cancelled || detectedRef.current || !video || video.readyState < 2) {
          if (!cancelled && !detectedRef.current) raf = requestAnimationFrame(() => void tick());
          return;
        }
        try {
          const codes = await detector.detect(video);
          for (const code of codes) {
            const key = cardLinkKeyFromQrValue(code.rawValue ?? "", storeSlug);
            if (key) {
              detectedRef.current = true;
              onDetected(key);
              return;
            }
          }
        } catch {
          // keep scanning
        }
        if (!cancelled && !detectedRef.current) {
          raf = requestAnimationFrame(() => void tick());
        }
      };
      raf = requestAnimationFrame(() => void tick());
    }

    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      if (video) video.srcObject = null;
    };
  }, [storeSlug, onDetected]);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/95 text-white">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Scan next label</p>
          <p className="text-xs text-neutral-400">Point at the QR on the next card</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-neutral-600 px-2.5 py-1 text-sm text-neutral-200 hover:bg-neutral-800"
        >
          Cancel
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <video
          ref={videoRef}
          className="h-full w-full object-cover"
          playsInline
          muted
          autoPlay
        />
        {!ready && !error ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm text-neutral-300">
            Starting camera…
          </div>
        ) : null}
        {error ? (
          <div className="absolute inset-x-4 bottom-8 rounded-xl border border-rose-500/40 bg-rose-950/90 p-4 text-sm text-rose-100">
            {error}
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
        )}
      </div>
    </div>
  );
}

export function ScanMoreButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pointer-fine:hidden flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-amber-100 hover:bg-amber-500/25"
      aria-label="Scan more"
    >
      <CameraIcon className="h-6 w-6" />
      <span className="text-[11px] font-semibold leading-none">Scan more</span>
    </button>
  );
}
