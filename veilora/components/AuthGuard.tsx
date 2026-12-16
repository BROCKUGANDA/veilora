"use client";
/* Session guard for the workspace: unauthenticated visitors are sent to sign-in,
   expired trials are sent to the upgrade gate. Renders a quiet skeleton while
   the demo session hydrates so there is no flash of protected UI. */

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { VeilGlyph } from "./Icons";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!auth.hydrated) return;
    if (!auth.session) {
      router.replace(`/signin?next=${encodeURIComponent(pathname)}`);
      return;
    }
    if (auth.planState === "expired") {
      router.replace(`/upgrade?next=${encodeURIComponent(pathname)}`);
      return;
    }
    setReady(true);
  }, [auth.hydrated, auth.session, auth.planState, pathname, router]);

  /* live trial expiry: flip to the gate the moment the clock runs out */
  useEffect(() => {
    if (auth.hydrated && auth.session && auth.planState === "expired") setReady(false);
    if (auth.hydrated && auth.session && auth.planState !== "expired") setReady(true);
  }, [auth.hydrated, auth.session, auth.planState]);

  if (!ready) {
    return (
      <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "var(--bg, #08090d)" }}>
        <div style={{ display: "grid", justifyItems: "center", gap: 14 }}>
          <div className="pulse-ring" aria-hidden="true"><VeilGlyph size={40} /></div>
          <div className="skeleton" style={{ width: 148, height: 10 }} />
          <div className="skeleton" style={{ width: 92, height: 8 }} />
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
