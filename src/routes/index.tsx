import { createFileRoute } from "@tanstack/react-router";
import { CycleDesk } from "@/components/cycle-desk";
import { getCycleSnapshot } from "@/lib/cycle.functions";

export const Route = createFileRoute("/")({
  loader: () => getCycleSnapshot(),
  pendingComponent: LoadingTape,
  component: Home,
});

function Home() {
  const data = Route.useLoaderData();
  return <CycleDesk initial={data} />;
}

function LoadingTape() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-6 text-fg">
      <p className="font-mono text-sm text-muted">Loading the daily tape…</p>
    </main>
  );
}
