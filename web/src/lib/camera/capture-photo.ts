/** Request the highest resolution the device camera supports. */
export async function maximizeVideoTrackResolution(track: MediaStreamTrack): Promise<void> {
  const caps = track.getCapabilities?.();
  if (!caps?.width?.max) return;

  const width = caps.width.max;
  const height = caps.height?.max ?? Math.round(width * 0.75);

  try {
    await track.applyConstraints({
      width: { ideal: width },
      height: { ideal: height },
    });
  } catch {
    try {
      await track.applyConstraints({
        width: { ideal: Math.min(width, 3840) },
        height: { ideal: Math.min(height, 2160) },
      });
    } catch {
      // Keep whatever the browser negotiated.
    }
  }
}

/** Match the centered object-cover preview. Do not save the off-screen sides of a webcam frame. */
function canvasCapture(source: HTMLVideoElement | ImageBitmap, quality: number): string {
  const width = "videoWidth" in source ? source.videoWidth : source.width;
  const height = "videoHeight" in source ? source.videoHeight : source.height;
  const visibleHeight = Math.min(height, width / 0.75);
  const visibleWidth = visibleHeight * 0.75;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(visibleWidth);
  canvas.height = Math.round(visibleHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create canvas context");
  ctx.drawImage(
    source,
    (width - visibleWidth) / 2,
    (height - visibleHeight) / 2,
    visibleWidth,
    visibleHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas.toDataURL("image/jpeg", quality);
}

/** Prefer native full-resolution still capture when the browser supports it. */
export async function captureHighResPhoto(
  video: HTMLVideoElement,
  stream: MediaStream | null,
  quality = 0.95,
): Promise<string> {
  const track = stream?.getVideoTracks()[0];
  if (track && typeof ImageCapture !== "undefined") {
    try {
      const { refocusForCapture } = await import("./focus");
      await refocusForCapture(track);

      const caps = track.getCapabilities?.();
      const imageCapture = new ImageCapture(track);
      const photoSettings: PhotoSettings = {};
      if (caps?.width?.max) {
        photoSettings.imageWidth = caps.width.max;
      }
      if (caps?.height?.max) {
        photoSettings.imageHeight = caps.height.max;
      }
      const blob = await imageCapture.takePhoto(photoSettings);
      const still = await createImageBitmap(blob);
      try {
        return canvasCapture(still, quality);
      } finally {
        still.close();
      }
    } catch {
      // Fall back to canvas capture from the live video frame.
    }
  }

  if (!video.videoWidth || !video.videoHeight) {
    throw new Error("Camera not ready for capture");
  }

  return canvasCapture(video, quality);
}

export function formatCaptureSize(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve(`${img.naturalWidth}×${img.naturalHeight}`);
    };
    img.onerror = () => resolve("unknown");
    img.src = dataUrl;
  });
}
