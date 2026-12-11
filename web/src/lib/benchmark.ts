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
  date: "2026-12-11",
  noskrap: "0.7.0 plus PR #32",
  webskrap: "4.2.0",
  chrome: "158",
};

export const BENCHMARK_STATS = [
  { value: "0 / 1,440", label: "Human requests flagged or blocked", detail: "Real Chrome, X11 input, no automation protocol" },
  { value: "1.4 ms", label: "Proxy scoring, p50", detail: "Same with custom fingerprint signals" },
  { value: "47% → 18%", label: "Headless Chrome scraped", detail: "Built-in rules in 0.7.0, then with escalation" },
  { value: "80%", label: "Stealth modes scraped", detail: "Masked UA, virtual display, stealth settings, mobile profile" },
];

export const BENCHMARK_PROFILES: BenchmarkProfile[] = [
  {
    value: "core",
    label: "Built-in rules",
    description: "Enforce mode with every built-in mechanism: header signals, cookie continuity, rate limits, interaction telemetry, page views without interaction, repeated-observe escalation, and a challenge pass with pass limits.",
    rows: [
      { scenario: "WebSkrap headless batch", scraped: 18, flagged: 100, enforced: 78 },
      { scenario: "WebSkrap burst, 40 pages", scraped: 8, flagged: 100, enforced: 89 },
      { scenario: "WebSkrap without JavaScript", scraped: 40, flagged: 100, enforced: 60 },
      { scenario: "WebSkrap masked headless UA", scraped: 80, flagged: 16, enforced: 6 },
      { scenario: "WebSkrap virtual display", scraped: 80, flagged: 23, enforced: 9 },
      { scenario: "WebSkrap interactive session", scraped: 71, flagged: 46, enforced: 43 },
      { scenario: "WebSkrap passing the challenge", scraped: 80, flagged: 100, enforced: 19 },
      { scenario: "curl", scraped: 100, flagged: 100, enforced: 0 },
      { scenario: "Spoofed Chrome headers", scraped: 75, flagged: 56, enforced: 25 },
      { scenario: "Human, fast pace", scraped: 100, flagged: 0, enforced: 0 },
    ],
  },
  {
    value: "full",
    label: "With fingerprint signals",
    description: "Built-in rules plus custom signals from a browser fingerprint: headless brand, software WebGL renderer, webdriver, and User-Agent versus Client Hints consistency.",
    rows: [
      { scenario: "WebSkrap headless batch", scraped: 18, flagged: 100, enforced: 85 },
      { scenario: "WebSkrap burst, 40 pages", scraped: 4, flagged: 100, enforced: 96 },
      { scenario: "WebSkrap without JavaScript", scraped: 40, flagged: 100, enforced: 60 },
      { scenario: "WebSkrap masked headless UA", scraped: 40, flagged: 25, enforced: 25 },
      { scenario: "WebSkrap virtual display", scraped: 40, flagged: 51, enforced: 51 },
      { scenario: "WebSkrap interactive session", scraped: 71, flagged: 42, enforced: 40 },
      { scenario: "WebSkrap passing the challenge", scraped: 11, flagged: 100, enforced: 93 },
      { scenario: "curl", scraped: 100, flagged: 100, enforced: 0 },
      { scenario: "Spoofed Chrome headers", scraped: 38, flagged: 62, enforced: 62 },
      { scenario: "Human, fast pace", scraped: 100, flagged: 0, enforced: 0 },
    ],
  },
];
