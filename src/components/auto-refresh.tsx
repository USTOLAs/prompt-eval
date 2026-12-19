"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-fetches the current page every few seconds, so queued uploads update without a manual reload. */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
