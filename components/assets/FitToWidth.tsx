"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Scales its content down (never up) to fit the available width on screen; printing uses full size. */
export function FitToWidth({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / width));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <div ref={box} className="w-full">
      <style>{`@media print { .fit-to-width { zoom: 1 !important; } }`}</style>
      <div className="fit-to-width" style={{ zoom: scale, width: "fit-content", margin: "0 auto" }}>
        {children}
      </div>
    </div>
  );
}
