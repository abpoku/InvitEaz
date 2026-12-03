"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

/** Full-screen camera view that reads one QR code and hands its text to `onCode`. Uses the
 * browser's BarcodeDetector where there is one (Chrome/Android) and jsQR everywhere else (Safari).
 * The camera only runs while this is open. */
export function QrScanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const handler = useRef(onCode);
  handler.current = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser can't use the camera. Search for the guest by name instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (e: any) {
        setError(e?.name === "NotAllowedError"
          ? "Camera access was blocked. Allow the camera for this site in your browser settings, or search by name."
          : "We couldn't start the camera. Search for the guest by name instead.");
        return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      const el = video.current!;
      el.srcObject = stream;
      await el.play().catch(() => {});

      const Detector = (window as any).BarcodeDetector;
      let detector: any = null;
      if (Detector) {
        try {
          const formats: string[] = await Detector.getSupportedFormats?.() ?? ["qr_code"];
          if (formats.includes("qr_code")) detector = new Detector({ formats: ["qr_code"] });
        } catch {}
      }
      const jsQR = detector ? null : (await import("jsqr")).default;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      const tick = async () => {
        if (stopped || done.current) return;
        if (el.readyState >= 2 && el.videoWidth) {
          let text: string | null = null;
          try {
            if (detector) {
              const codes = await detector.detect(el);
              text = codes[0]?.rawValue || null;
            } else if (jsQR && ctx) {
              // Scale down: faster, and plenty for a phone-held QR code.
              const scale = Math.min(1, 640 / el.videoWidth);
              canvas.width = Math.round(el.videoWidth * scale);
              canvas.height = Math.round(el.videoHeight * scale);
              ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data || null;
            }
          } catch {}
          if (text) {
            done.current = true;
            if (navigator.vibrate) navigator.vibrate(60);
            handler.current(text);
            return;
          }
        }
        timer = setTimeout(tick, 150);
      };
      tick();
    })();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Scan a guest's QR code">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <p className="text-sm">Point the camera at the guest&apos;s QR code</p>
        <button onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10" aria-label="Close scanner">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-64 w-64 max-w-[75vw] max-h-[75vw] rounded-2xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
        </div>
        {error && (
          <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-lg bg-white p-4 text-sm text-ink">
            {error}
            <button onClick={onClose} className="btn-primary mt-3 w-full">Search by name</button>
          </div>
        )}
      </div>
    </div>
  );
}
