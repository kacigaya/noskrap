export interface BenchmarkRow {
  scenario: string;
  scraped: number;
  flagged: number;
  enforced: number;
}

export interface BenchmarkProfile {
  value: "core" | "full";
  label: string;
  description: string;
  rows: BenchmarkRow[];
}

export const BENCHMARK_RUN = {
  date: "2026-12-10",
  noskrap: "0.7.0",
  webskrap: "4.2.0",
  chrome: "158",
};

export const BENCHMARK_STATS = [
  { value: "0 / 1,439", label: "Human requests blocked", detail: "Real Chrome, X11 input, no automation protocol" },
  { value: "1.1 ms", label: "Proxy scoring, p50", detail: "1.3 ms with custom fingerprint signals" },
  { value: "47% → 18%", label: "Headless Chrome scraped", detail: "Built-in rules, then with fingerprint signals" },
  { value: "100%", label: "Stealth modes scraped", detail: "Masked UA, virtual display, interactive sessions" },
];

export const BENCHMARK_PROFILES: BenchmarkProfile[] = [
  {
    value: "core",
    label: "Built-in rules",
    description: "Enforce mode with every built-in mechanism: header signals, cookie continuity, rate limits, interaction telemetry, page views without interaction, and challenge pass.",
    rows: [
      { scenario: "WebSkrap headless batch", scraped: 47, flagged: 100, enforced: 16 },
      { scenario: "WebSkrap burst, 40 pages", scraped: 15, flagged: 100, enforced: 40 },
      { scenario: "WebSkrap without JavaScript", scraped: 47, flagged: 100, enforced: 53 },
      { scenario: "WebSkrap masked headless UA", scraped: 100, flagged: 18, enforced: 0 },
      { scenario: "WebSkrap virtual display", scraped: 100, flagged: 19, enforced: 0 },
      { scenario: "WebSkrap interactive session", scraped: 100, flagged: 7, enforced: 0 },
      { scenario: "WebSkrap passing the challenge", scraped: 100, flagged: 100, enforced: 1 },
      { scenario: "curl", scraped: 100, flagged: 100, enforced: 0 },
      { scenario: "Spoofed Chrome headers", scraped: 100, flagged: 56, enforced: 0 },
      { scenario: "Human, fast pace", scraped: 100, flagged: 1, enforced: 0 },
    ],
  },
  {
    value: "full",
    label: "With fingerprint signals",
    description: "Built-in rules plus custom signals from a browser fingerprint: headless brand, software WebGL renderer, webdriver, and User-Agent versus Client Hints consistency.",
    rows: [
      { scenario: "WebSkrap headless batch", scraped: 18, flagged: 100, enforced: 87 },
      { scenario: "WebSkrap burst, 40 pages", scraped: 3, flagged: 100, enforced: 98 },
      { scenario: "WebSkrap without JavaScript", scraped: 47, flagged: 100, enforced: 53 },
      { scenario: "WebSkrap masked headless UA", scraped: 100, flagged: 16, enforced: 0 },
      { scenario: "WebSkrap virtual display", scraped: 100, flagged: 26, enforced: 0 },
      { scenario: "WebSkrap interactive session", scraped: 100, flagged: 3, enforced: 0 },
      { scenario: "WebSkrap passing the challenge", scraped: 58, flagged: 100, enforced: 39 },
      { scenario: "curl", scraped: 100, flagged: 100, enforced: 0 },
      { scenario: "Spoofed Chrome headers", scraped: 100, flagged: 56, enforced: 0 },
      { scenario: "Human, fast pace", scraped: 100, flagged: 0, enforced: 0 },
    ],
  },
];
