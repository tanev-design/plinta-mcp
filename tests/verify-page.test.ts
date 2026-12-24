import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { validateVerifyUrl, verifyPage } from "../src/verify-page.js";

const VALID_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">' +
  '<rect width="48" height="48" fill="#1a1a1a"/></svg>';

const CLEAN_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Clean Accessible Fixture</title>
  <link rel="icon" href="data:,">
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: system-ui, sans-serif;
      color: #111111;
      background: #ffffff;
      max-width: 100%;
    }
    main { max-width: 680px; margin: 0 auto; }
    img { display: block; width: 48px; height: 48px; }
  </style>
</head>
<body>
  <main>
    <h1>Plinta Verification Fixture</h1>
    <p>Accessible contrast, single heading, valid image, and zero overflow.</p>
    <img src="/ok.svg" alt="Monochrome square emblem" width="48" height="48">
  </main>
</body>
</html>`;

const BROKEN_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Broken Fixture</title>
  <link rel="icon" href="data:,">
  <style>
    body { margin: 0; padding: 16px; background: #fff; color: #111; }
    .overflow-box { width: 2200px; height: 40px; background: #eee; }
  </style>
</head>
<body>
  <main>
    <h1>Broken Page Test</h1>
    <div class="overflow-box">Wide element forcing horizontal scroll</div>
    <img src="/missing.png">
  </main>
  <script>
    console.error("synthetic console failure from broken fixture");
    setTimeout(() => {
      throw new Error("synthetic uncaught page error");
    }, 10);
  </script>
</body>
</html>`;

