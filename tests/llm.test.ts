import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  calculateHardwareFit,
  estimateKvCacheGiB,
  estimateWeightsGiB,
  MODEL_PRESET_IDS
} from "../src/hardware-fit.js";
import { runLlmEval } from "../src/llm-eval.js";
import { assertSafeLlmUrl, probeLlmEndpoint, resolveApiKeyFromEnv } from "../src/llm-probe.js";

const openServers: http.Server[] = [];
const tmpDirs: string[] = [];

async function startMockServer(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void
): Promise<{ baseUrl: string; rootUrl: string; server: http.Server }> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      handler(req, body, res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  openServers.push(server);
  const addr = server.address() as AddressInfo;
  const rootUrl = `http://127.0.0.1:${addr.port}`;
  return { rootUrl, baseUrl: `${rootUrl}/v1`, server };
}

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plinta-llm-eval-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const server of openServers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("calculateHardwareFit", () => {
  it("supports all 6 built-in model presets", () => {
    expect(MODEL_PRESET_IDS).toEqual(
      expect.arrayContaining([
        "qwen4-35b-a3b-4bit",
        "qwen4-35b-a3b-2bit",
        "bggpt-4-q3.8-27b-q4",
        "llama-3.3-70b-q4",
        "qwen2.5-coder-14b-q4",
        "gemma-3-12b-q4"
      ])
    );

    for (const preset of MODEL_PRESET_IDS) {
      const report = calculateHardwareFit({ vramGb: 24, ramGb: 64, preset });
      expect(report.model.presetId).toBe(preset);
      expect(report.memoryBreakdownGiB.weightsGiB).toBeGreaterThan(0);
      expect(report.memoryBreakdownGiB.kvCacheGiB).toBeGreaterThan(0);
      expect(report.llamaServer.command).toContain("llama-server");
    }
  });

  it("fits tight 12 GB GPU for Qwen 2.5 Coder 14B at 8K q8_0 and spills to hybrid at 32K f16", () => {
    const tightFit = calculateHardwareFit({
      vramGb: 12,
      ramGb: 32,
      preset: "qwen2.5-coder-14b-q4",
      contextLength: 8192,
      kvCacheQuant: "q8_0"
    });
    expect(tightFit.model.architecture).toBe("dense");
    expect(tightFit.placement.fitMode).toBe("full_vram");
    expect(tightFit.placement.fitsFullyInVram).toBe(true);
    expect(tightFit.placement.ramUsedGiB).toBe(0);
    expect(tightFit.placement.vramHeadroomGiB).toBeGreaterThan(0);
    expect(tightFit.llamaServer.flags).toContain("-ngl");
    expect(tightFit.llamaServer.flags).toContain("99");

    const spilled = calculateHardwareFit({
      vramGb: 12,
      ramGb: 32,
      preset: "qwen2.5-coder-14b-q4",
      contextLength: 32768,
      kvCacheQuant: "f16"
    });
    expect(spilled.placement.fitMode).toBe("hybrid_vram_ram");
    expect(spilled.placement.fitsFullyInVram).toBe(false);
    expect(spilled.placement.gpuLayers).toBeLessThan(spilled.placement.totalLayers);
    expect(spilled.placement.ramUsedGiB).toBeGreaterThan(0);
    expect(spilled.recommendations.some((r) => r.includes("q8_0"))).toBe(true);
  });

  it("models MoE Qwen 4 35B-A3B on 12 GB VRAM + 32 GB RAM with --lazy-mode on and vision mmproj", () => {
    const qwen4 = calculateHardwareFit({
      vramGb: 12,
      ramGb: 32,
      preset: "qwen4-35b-a3b-4bit"
    });

    expect(qwen4.model.architecture).toBe("moe");
    expect(qwen4.model.totalParamsB).toBe(35);
    expect(qwen4.model.activeParamsB).toBe(3);
    expect(qwen4.memoryBreakdownGiB.weightsGiB).toBe(29.27);
    expect(qwen4.memoryBreakdownGiB.visionMmprojGiB).toBe(0.84);
    expect(qwen4.memoryBreakdownGiB.overheadGiB).toBe(1);
    expect(qwen4.placement.fitsFullyInVram).toBe(false);
    expect(qwen4.placement.needsLazyMode).toBe(true);
    expect(qwen4.placement.nvmeStreamGiB).toBeGreaterThan(0);
    expect(qwen4.performance.speedTier).toBe("fast");
    expect(qwen4.llamaServer.command).toContain("--load-mode none --lazy-mode on");
    expect(qwen4.llamaServer.command).toContain("--mmproj mmproj-BF16.gguf");
    expect(qwen4.llamaServer.command).toContain("-ot exps=CPU");

    // 2-bit fast mode on 12 GB VRAM + 32 GB RAM also enables lazy PLE streaming
    const qwen4Fast = calculateHardwareFit({
      vramGb: 12,
      ramGb: 32,
      preset: "qwen4-35b-a3b-2bit"
    });
    expect(qwen4Fast.placement.needsLazyMode).toBe(true);
    expect(qwen4Fast.llamaServer.command).toContain("--cache-type-k q4_0");
    expect(qwen4Fast.llamaServer.command).toContain("--load-mode none --lazy-mode on");

    // On a tighter 16 GB RAM machine, it switches cleanly to lazy_nvme_offload
    const tighter = calculateHardwareFit({
      vramGb: 12,
      ramGb: 16,
      preset: "qwen4-35b-a3b-4bit"
    });
    expect(tighter.placement.fitMode).toBe("lazy_nvme_offload");
    expect(tighter.placement.needsLazyMode).toBe(true);
  });

  it("computes accurate KV-cache scaling across quantizations and context lengths", () => {
    const kvF16_8k = estimateKvCacheGiB(48, 8, 128, 8192, "f16");
    const kvF16_16k = estimateKvCacheGiB(48, 8, 128, 16384, "f16");
    const kvQ8_8k = estimateKvCacheGiB(48, 8, 128, 8192, "q8_0");
    const kvQ4_8k = estimateKvCacheGiB(48, 8, 128, 8192, "q4_0");

    // 2 * 48 * 8 * 128 * 8192 * 2 / 1024^3 = 1.5 GiB exact
    expect(kvF16_8k).toBeCloseTo(1.5, 5);
    expect(kvF16_16k).toBeCloseTo(3.0, 5);
    expect(kvQ8_8k).toBeCloseTo(1.5 * (34 / 64), 5);
    expect(kvQ4_8k).toBeCloseTo(1.5 * (18 / 64), 5);
    expect(kvF16_8k).toBeGreaterThan(kvQ8_8k);
    expect(kvQ8_8k).toBeGreaterThan(kvQ4_8k);
  });

  it("supports full custom dense and MoE specs and flags insufficient memory on 70B dense", () => {
    const customWeights = estimateWeightsGiB(8, "Q4_K_M");
    expect(customWeights).toBeGreaterThan(4.2);
    expect(customWeights).toBeLessThan(4.8);

    const custom = calculateHardwareFit({
      vramGb: 8,
      ramGb: 16,
      modelName: "Custom-8B",
      totalParamsB: 8,
      quant: "IQ4_XS",
      contextLength: 8192,
      kvCacheQuant: "q8_0",
      layers: 32,
      kvHeads: 8,
      headDim: 128
    });
    expect(custom.model.presetId).toBeNull();
    expect(custom.placement.fitsFullyInVram).toBe(true);
    expect(custom.performance.speedTier).toBe("blazing");

    const tooBig = calculateHardwareFit({
      vramGb: 8,
      ramGb: 16,
      preset: "llama-3.3-70b-q4"
    });
    expect(tooBig.placement.fitMode).toBe("insufficient");
    expect(tooBig.performance.speedTier).toBe("very_slow");

    expect(() => calculateHardwareFit({ vramGb: 12, ramGb: 32 })).toThrow(/preset.*totalParamsB/i);
  });
});

