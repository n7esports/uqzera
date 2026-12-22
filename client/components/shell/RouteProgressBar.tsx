"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

export function RouteProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname ?? ""}?${searchParams?.toString() ?? ""}`;
  const prevRouteRef = useRef<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (prevRouteRef.current === null) {
      prevRouteRef.current = routeKey;
      return;
    }
    if (prevRouteRef.current === routeKey) return;
    prevRouteRef.current = routeKey;

    setVisible(true);
    setProgress(35);
    const t1 = setTimeout(() => setProgress(82), 60);
    const t2 = setTimeout(() => setProgress(100), 180);
    const t3 = setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 340);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [routeKey]);

  if (!visible) return null;

  return (
    <div
      role="progressbar"
      aria-label="Page navigation progress"
      aria-valuenow={progress}
      aria-valuemin={0}
      aria-valuemax={100}
      className="pointer-events-none fixed inset-x-0 top-0 z-[120] h-[2px] bg-transparent"
    >
      <div
        className="h-full bg-[#10B981] transition-[width,opacity] duration-150 ease-out"
        style={{ width: `${progress}%`, opacity: progress >= 100 ? 0.6 : 1 }}
      />
    </div>
  );
}