let server: http.Server;
let baseUrl = "";
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plinta-verify-"));
  tmpDirs.push(dir);
  return dir;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const reqPath = (req.url ?? "/").split("?")[0];
    if (reqPath === "/clean") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(CLEAN_HTML);
      return;
    }
    if (reqPath === "/broken") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(BROKEN_HTML);
      return;
    }
    if (reqPath === "/redirect-metadata") {
      res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
      return;
    }
    if (reqPath === "/redirect-clean") {
      res.writeHead(302, { Location: "/clean" });
      res.end();
      return;
    }
    if (reqPath === "/ok.svg") {
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      res.end(VALID_SVG);
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe("validateVerifyUrl (SSRF & protocol guard)", () => {
  it("allows http/https including localhost and 127.0.0.1", () => {
    expect(validateVerifyUrl("http://127.0.0.1:3000/").hostname).toBe("127.0.0.1");
    expect(validateVerifyUrl("http://localhost:8080/test").hostname).toBe("localhost");
    expect(validateVerifyUrl("https://example.com/page").protocol).toBe("https:");
  });

  it("blocks file:, javascript:, data:, cloud metadata 169.254.169.254, 0.0.0.0, and IPv6 link-local/mapped addresses", async () => {
    expect(() => validateVerifyUrl("file:///C:/Windows/win.ini")).toThrow(/Blocked URL protocol/i);
    expect(() => validateVerifyUrl("javascript:alert(1)")).toThrow(/Blocked URL protocol/i);
    expect(() => validateVerifyUrl("data:text/html,<h1>x</h1>")).toThrow(/Blocked URL protocol/i);
    expect(() => validateVerifyUrl("http://169.254.169.254/latest/meta-data/")).toThrow(/Blocked link-local/i);
    expect(() => validateVerifyUrl("http://169.254.10.20/")).toThrow(/Blocked link-local/i);
    expect(() => validateVerifyUrl("http://0.0.0.0:8080/")).toThrow(/Blocked link-local/i);
    expect(() => validateVerifyUrl("http://[::ffff:169.254.169.254]/")).toThrow(/Blocked link-local/i);
    expect(() => validateVerifyUrl("http://[fe80::1]/")).toThrow(/Blocked link-local/i);
    expect(() => validateVerifyUrl("http://metadata.google.internal/")).toThrow(/Blocked cloud metadata/i);

    // Also verify verifyPage rejects immediately before launching browser
    await expect(verifyPage({ url: "file:///etc/passwd" })).rejects.toThrow(/Blocked URL protocol/i);
    await expect(verifyPage({ url: "http://169.254.169.254/latest/meta-data/" })).rejects.toThrow(
      /Blocked link-local/i
    );
  });
});

describe("verifyPage (live Playwright + axe-core)", () => {
  it("passes cleanly on an accessible page across desktop + mobile and saves screenshots inside allowedRoots", async () => {
    const shotDir = makeTmpDir();
    const report = await verifyPage({
      url: `${baseUrl}/clean`,
      screenshotDir: shotDir,
      allowedRoots: [shotDir],
      runAxe: true
    });

    expect(report.passed).toBe(true);
    expect(report.viewports).toHaveLength(2);
    expect(report.summary.viewportsChecked).toBe(2);
    expect(report.summary.viewportsPassed).toBe(2);
    expect(report.summary.totalConsoleErrors).toBe(0);
    expect(report.summary.totalPageErrors).toBe(0);
    expect(report.summary.totalFailedRequests).toBe(0);
    expect(report.summary.maxHorizontalOverflowPx).toBe(0);
    expect(report.summary.totalBrokenImages).toBe(0);
    expect(report.summary.totalMissingAlt).toBe(0);
    expect(report.summary.axeAvailable).toBe(true);
    expect(report.summary.axeCritical).toBe(0);
    expect(report.summary.axeSerious).toBe(0);

    for (const vp of report.viewports) {
      expect(vp.passed).toBe(true);
      expect(vp.h1Count).toBe(1);
      expect(vp.httpStatus).toBe(200);
      expect(vp.loadMs).toBeGreaterThanOrEqual(0);
      expect(vp.cls).toBeLessThanOrEqual(0.1);
      expect(vp.screenshotPath).toBeTruthy();
      expect(fs.existsSync(vp.screenshotPath!)).toBe(true);
      expect(fs.statSync(vp.screenshotPath!).size).toBeGreaterThan(500);
    }
  }, 30000);

  it("fails on a broken page and reports exact overflow, missing alt, console error, broken image, failed request, and axe violations", async () => {
    const report = await verifyPage({
      url: `${baseUrl}/broken`,
      viewports: [{ name: "mobile", width: 390, height: 844 }],
      runAxe: true
    });

    expect(report.passed).toBe(false);
    expect(report.viewports).toHaveLength(1);

    const vp = report.viewports[0]!;
    expect(vp.passed).toBe(false);
    expect(vp.horizontalOverflowPx).toBeGreaterThan(1000);
    expect(vp.missingAltCount).toBe(1);
    expect(vp.brokenImages.some((src) => src.includes("/missing.png"))).toBe(true);
    expect(vp.failedRequests.some((r) => r.url.includes("/missing.png") && r.status === 404)).toBe(true);
    expect(vp.consoleErrors.some((msg) => msg.includes("synthetic console failure"))).toBe(true);
    expect(vp.pageErrors.some((msg) => msg.includes("synthetic uncaught page error"))).toBe(true);
    expect(vp.axeViolations.available).toBe(true);
    expect(vp.axeViolations.critical + vp.axeViolations.serious).toBeGreaterThan(0);
    expect(vp.axeViolations.items.some((v) => v.id === "image-alt")).toBe(true);
    expect(vp.failures.length).toBeGreaterThanOrEqual(6);
  }, 30000);

  it("immediately blocks HTTP 302 redirects to cloud metadata IP 169.254.169.254 and allows safe local redirects", async () => {
    const start = Date.now();
    await expect(
      verifyPage({
        url: `${baseUrl}/redirect-metadata`,
        viewports: [{ name: "desktop", width: 1280, height: 720 }],
        runAxe: false
      })
    ).rejects.toThrow(/Blocked redirect/i);
    // Must fail fast without waiting for network timeout
    expect(Date.now() - start).toBeLessThan(8000);

    const safeRedirect = await verifyPage({
      url: `${baseUrl}/redirect-clean`,
      viewports: [{ name: "desktop", width: 1280, height: 720 }],
      runAxe: false
    });
    expect(safeRedirect.passed).toBe(true);
    expect(safeRedirect.viewports[0]?.title).toBe("Clean Accessible Fixture");
  }, 20000);

  it("respects runAxe: false and skips axe-core execution cleanly", async () => {
    const report = await verifyPage({
      url: `${baseUrl}/clean`,
      viewports: [{ name: "desktop", width: 1280, height: 720 }],
      runAxe: false
    });
    expect(report.passed).toBe(true);
    expect(report.axeSource).toBeNull();
    expect(report.viewports[0]?.axeViolations.available).toBe(false);
    expect(report.viewports[0]?.axeViolations.note).toMatch(/skipped/i);
  }, 20000);

  it("rejects screenshotDir outside allowedRoots via resolveAllowedDir", async () => {
    const allowed = makeTmpDir();
    const outside = makeTmpDir();

    await expect(
      verifyPage({
        url: `${baseUrl}/clean`,
        screenshotDir: outside,
        allowedRoots: [allowed]
      })
    ).rejects.toThrow(/Access denied/i);
  });
});
