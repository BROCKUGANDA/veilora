"use client";

import { WorkspaceProvider } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import { AuthGuard } from "@/components/AuthGuard";
import { RouteGuard } from "@/components/RouteGuard";

/* Platform layout: demo session guard → workspace store → shell → role guard. */
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <WorkspaceProvider>
        <AppShell>
          <RouteGuard>{children}</RouteGuard>
        </AppShell>
      </WorkspaceProvider>
    </AuthGuard>
  );
}
