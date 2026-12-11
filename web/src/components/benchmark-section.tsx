import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  BENCHMARK_GROUPS,
  BENCHMARK_PROFILES,
  BENCHMARK_RUN,
  averageScraped,
  hardestClient,
} from "@/lib/benchmark";

export function BenchmarkSection() {
  return (
    <section aria-label="Benchmark results" className="not-prose my-10">
      <Tabs defaultValue="core">
        <TabsList aria-label="NoSkrap configuration">
          {BENCHMARK_PROFILES.map((profile) => (
            <TabsTab key={profile.value} value={profile.value}>
              {profile.label}
            </TabsTab>
          ))}
        </TabsList>
        {BENCHMARK_PROFILES.map((profile) => (
          <TabsPanel key={profile.value} value={profile.value} className="mt-4">
            <p className="mb-4 text-pretty text-sm text-muted-foreground">{profile.description}</p>
            <ul className="grid gap-3">
              {BENCHMARK_GROUPS.map((group) => {
                const scraped = averageScraped(group, profile.value);
                const hardest = hardestClient(group, profile.value);
                return (
                  <li key={group.id} className="rounded-xl border bg-card p-4">
                    <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-4">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-sm">{group.name}</h3>
                        <p className="text-pretty text-sm text-muted-foreground">{group.description}</p>
                      </div>
                      <div className="sm:text-right">
                        <p className="font-heading font-semibold text-2xl tabular-nums leading-tight">{scraped}%</p>
                        <p className="text-xs text-muted-foreground">
                          {group.human
                            ? "of pages loaded"
                            : `about ${Math.round((scraped * BENCHMARK_RUN.pagesPerRun) / 100)} of ${BENCHMARK_RUN.pagesPerRun} pages scraped`}
                        </p>
                      </div>
                    </div>
                    <Meter value={scraped} aria-label={`${group.name}: ${scraped}% of pages`} className="mt-3">
                      <MeterTrack className="rounded-full">
                        <MeterIndicator className={cn("rounded-full", group.human ? "bg-success" : "bg-destructive")} />
                      </MeterTrack>
                    </Meter>
                    <p className="mt-2 text-pretty text-xs text-muted-foreground">
                      {group.human
                        ? `Every search and login worked. 0 of ${BENCHMARK_RUN.humanRequests} requests flagged or blocked.`
                        : `Hardest to stop: ${hardest.name}, ${hardest[profile.value].scraped}% scraped.`}
                    </p>
                  </li>
                );
              })}
            </ul>
          </TabsPanel>
        ))}
      </Tabs>

      <p className="mt-4 text-pretty text-xs text-muted-foreground">
        Without NoSkrap, every client got 100% of pages. Scoring adds about {BENCHMARK_RUN.proxyMs} ms per request. Run on{" "}
        {BENCHMARK_RUN.date} with NoSkrap {BENCHMARK_RUN.noskrap}, WebSkrap {BENCHMARK_RUN.webskrap} and Chrome{" "}
        {BENCHMARK_RUN.chrome}, 3 repetitions per client.
      </p>

      <details className="mt-6 rounded-xl border px-4 py-3">
        <summary className="cursor-pointer font-medium text-sm">All {BENCHMARK_GROUPS.reduce((sum, group) => sum + group.clients.length, 0)} clients</summary>
        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead className="text-right">Scraped, built-in</TableHead>
                <TableHead className="text-right">Enforced, built-in</TableHead>
                <TableHead className="text-right">Scraped, fingerprint</TableHead>
                <TableHead className="text-right">Enforced, fingerprint</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {BENCHMARK_GROUPS.flatMap((group) => group.clients).map((client) => (
                <TableRow key={client.name}>
                  <TableCell className="font-medium">{client.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{client.core.scraped}%</TableCell>
                  <TableCell className="text-right tabular-nums">{client.core.enforced}%</TableCell>
                  <TableCell className="text-right tabular-nums">{client.full.scraped}%</TableCell>
                  <TableCell className="text-right tabular-nums">{client.full.enforced}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="mt-3 text-pretty text-xs text-muted-foreground">
          Enforced is the share of requests that got a challenge or a block, including Next.js link prefetches. The burst client asks for 40 pages, every
          other client for {BENCHMARK_RUN.pagesPerRun}.
        </p>
      </details>
    </section>
  );
}
