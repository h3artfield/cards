"use client";

import { useEffect, useRef } from "react";
import QRCode from "qrcode";

/** A small scan of one order. `payload` is what the scan gun types; the link is what a click opens. */
export function PickupPullQr({
  url,
  payload,
  size = 72,
  caption,
  title = "Scan to open this order's cards on a phone",
}: {
  url: string;
  payload?: string;
  size?: number;
  caption?: string;
  title?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const encoded = payload?.trim() || url;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    void QRCode.toCanvas(canvas, encoded, {
      margin: 1,
      width: size,
      errorCorrectionLevel: "L",
      color: { dark: "#111827", light: "#ffffff" },
    }).catch(() => {});
  }, [encoded, size]);

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className="shrink-0 rounded bg-white text-center ring-1 ring-gray-300"
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="block"
        aria-label={title}
      />
      {caption ? (
        <span className="block max-w-[7.5rem] px-1 py-0.5 text-[10px] font-semibold leading-tight text-gray-800">
          {caption}
        </span>
      ) : null}
    </a>
  );
}