describe("SSRF guard & env-only API key resolution", () => {
  it("blocks cloud metadata 169.254.169.254, encoded forms, 0.0.0.0, and non-HTTP schemes", () => {
    expect(() => assertSafeLlmUrl("http://169.254.169.254/latest/meta-data/")).toThrow(/Blocked/i);
    expect(() => assertSafeLlmUrl("http://169.254.0.1:8081/v1")).toThrow(/Blocked/i);
    expect(() => assertSafeLlmUrl("http://2852039166/v1")).toThrow(/Blocked/i);
    expect(() => assertSafeLlmUrl("http://[::ffff:169.254.169.254]/v1")).toThrow(/Blocked/i);
    expect(() => assertSafeLlmUrl("http://metadata.google.internal/computeMetadata/v1")).toThrow(/Blocked/i);
    expect(() => assertSafeLlmUrl("http://0.0.0.0:8081/v1")).toThrow(/Blocked/i);
    expect(() => assertSafeLlmUrl("file:///etc/passwd")).toThrow(/Blocked URL protocol/i);
    expect(() => assertSafeLlmUrl("http://user:pass@127.0.0.1:8081/v1")).toThrow(/embedded credentials/i);

    // Localhost and normal hosts are permitted
    expect(assertSafeLlmUrl("http://127.0.0.1:8081/v1").hostname).toBe("127.0.0.1");
    expect(assertSafeLlmUrl("http://localhost:11434/v1").hostname).toBe("localhost");
    expect(assertSafeLlmUrl("https://api.openai.com/v1").hostname).toBe("api.openai.com");
  });

  it("rejects raw secret keys in apiKeyEnv and only reads valid env var names", () => {
    const fakeSecret = ["sk", "test", "secretvalue123456"].join("-");
    expect(() => resolveApiKeyFromEnv(fakeSecret)).toThrow(/environment variable NAME/i);

    const resolved = resolveApiKeyFromEnv("MY_LOCAL_LLM_KEY", { MY_LOCAL_LLM_KEY: fakeSecret });
    expect(resolved.present).toBe(true);
    expect(resolved.apiKey).toBe(fakeSecret);
  });
});

