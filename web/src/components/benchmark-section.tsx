import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { BENCHMARK_PROFILES, BENCHMARK_RUN, BENCHMARK_STATS } from "@/lib/benchmark";

export function BenchmarkSection() {
  return (
    <section aria-label="Benchmark summary" className="not-prose my-10">
      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        {BENCHMARK_STATS.map((stat) => (
          <Card key={stat.label}>
            <CardHeader>
              <CardDescription render={<p />}>{stat.label}</CardDescription>
              <CardTitle render={<p />} className="font-heading text-2xl tabular-nums">
                {stat.value}
              </CardTitle>
              <CardDescription render={<p />} className="text-pretty text-xs">
                {stat.detail}
              </CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>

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
            <Table variant="card">
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Scraped</TableHead>
                  <TableHead className="text-right">Flagged</TableHead>
                  <TableHead className="text-right">Enforced</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {profile.rows.map((row) => (
                  <TableRow key={row.scenario}>
                    <TableCell className="whitespace-normal font-medium leading-snug">{row.scenario}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Meter value={row.scraped} aria-label={`${row.scenario}: items scraped`} className="hidden w-28 sm:flex">
                          <MeterTrack className="rounded-full">
                            <MeterIndicator className="rounded-full" />
                          </MeterTrack>
                        </Meter>
                        <span className="w-10 shrink-0 text-right tabular-nums">{row.scraped}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.flagged}%</TableCell>
                    <TableCell className="text-right tabular-nums">{row.enforced}%</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TabsPanel>
        ))}
      </Tabs>

      <p className="mt-4 text-pretty text-xs text-muted-foreground">
        Unprotected, every client scraped 100% of items. Flagged means a score of 30 or more; enforced means challenged or blocked. Rates count every request the
        proxy scored, including Next.js link prefetches. Run on {BENCHMARK_RUN.date} with NoSkrap {BENCHMARK_RUN.noskrap},
        WebSkrap {BENCHMARK_RUN.webskrap} and Chrome {BENCHMARK_RUN.chrome}.
      </p>
    </section>
  );
}
