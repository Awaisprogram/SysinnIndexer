import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { AppProvider } from "@/context/AppContext";
import { UiProvider } from "@/context/UiContext";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Authoritative server-side gate (the proxy is only an optimisation).
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <UiProvider>
      <AppProvider>
        <AppShell>{children}</AppShell>
      </AppProvider>
    </UiProvider>
  );
}