describe("probeLlmEndpoint (mock OpenAI-compatible HTTP server)", () => {
  it("probes /health, /models, SSE streaming chat TTFT/tok/s, and get_status tool call", async () => {
    const authHeadersSeen: Array<string | undefined> = [];
    const { baseUrl } = await startMockServer((req, body, res) => {
      authHeadersSeen.push(req.headers.authorization);

      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      }
      if (req.url === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "qwen4-35b-a3b" }] }));
        return;
      }
      if (req.url === "/v1/chat/completions") {
        const payload = JSON.parse(body) as { stream?: boolean; tools?: unknown[] };
        if (payload.tools && payload.tools.length > 0) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              id: "chatcmpl-tool",
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: {
                          name: "get_status",
                          arguments: JSON.stringify({ service: "api" })
                        }
                      }
                    ]
                  }
                }
              ],
              usage: { prompt_tokens: 40, completion_tokens: 12 }
            })
          );
          return;
        }

        // Stream SSE response with small delay between chunks to verify TTFT < totalMs
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "O" } }] })}\n\n`);
        setTimeout(() => {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "K" } }], usage: { completion_tokens: 2 } })}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
        }, 15);
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    const testSecret = ["tok", "probe", "987654321"].join("_");
    const report = await probeLlmEndpoint(
      { baseUrl, apiKeyEnv: "TEST_PROBE_KEY", testToolCall: true, timeoutMs: 5000 },
      { TEST_PROBE_KEY: testSecret }
    );

    expect(report.ok).toBe(true);
    expect(report.selectedModel).toBe("qwen4-35b-a3b");
    expect(report.authHeaderSent).toBe(true);
    expect(authHeadersSeen.every((h) => h === `Bearer ${testSecret}`)).toBe(true);
    // Secret value must NEVER appear in serialized report
    expect(JSON.stringify(report)).not.toContain(testSecret);

    expect(report.health.ok).toBe(true);
    expect(report.health.status).toBe("ok");
    expect(report.models.ok).toBe(true);
    expect(report.models.available).toEqual(["qwen4-35b-a3b"]);

    expect(report.chat.ok).toBe(true);
    expect(report.chat.streamed).toBe(true);
    expect(report.chat.sampleOutput).toBe("OK");
    expect(report.chat.ttftMs).not.toBeNull();
    expect(report.chat.totalMs).not.toBeNull();
    expect(report.chat.tokensPerSecond).toBeGreaterThan(0);

    expect(report.toolCall.tested).toBe(true);
    expect(report.toolCall.ok).toBe(true);
    expect(report.toolCall.toolName).toBe("get_status");
    expect(report.toolCall.argumentsValidJson).toBe(true);
    expect(report.toolCall.parsedArguments).toEqual({ service: "api" });
  });

  it("reports invalid tool_call JSON accurately and rejects SSRF 169.254.169.254", async () => {
    await expect(probeLlmEndpoint({ baseUrl: "http://169.254.169.254/v1" })).rejects.toThrow(/Blocked/i);

    const { baseUrl } = await startMockServer((req, body, res) => {
      if (req.url === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "broken-tool-model" }] }));
        return;
      }
      if (req.url === "/v1/chat/completions") {
        const payload = JSON.parse(body) as { tools?: unknown[] };
        res.writeHead(200, { "Content-Type": "application/json" });
        if (payload.tools) {
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    tool_calls: [{ function: { name: "get_status", arguments: "{not-valid-json" } }]
                  }
                }
              ]
            })
          );
          return;
        }
        res.end(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            usage: { completion_tokens: 1 }
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const report = await probeLlmEndpoint({ baseUrl, testToolCall: true });
    expect(report.chat.ok).toBe(true);
    expect(report.chat.streamed).toBe(false);
    expect(report.toolCall.ok).toBe(false);
    expect(report.toolCall.argumentsValidJson).toBe(false);
    expect(report.ok).toBe(false);
  });
});

describe("runLlmEval (dry-run, mock live server, and sandboxed casesPath)", () => {
  it("validates bundled evals/cases.json in dryRun mode without network access", async () => {
    const report = await runLlmEval({
      baseUrl: "http://127.0.0.1:8081/v1",
      model: "qwen4-35b-a3b",
      dryRun: true
    });

    expect(report.dryRun).toBe(true);
    expect(report.total).toBe(10);
    expect(report.passed).toBe(10);
    expect(report.accuracyPct).toBe(100);
    expect(report.avgLatencyMs).toBe(0);
  });

  it("executes all 10 bundled cases against a mock OpenAI server and scores passes & failures accurately", async () => {
    const { baseUrl } = await startMockServer((req, body, res) => {
      if (req.url !== "/v1/chat/completions") {
        res.writeHead(404);
        res.end();
        return;
      }
      const payload = JSON.parse(body) as { messages: Array<{ role: string; content: string }> };
      const userPrompt = payload.messages.find((m) => m.role === "user")?.content ?? "";

      let toolName = "plinta_route";
      let args: Record<string, unknown> = { prompt: userPrompt };

      if (userPrompt.includes("кърнинг")) {
        toolName = "plinta_search_terms";
        args = { query: "кърнинг", lang: "bg" };
      } else if (userPrompt.includes("Core Web Vitals")) {
        toolName = "plinta_search_terms";
        args = { query: "CLS", lang: "en" };
      } else if (userPrompt.includes("ID 07")) {
        toolName = "plinta_get_playbook";
        args = { id: "07" };
      } else if (userPrompt.includes("p03")) {
        toolName = "plinta_get_prompt";
        // Intentionally return wrong ID to verify value mismatch detection!
        args = { id: "p99" };
      } else if (userPrompt.includes("./demo-site")) {
        toolName = "plinta_gate";
        args = { targetDir: "./demo-site" };
      } else if (userPrompt.includes("Estimate how many tokens")) {
        toolName = "plinta_budget_report";
        args = { prompt: userPrompt };
      } else if (userPrompt.includes("corpus and sandbox roots are healthy")) {
        toolName = "plinta_doctor";
        args = {};
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                tool_calls: [{ function: { name: toolName, arguments: JSON.stringify(args) } }]
              }
            }
          ],
          usage: { prompt_tokens: 120, completion_tokens: 18 }
        })
      );
    });

    const report = await runLlmEval({
      baseUrl,
      model: "mock-local-llm",
      dryRun: false,
      timeoutMs: 5000
    });

    expect(report.dryRun).toBe(false);
    expect(report.total).toBe(10);
    expect(report.passed).toBe(9);
    expect(report.failed).toBe(1);
    expect(report.accuracyPct).toBe(90);
    expect(report.totalPromptTokens).toBe(1200);
    expect(report.totalCompletionTokens).toBe(180);

    const failedCase = report.results.find((r) => r.id === "prompt-dark-theme");
    expect(failedCase?.passed).toBe(false);
    expect(failedCase?.valueMismatches).toEqual([{ key: "id", expected: "p03", actual: "p99" }]);
  });

  it("enforces allowedRoots sandbox on custom casesPath and rejects SSRF URLs", async () => {
    const allowedDir = makeTmpDir();
    const outsideDir = makeTmpDir();
    const outsideCases = path.join(outsideDir, "evil.json");
    fs.writeFileSync(
      outsideCases,
      JSON.stringify([{ id: "c1", prompt: "hi", expect_tool: "plinta_doctor", expect_arg_keys: [] }])
    );

    await expect(
      runLlmEval({ casesPath: outsideCases, dryRun: true }, { allowedRoots: [allowedDir] })
    ).rejects.toThrow(/Access denied/i);

    const safeCases = path.join(allowedDir, "custom.json");
    fs.writeFileSync(
      safeCases,
      JSON.stringify([{ id: "c1", prompt: "check hardware", expect_tool: "plinta_hardware_fit", expect_arg_keys: ["vramGb"] }])
    );
    const ok = await runLlmEval({ casesPath: safeCases, dryRun: true }, { allowedRoots: [allowedDir] });
    expect(ok.total).toBe(1);
    expect(ok.passed).toBe(1);

    await expect(runLlmEval({ baseUrl: "http://169.254.169.254/v1", dryRun: false })).rejects.toThrow(/Blocked/i);
  });
});
