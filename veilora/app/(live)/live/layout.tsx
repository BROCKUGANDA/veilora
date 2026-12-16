import type { ReactNode } from "react";
import { LiveProviders } from "@/lib/live/LiveAuth";
import { LiveShell } from "@/components/live/LiveShell";

export const metadata = {
  title: "VEILORA Live — Confidential Financial Operations on BNB Smart Chain",
};

export default function LiveLayout({ children }: { children: ReactNode }) {
  return (
    <LiveProviders>
      <LiveShell>{children}</LiveShell>
    </LiveProviders>
  );
}
