"use client";

import { WorkspaceProvider } from "@/lib/store";
import { AppShell } from "@/components/AppShell";

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
