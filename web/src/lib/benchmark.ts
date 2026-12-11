export type BenchmarkProfile = "core" | "full";

export interface BenchmarkResult {
  scraped: number;
  enforced: number;
}

export interface BenchmarkClient {
  name: string;
  core: BenchmarkResult;
  full: BenchmarkResult;
}

export interface BenchmarkGroup {
  id: string;
  name: string;
  description: string;
  human: boolean;
  clients: BenchmarkClient[];
}

export const BENCHMARK_RUN = {
  date: "2026-12-11",
  noskrap: "0.7.0 plus PR #32",
  webskrap: "4.2.0",
  chrome: "158",
  pagesPerRun: 15,
  humanRequests: "720",
  proxyMs: "1.4",
};

export const BENCHMARK_PROFILES: { value: BenchmarkProfile; label: string; description: string }[] = [
  { value: "core", label: "Built-in rules", description: "Every built-in NoSkrap rule in enforce mode, with a challenge page." },
  { value: "full", label: "With fingerprint signals", description: "Built-in rules plus custom signals from a browser fingerprint, added with the signals option." },
];

export const BENCHMARK_GROUPS: BenchmarkGroup[] = [
  {
    id: "humans",
    name: "Humans",
    description: "Real Chrome driven by keyboard and mouse input",
    human: true,
    clients: [
      { name: "Human, normal pace", core: { scraped: 100, enforced: 0 }, full: { scraped: 100, enforced: 0 } },
      { name: "Human, fast pace", core: { scraped: 100, enforced: 0 }, full: { scraped: 100, enforced: 0 } },
    ],
  },
  {
    id: "headless",
    name: "Headless browsers",
    description: "Default WebSkrap modes, CLI, burst and challenge solver",
    human: false,
    clients: [
      { name: "WebSkrap headless batch", core: { scraped: 18, enforced: 78 }, full: { scraped: 18, enforced: 85 } },
      { name: "WebSkrap fresh session per page", core: { scraped: 67, enforced: 47 }, full: { scraped: 67, enforced: 72 } },
      { name: "WebSkrap Chrome for Testing", core: { scraped: 20, enforced: 76 }, full: { scraped: 11, enforced: 89 } },
      { name: "WebSkrap Edge profile", core: { scraped: 22, enforced: 77 }, full: { scraped: 33, enforced: 71 } },
      { name: "WebSkrap without JavaScript", core: { scraped: 40, enforced: 60 }, full: { scraped: 40, enforced: 60 } },
      { name: "WebSkrap text-only", core: { scraped: 33, enforced: 67 }, full: { scraped: 27, enforced: 73 } },
      { name: "WebSkrap headless with solvers", core: { scraped: 22, enforced: 78 }, full: { scraped: 24, enforced: 80 } },
      { name: "WebSkrap burst of 40 pages", core: { scraped: 8, enforced: 89 }, full: { scraped: 4, enforced: 96 } },
      { name: "WebSkrap interactive, headless", core: { scraped: 12, enforced: 76 }, full: { scraped: 6, enforced: 97 } },
      { name: "WebSkrap passing the challenge", core: { scraped: 80, enforced: 19 }, full: { scraped: 11, enforced: 93 } },
      { name: "WebSkrap CLI", core: { scraped: 40, enforced: 74 }, full: { scraped: 40, enforced: 94 } },
    ],
  },
  {
    id: "stealth",
    name: "Stealth browsers",
    description: "Masked User-Agent, virtual display, mobile profile and interactive sessions",
    human: false,
    clients: [
      { name: "WebSkrap masked headless UA", core: { scraped: 80, enforced: 6 }, full: { scraped: 40, enforced: 25 } },
      { name: "WebSkrap virtual display", core: { scraped: 80, enforced: 9 }, full: { scraped: 40, enforced: 51 } },
      { name: "WebSkrap mobile profile", core: { scraped: 80, enforced: 6 }, full: { scraped: 40, enforced: 27 } },
      { name: "WebSkrap stealth settings", core: { scraped: 80, enforced: 10 }, full: { scraped: 67, enforced: 23 } },
      { name: "WebSkrap stealth with solvers", core: { scraped: 80, enforced: 9 }, full: { scraped: 53, enforced: 30 } },
      { name: "WebSkrap interactive, virtual display", core: { scraped: 71, enforced: 43 }, full: { scraped: 71, enforced: 40 } },
    ],
  },
  {
    id: "http",
    name: "Plain HTTP clients",
    description: "curl, urllib, spoofed Chrome headers and cookie churn",
    human: false,
    clients: [
      { name: "curl", core: { scraped: 100, enforced: 0 }, full: { scraped: 100, enforced: 0 } },
      { name: "Python urllib with cookies", core: { scraped: 100, enforced: 0 }, full: { scraped: 100, enforced: 0 } },
      { name: "Spoofed Chrome headers", core: { scraped: 75, enforced: 25 }, full: { scraped: 38, enforced: 62 } },
      { name: "Burst with cookie churn", core: { scraped: 89, enforced: 11 }, full: { scraped: 89, enforced: 11 } },
      { name: "Burst with spoofed X-Forwarded-For", core: { scraped: 100, enforced: 0 }, full: { scraped: 100, enforced: 0 } },
    ],
  },
];

export function averageScraped(group: BenchmarkGroup, profile: BenchmarkProfile): number {
  return Math.round(group.clients.reduce((sum, client) => sum + client[profile].scraped, 0) / group.clients.length);
}

export function hardestClient(group: BenchmarkGroup, profile: BenchmarkProfile): BenchmarkClient {
  return group.clients.reduce((best, client) => client[profile].scraped > best[profile].scraped ? client : best);
}
