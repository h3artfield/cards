"use client";

import { useEffect, useRef } from "react";
import QRCode from "qrcode";

/** A small phone scan of one order's pull list. */
export function PickupPullQr({ url, size = 72 }: { url: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    void QRCode.toCanvas(canvas, url, {
      margin: 1,
      width: size,
      errorCorrectionLevel: "L",
      color: { dark: "#111827", light: "#ffffff" },
    }).catch(() => {});
  }, [url, size]);

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title="Scan to open this order's cards on a phone"
      className="shrink-0 rounded bg-white ring-1 ring-gray-300"
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="block"
        aria-label="QR code that opens this order's cards on a phone"
      />
    </a>
  );
}
