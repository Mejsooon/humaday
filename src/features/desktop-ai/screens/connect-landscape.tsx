"use client";

import { useEffect, useRef } from "react";

import { figure, landscape, paint } from "@/components/brand/line-art";

// The front hill, in the colors of the day
const HILL = "#B5D6AE";
const LINE = "#2F7D4B";
const SCALE = 3.6;

// The landscape of the account screens, with the assistant that looks at the form from behind a hill
export function ConnectLandscape({ isHappy }: { isHappy: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const happyRef = useRef(isHappy);
  useEffect(() => {
    happyRef.current = isHappy;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const panel = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !panel || !ctx) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let request = 0;
    let last = performance.now() / 1000;
    let drift = 0;

    function tick() {
      request = requestAnimationFrame(tick);
      const w = panel!.clientWidth;
      const h = panel!.clientHeight;
      // Hidden in a narrow window
      if (!w || !h) return;
      const now = performance.now() / 1000;
      const still = reducedMotion.matches;
      if (!still) drift += Math.min(0.05, now - last) * 4;
      last = now;
      const ratio = Math.min(2, devicePixelRatio || 1);
      if (canvas!.width !== Math.round(w * ratio) || canvas!.height !== Math.round(h * ratio)) {
        canvas!.width = Math.round(w * ratio);
        canvas!.height = Math.round(h * ratio);
      }
      const base = Math.round(h * 0.86);
      const half = w / 2 + 20;
      const hill = (y: number, r: number) => `M-20 ${y + (half * half) / r}Q${w / 2} ${y - (half * half) / r} ${w + 20} ${y + (half * half) / r}`;
      const happy = happyRef.current;
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(ctx!, landscape(2, w, h, { horizon: 0.6, unit: 1, sunX: 0.8, sunRadius: 48, lift: 1.25, drift }));
      paint(ctx!, figure(w / 2 - 13 * SCALE, base - 45 * SCALE + (still ? 0 : Math.sin(now * 1.7) * 1.5), SCALE, { eyes: happy ? [0, 0] : [-2.4, 0.4], hand: happy ? 1 : 0, closed: !still && now % 4.4 < 0.13 }));
      paint(ctx!, [
        { d: `${hill(base, 3600)}V${h + 200}H-20Z`, fill: HILL },
        ...[0, 1, 2, 3, 4, 5].map((i) => ({ d: hill(base + i * (15 + i * 2), 3600 + i * 400), stroke: LINE, width: i ? 1.3 : 2.4, opacity: i ? 0.46 - 0.04 * i : 1 })),
      ]);
    }
    tick();
    return () => cancelAnimationFrame(request);
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 block size-full" />;
}
