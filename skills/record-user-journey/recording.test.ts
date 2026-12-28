// Records small pages in headless Chrome and looks at the finished clip, because these faults sit
// between the driver and the browser.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const CHROME = process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome";
const DRIVER = join(import.meta.dir, "driver.mjs");
const TIMEOUT_MS = 30_000;
const run = promisify(execFile);

// Chrome picks a free port and prints it when it is ready.
const portOf = (chrome: ChildProcess): Promise<string> =>
  new Promise((resolve, reject) => {
    chrome.on("error", reject);
    chrome.stderr?.on("data", (chunk) => {
      const [, port] = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(String(chunk)) ?? [];
      if (port != null) resolve(port);
    });
  });

describe("the pictures in a clip", () => {
  let dir = "";
  let port = "";
  let chrome: ChildProcess | null = null;

  // /red/anything is a page that is red and nothing else. /red/slow finishes loading long after it
  // is painted. /red/unfinished does so only when /lime/next is requested. It is busy when that page
  // arrives 200 ms later, so Chrome needs a moment to change the document and refuses a capture.
  // /red/busy works for 7 s right before its first paint, and Chrome gets no picture of it until then.
  const nextRequested = Promise.withResolvers<void>();
  const SCRIPTS = new Map([
    ["slow", async () => { await Bun.sleep(300); return ""; }],
    ["unfinished", async () => { await nextRequested.promise; return "setTimeout(() => { for (const end = Date.now() + 400; Date.now() < end;); }, 100);"; }],
  ]);
  const BUSY = "<script>onload = () => requestAnimationFrame(() => { for (const end = Date.now() + 7000; Date.now() < end;); });</script>";
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async ({ url }) => {
      const [, colour, name = ""] = new URL(url).pathname.split("/");
      if (colour === "script") {
        return new Response(await SCRIPTS.get(name)?.(), { headers: { "content-type": "text/javascript" } });
      }
      if (name === "next") {
        nextRequested.resolve();
        await Bun.sleep(200);
      }
      const script = SCRIPTS.has(name) ? `<script async src="/script/${name}"></script>` : name === "busy" ? BUSY : "";
      return new Response(`<!doctype html><body style="background:${colour}">${script}`, { headers: { "content-type": "text/html" } });
    },
  });
  const baseUrl = server.url.origin;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "record-user-journey-"));
    chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(dir, "profile")}`, "--no-first-run"]);
    port = await portOf(chrome);
  }, TIMEOUT_MS);

  afterAll(async () => {
    if (chrome?.kill()) await once(chrome, "exit");
    await server.stop(true);
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  // Records the journey in a tab that shows a red page, and returns the path of the clip.
  const record = async (name: string, journey: Readonly<Record<string, unknown>>, nodeArgs: readonly string[] = []): Promise<string> => {
    const file = join(dir, `${name}.json`);
    const out = join(dir, name);
    await fetch(`http://127.0.0.1:${port}/json/new?${baseUrl}/red/${name}`, { method: "PUT" });
    await writeFile(file, JSON.stringify({ name, baseUrl, targetMatch: `/red/${name}$`, viewport: { width: 640, height: 360 }, tailMs: 200, ...journey }));
    await run("node", [...nodeArgs, DRIVER, file, "--port", port, "--out", out]);
    return join(out, `${name}.mp4`);
  };

  // The colours of the clip from start to end, without repeats. Red, green and blue are each on or off.
  const COLOURS = new Map([["100", "red"], ["010", "lime"], ["001", "blue"]]);
  const coloursOf = async (mp4: string): Promise<readonly string[]> => {
    const { stdout } = await run("ffmpeg", ["-v", "error", "-i", mp4, "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer" });
    const names = Array.from({ length: stdout.length / 3 }, (_, index) => {
      const key = [...stdout.subarray(index * 3, index * 3 + 3)].map((channel) => (channel > 127 ? 1 : 0)).join("");
      return COLOURS.get(key) ?? key;
    });
    return names.filter((name, index) => index === 0 || name !== names.at(index - 1));
  };

  test("start with the first page that the journey opens", async () => {
    const mp4 = await record("goto", { steps: [{ goto: "/lime", settle: 300 }] });
    expect(await coloursOf(mp4)).toEqual(["lime"]);
  }, TIMEOUT_MS);

  test("start with that page also when it is painted before it has loaded", async () => {
    const mp4 = await record("painted-first", { steps: [{ goto: "/lime/slow", settle: 300 }] });
    expect(await coloursOf(mp4)).toEqual(["lime"]);
  }, TIMEOUT_MS);

  test("start with that page also when the page before it is still loading", async () => {
    const mp4 = await record("unfinished", { steps: [{ goto: "/lime/next", settle: 300 }] });
    expect(await coloursOf(mp4)).toEqual(["lime"]);
  }, TIMEOUT_MS);

  test("start with that page also when a picture of the page before comes late", async () => {
    const mp4 = await record("late", { steps: [{ goto: "/lime", settle: 300 }] }, ["--import", join(import.meta.dir, "late-picture.ts")]);
    expect(await coloursOf(mp4)).toEqual(["lime"]);
  }, TIMEOUT_MS);

  test("start with that page also when the recording ends at once", async () => {
    const mp4 = await record("short", { tailMs: 0, steps: [{ goto: "/lime", settle: 0 }] });
    expect(await coloursOf(mp4)).toEqual(["lime"]);
  }, TIMEOUT_MS);

  test("start with that page also after steps that show nothing", async () => {
    const mp4 = await record("silent-steps", {
      checks: { page: { path: "/red/check" } },
      steps: [
        { verifyViewport: true },
        { read: { js: "document.title", as: "title" } },
        { check: "page" },
        { expect: { selector: "body" } },
        { block: [] },
        { armKill: true },
        { resetTimeline: true },
        { goto: "/lime", settle: 300 },
      ],
    });
    expect(await coloursOf(mp4)).toEqual(["lime"]);
  }, TIMEOUT_MS);

  test("start at the time that journey.json gives as firstMeta", async () => {
    await record("first-meta", { steps: [{ goto: "/lime", settle: 300 }, { read: { js: "performance.timeOrigin", as: "openedMs" } }] });
    const { facts, firstMeta } = JSON.parse(await readFile(join(dir, "first-meta", "journey.json"), "utf8"));
    expect(firstMeta.timestamp * 1000).toBeGreaterThan(facts.openedMs);
  }, TIMEOUT_MS);

  test("start with the current page when the journey shows it first", async () => {
    const mp4 = await record("current-page", { steps: [{ hold: 300 }, { goto: "/lime", settle: 300 }] });
    expect(await coloursOf(mp4)).toEqual(["red", "lime"]);
  }, TIMEOUT_MS);

  test("start at the capture step when captureFrom is manual", async () => {
    const mp4 = await record("manual", {
      captureFrom: "manual",
      steps: [{ goto: "/lime", settle: 300 }, { goto: "/blue", settle: 300 }, { capture: "start" }, { hold: 300 }],
    });
    expect(await coloursOf(mp4)).toEqual(["blue"]);
  }, TIMEOUT_MS);

  test("do not come when Chrome refuses every capture, and the run fails with the reason", async () => {
    const recording = record("refused", { quality: 92.5, steps: [] });
    await expect(recording).rejects.toMatchObject({ code: 1, stdout: expect.stringContaining("Chrome never started the capture: Invalid parameters") });
  }, TIMEOUT_MS);

  test("do not come when the page is busy until the recording ends, and the run fails with the reason", async () => {
    const [{ status }] = await Promise.allSettled([record("no-picture", { tailMs: 0, steps: [{ goto: "/lime/busy", settle: 0 }] })]);
    const { aborted } = JSON.parse(await readFile(join(dir, "no-picture", "journey.json"), "utf8"));
    expect({ status, aborted }).toEqual({ status: "rejected", aborted: "Chrome sent no picture" });
  }, TIMEOUT_MS);

  test("do not come when the journey never starts the capture, and the run still ends as a success", async () => {
    await record("no-capture", { captureFrom: "manual", steps: [{ goto: "/lime", settle: 0 }] });
    const { frames } = JSON.parse(await readFile(join(dir, "no-capture", "journey.json"), "utf8"));
    expect(frames).toBe(0);
  }, TIMEOUT_MS);
});
