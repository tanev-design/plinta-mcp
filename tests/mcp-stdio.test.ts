import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function cleanEnv(overrides: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (
      k === "PLINTA_MODULES" ||
      k === "BGGPT_API_KEY" ||
      k === "BGGPT_BASE_URL" ||
      k === "BGGPT_MODEL"
    ) {
      continue;
    }
    out[k] = v;
  }
  return { ...out, ...overrides };
}

async function startFixtureServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Plinta MCP E2E Fixture</title>
    <style>
      body { margin: 0; padding: 24px; background: #ffffff; color: #111111; font-family: system-ui, sans-serif; }
      main { max-width: 720px; margin: 0 auto; }
    </style>
  </head>
  <body>
    <main>
      <h1>Plinta Ground-Truth Workbench</h1>
      <p>Clean accessible fixture page for stdio MCP verification.</p>
    </main>
  </body>
</html>`;

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      })
  };
}

describe("MCP stdio end-to-end handshake", () => {
  it("loads lean default modules, executes core tools + live verify_page, blocks traversal, and serves resources", async () => {
    const fixture = await startFixtureServer();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "dist", "index.js")],
      env: cleanEnv({
        PLINTA_ALLOWED_DIRS: repoRoot
      })
    });

    const client = new Client({ name: "plinta-mcp-test-client", version: "1.1.0" });

    try {
      await client.connect(transport);

      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "plinta_budget_report",
        "plinta_doctor",
        "plinta_gate",
        "plinta_get_playbook",
        "plinta_get_prompt",
        "plinta_hardware_fit",
        "plinta_llm_eval",
        "plinta_llm_probe",
        "plinta_route",
        "plinta_search_terms",
        "plinta_verify_page"
      ]);
      expect(names).not.toContain("plinta_bg_polish");

      const doctorRes = await client.callTool({ name: "plinta_doctor", arguments: {} });
      const doctorJson = JSON.parse((doctorRes.content as Array<{ text: string }>)[0]!.text);
      expect(doctorJson.status).toBe("ok");
      expect(doctorJson.activeModules).toEqual(["verify", "llm", "craft"]);
      expect(doctorJson.bgPolishConfigured).toBe(false);
      expect(doctorJson.sourceRepo).toBe("https://github.com/tanev-design/plinta");
      expect(doctorJson.counts.terms).toBe(660);
      expect(doctorJson.counts.prompts).toBe(30);
      expect(doctorJson.counts.playbooks).toBe(13);

      const hwRes = await client.callTool({
        name: "plinta_hardware_fit",
        arguments: {
          vramGb: 12,
          ramGb: 32,
          preset: "qwen4-35b-a3b-4bit"
        }
      });
      const hwJson = JSON.parse((hwRes.content as Array<{ text: string }>)[0]!.text);
      expect(hwJson.model.presetId).toBe("qwen4-35b-a3b-4bit");
      expect(hwJson.placement.needsLazyMode).toBe(true);
      expect(hwJson.llamaServer.flags).toEqual(expect.arrayContaining(["--lazy-mode", "on"]));

      const routeRes = await client.callTool({
        name: "plinta_route",
        arguments: {
          prompt: "Audit Supabase RLS security headers and Playwright E2E tests",
          workspaceDir: repoRoot
        }
      });
      const routeJson = JSON.parse((routeRes.content as Array<{ text: string }>)[0]!.text);
      expect(routeJson.detectedStack).toEqual(expect.arrayContaining(["MCP SDK", "Vitest"]));
      expect(routeJson.budget.savingsPercent).toBeGreaterThanOrEqual(65);

      const route13Res = await client.callTool({
        name: "plinta_route",
        arguments: {
          prompt: "Build a motionsites kinetic anti-slop editorial hero with single-clock scroll choreography"
        }
      });
      const route13Json = JSON.parse((route13Res.content as Array<{ text: string }>)[0]!.text);
      expect(route13Json.playbooksToLoad.map((p: { id: string }) => p.id)).toContain("13");

      const searchRes = await client.callTool({
        name: "plinta_search_terms",
        arguments: { query: "кърнинг", lang: "bg", limit: 2 }
      });
      const searchJson = JSON.parse((searchRes.content as Array<{ text: string }>)[0]!.text);
      expect(searchJson.results[0].id).toBe("g-kerning");

      const verifyRes = await client.callTool({
        name: "plinta_verify_page",
        arguments: {
          url: fixture.url,
          viewports: [{ name: "desktop", width: 1280, height: 800 }],
          runAxe: true
        }
      });
      expect(verifyRes.isError).not.toBe(true);
      const verifyJson = JSON.parse((verifyRes.content as Array<{ text: string }>)[0]!.text);
      expect(verifyJson.passed).toBe(true);
      expect(verifyJson.summary.viewportsChecked).toBe(1);
      expect(verifyJson.summary.totalConsoleErrors).toBe(0);
      expect(verifyJson.summary.maxHorizontalOverflowPx).toBe(0);

      const deniedRes = await client.callTool({
        name: "plinta_gate",
        arguments: { targetDir: path.resolve(repoRoot, "..") }
      });
      expect(deniedRes.isError).toBe(true);

      const statsRes = await client.readResource({ uri: "plinta://stats" });
      const statsJson = JSON.parse((statsRes.contents as Array<{ text: string }>)[0]!.text);
      expect(statsJson.termCount).toBe(660);
      expect(statsJson.playbookCount).toBe(13);
      expect(statsJson.sourceRepo).toBe("https://github.com/tanev-design/plinta");
    } finally {
      await client.close();
      await fixture.close();
    }
  }, 30000);

  it("loads ONLY verify + plinta_doctor when launched with --modules=verify", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "dist", "index.js"), "--modules=verify"],
      env: cleanEnv({
        PLINTA_ALLOWED_DIRS: repoRoot,
        // Even if BgGPT env is set, explicit --modules=verify must stay strictly scoped
        BGGPT_BASE_URL: "http://127.0.0.1:8082/v1"
      })
    });

    const client = new Client({ name: "plinta-mcp-verify-only", version: "1.1.0" });

    try {
      await client.connect(transport);

      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual(["plinta_doctor", "plinta_gate", "plinta_verify_page"]);

      const doctorRes = await client.callTool({ name: "plinta_doctor", arguments: {} });
      const doctorJson = JSON.parse((doctorRes.content as Array<{ text: string }>)[0]!.text);
      expect(doctorJson.activeModules).toEqual(["verify"]);
    } finally {
      await client.close();
    }
  });

  it("auto-enables bg module when BGGPT_BASE_URL is set and --modules is unset", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "dist", "index.js")],
      env: cleanEnv({
        PLINTA_ALLOWED_DIRS: repoRoot,
        BGGPT_BASE_URL: "http://127.0.0.1:8082/v1"
      })
    });

    const client = new Client({ name: "plinta-mcp-bg-auto", version: "1.1.0" });

    try {
      await client.connect(transport);

      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toContain("plinta_bg_polish");
      expect(names).toHaveLength(12);

      const doctorRes = await client.callTool({ name: "plinta_doctor", arguments: {} });
      const doctorJson = JSON.parse((doctorRes.content as Array<{ text: string }>)[0]!.text);
      expect(doctorJson.activeModules).toEqual(["verify", "llm", "craft", "bg"]);
      expect(doctorJson.bgPolishConfigured).toBe(true);
    } finally {
      await client.close();
    }
  });
});
