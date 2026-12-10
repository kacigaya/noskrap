import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryBotStorage, scoreRequest } from "./index.js";
import { getDefaultStorage } from "./memory-storage.js";

const SECRET = "test-secret-with-at-least-32-bytes";

// The warning fires once per module instance. Importing with a unique query
// gives the warning tests their own copy of the module state, so they stay
// independent of each other and of whatever the rest of the suite triggered.
let moduleCounter = 0;
async function freshStorage(): Promise<typeof import("./memory-storage.js")> {
  moduleCounter += 1;
  return import(`./memory-storage.js?storage-warning=${moduleCounter}`);
}

function captureWarnings(): { messages: string[]; restore: () => void } {
  const original = console.warn;
  const messages: string[] = [];
  console.warn = (...args: unknown[]) => {
    messages.push(args.join(" "));
  };
  return { messages, restore: () => (console.warn = original) };
}

test("warns when no storage is configured", async () => {
  const storage = await freshStorage();
  const warnings = captureWarnings();

  try {
    storage.getDefaultStorage();
  } finally {
    warnings.restore();
  }

  assert.equal((warnings.messages).length, 1);
  assert.ok((warnings.messages[0])?.includes("no `storage` configured"));
});

test("warns only once across repeated calls", async () => {
  const storage = await freshStorage();
  const warnings = captureWarnings();

  try {
    for (let i = 0; i < 3; i += 1) {
      storage.getDefaultStorage();
    }
  } finally {
    warnings.restore();
  }

  assert.equal((warnings.messages).length, 1);
});

test("does not warn when storage is supplied", async () => {
  const warnings = captureWarnings();

  try {
    const ip = "203.0.113.78";
    await scoreRequest(new Request("https://example.test/"), {
      secret: SECRET,
      storage: new MemoryBotStorage(),
      getClientIp: () => ip,
    });
    assert.deepEqual(warnings.messages, []);
    assert.equal(await getDefaultStorage().incrementCounter(`ip:${ip}:*`, 60), 1);
  } finally {
    warnings.restore();
  }
});

test("scores without storage against the shared default storage", async () => {
  const warnings = captureWarnings();

  try {
    const ip = "203.0.113.77";
    for (let i = 0; i < 100; i += 1) await getDefaultStorage().incrementCounter(`ip:${ip}:*`, 60);
    const result = await scoreRequest(new Request("https://example.test/"), {
      secret: SECRET,
      getClientIp: () => ip,
    });
    assert.ok(result.reasons.some(reason => reason.ruleId === "rate.routeBurst"));
  } finally {
    warnings.restore();
  }
});
