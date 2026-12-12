"use client";

import { useEffect, useRef } from "react";
import QRCode from "qrcode";

/** A phone scan of the code on the pickup screen. */
export function PickupPullQr({ url }: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    void QRCode.toCanvas(canvas, url, {
      margin: 1,
      width: 168,
      errorCorrectionLevel: "M",
      color: { dark: "#111827", light: "#ffffff" },
    }).catch(() => {});
  }, [url]);

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-lg bg-white p-1 ring-1 ring-gray-300">
      <canvas ref={canvasRef} width={168} height={168} className="block h-[168px] w-[168px]" aria-label="QR code that opens the pull list on a phone" />
    </a>
  );
}
