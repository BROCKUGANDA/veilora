"use client";

import { AuthProvider } from "@/lib/auth";

/* Client providers at the root: demo auth, trials and billing live above the
   workspace store so every surface (landing, pricing, app) shares one session. */
export function Providers({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
