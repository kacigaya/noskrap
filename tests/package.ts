import assert from "node:assert/strict";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const directory = await mkdtemp(join(tmpdir(), "noskrap-package-"));
try {
  const manifest: unknown = await Bun.file(join(root, "package.json")).json();
  assert(typeof manifest === "object" && manifest !== null);
  assert("name" in manifest && manifest.name === "noskrap");
  assert("version" in manifest && typeof manifest.version === "string" && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(manifest.version));
  const filename = `noskrap-${manifest.version}.tgz`;
  const archive = join(directory, filename);
  const pack = Bun.spawn(["bun", "pm", "pack", "--destination", directory], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const [exitCode, output, errors] = await Promise.all([
    pack.exited, new Response(pack.stdout).text(), new Response(pack.stderr).text(),
  ]);
  assert.equal(exitCode, 0, `${output}\n${errors}`);
  const list = Bun.spawn(["tar", "-tzf", archive], { stdout: "pipe", stderr: "inherit" });
  const files = (await new Response(list.stdout).text()).trim().split("\n");
  assert.equal(await list.exited, 0);
  for (const file of files) {
    assert(/^package\/(dist\/(?:[a-z-]+\/)*[a-z-]+\.(js|d\.ts)|package\.json|README\.md|LICENSE)$/.test(file), `Unexpected package file: ${file}`);
    assert(!file.includes(".test."), "Test files must not be published");
  }
  const extract = Bun.spawn(["tar", "-xzf", archive, "-C", directory], { stdout: "inherit", stderr: "inherit" });
  assert.equal(await extract.exited, 0);
  for await (const file of new Bun.Glob("dist/**/*.js").scan({ cwd: join(directory, "package") })) {
    const source = await Bun.file(join(directory, "package", file)).text();
    for (const match of source.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
      const specifier = match[1] ?? match[2];
      const allowedNode = file === "dist/crawlers.js";
      const allowedNext = file.startsWith("dist/next/");
      assert(!specifier.startsWith("node:") || allowedNode, `${file} must not import ${specifier}`);
      assert(!specifier.startsWith("next") || allowedNext, `${file} must not import ${specifier}`);
    }
  }
  await mkdir(join(directory, "node_modules"));
  await symlink(join(directory, "package"), join(directory, "node_modules/noskrap"), "dir");
  await writeFile(join(directory, "smoke.mjs"), `
import assert from "node:assert/strict";
import { createVerifiedCrawlerVerifier } from "noskrap/crawlers";
import { scoreRequest, MemoryBotStorage } from "noskrap/core";
import { getNoSkrapDecision, createTurnstileVerifier } from "noskrap/next";
import { RedisBotStorage, adaptNodeRedis, adaptUpstashRedis } from "noskrap/redis";
import { showBotDetectedPopup, startNoSkrapBeacon } from "noskrap/client";
const config = { secret: "package-test-secret-at-least-32-bytes", storage: new MemoryBotStorage() };
const request = new Request("https://example.test/api");
assert.equal((await scoreRequest(request, config)).scoringAvailable, true);
assert.equal((await getNoSkrapDecision(request, config)).scoringAvailable, true);
for (const fn of [createVerifiedCrawlerVerifier, createTurnstileVerifier, RedisBotStorage, adaptNodeRedis, adaptUpstashRedis, showBotDetectedPopup, startNoSkrapBeacon]) assert.equal(typeof fn, "function");
for (const entry of ["core", "next", "redis", "client", "crawlers"]) assert(import.meta.resolve("noskrap/" + entry).includes("/package/dist/"));
`);
  const smoke = Bun.spawn(["node", join(directory, "smoke.mjs")], { cwd: directory, stdout: "inherit", stderr: "inherit" });
  assert.equal(await smoke.exited, 0, "Published entrypoints must work under Node without development dependencies");
  const outputDirectory = process.env.NOSKRAP_PACKAGE_OUTPUT;
  if (outputDirectory) {
    await mkdir(outputDirectory, { recursive: true });
    await copyFile(archive, join(outputDirectory, filename), constants.COPYFILE_EXCL);
  }
  console.log(`Package ${manifest.version}: tarball contents and all five Node entrypoints passed.`);
} finally { await rm(directory, { recursive: true, force: true }); }
