import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractProtectedTokens,
  isBgPolishConfigured,
  polishBulgarian,
  verifyProtectedTokens
} from "../src/bg-polish.js";

const openServers: http.Server[] = [];

async function startMockBgGptServer(
  responder: (body: { model: string; messages: Array<{ role: string; content: string }> }, auth?: string) => string
): Promise<{ baseUrl: string }> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      if (req.url !== "/v1/chat/completions") {
        res.writeHead(404);
        res.end();
        return;
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      const content = responder(parsed, req.headers.authorization);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-bggpt",
          choices: [{ message: { role: "assistant", content } }]
        })
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  openServers.push(server);
  const addr = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${addr.port}/v1` };
}

afterEach(async () => {
  for (const server of openServers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("bg-polish protected token extraction & verification", () => {
  it("extracts placeholders, mustache, printf, HTML tags, URLs, and inline code without false positives on percentages", () => {
    const sample =
      "Здравейте, {{userName}}! Имате {count} нови задачи (%s, 50% завършени) в <strong>проекта</strong> — стартирайте `plinta_gate` и вижте [документацията](https://plinta.dev/docs?lang=bg).";

    const tokens = extractProtectedTokens(sample);
    expect(tokens).toEqual([
      "{{userName}}",
      "{count}",
      "%s",
      "<strong>",
      "</strong>",
      "`plinta_gate`",
      "https://plinta.dev/docs?lang=bg"
    ]);
    // 50% must not be falsely flagged as a printf specifier
    expect(tokens).not.toContain("%");
  });

  it("passes when every protected token survives intact and flags dropped or altered tokens", () => {
    const original =
      "Здравей, {{user}}! Запазихме {count} файла (%s) в <em>папката</em> — виж `npm run build` на https://plinta.dev/guide.";
    const goodPolish =
      "Здравей, {{user}}! Успешно запазихме {count} файла (%s) в <em>папката</em>. Изпълни `npm run build` и прегледай https://plinta.dev/guide.";

    const passCheck = verifyProtectedTokens(original, goodPolish);
    expect(passCheck.preservedTokensOk).toBe(true);
    expect(passCheck.missingTokens).toEqual([]);

    const brokenPolish =
      "Здравей, {user}! Успешно запазихме няколко файла (%s) в <em>папката</em>. Изпълни `npm run build`.";
    const failCheck = verifyProtectedTokens(original, brokenPolish);
    expect(failCheck.preservedTokensOk).toBe(false);
    expect(failCheck.missingTokens).toEqual(
      expect.arrayContaining(["{{user}}", "{count}", "https://plinta.dev/guide"])
    );
  });

  it("detects when single-brace {name} is dropped even if {{name}} remains", () => {
    const original = "Профил {{name}} има прякор {name}.";
    const dropped = "Профил {{name}} има нов прякор.";
    const check = verifyProtectedTokens(original, dropped);
    expect(check.preservedTokensOk).toBe(false);
    expect(check.missingTokens).toEqual(["{name}"]);
  });
});

describe("polishBulgarian configuration & mock BgGPT HTTP server", () => {
  it("returns structured error with .env setup instructions when unconfigured", async () => {
    const emptyEnv: NodeJS.ProcessEnv = {};
    expect(isBgPolishConfigured(emptyEnv)).toBe(false);

    const res = await polishBulgarian(
      { text: "Запази промените в {project}.", tone: "ui", register: "Вие" },
      emptyEnv
    );

    expect(res.ok).toBe(false);
    expect(res.configured).toBe(false);
    expect(res.polishedText).toBeNull();
    expect(res.error).toMatch(/BGGPT_API_KEY.*BGGPT_BASE_URL/i);
    expect(res.setupInstructions).toContain("BGGPT_API_KEY=");
    expect(res.setupInstructions).toContain("BGGPT_BASE_URL=");
    expect(res.setupInstructions).toContain("BGGPT_MODEL=");
    expect(res.protectedTokens).toEqual(["{project}"]);
  });

  it("calls mock BgGPT OpenAI-compatible server, verifies preserved tokens, and passes tone/register", async () => {
    let capturedSystem = "";
    let capturedModel = "";
    let capturedAuth: string | undefined;

    const { baseUrl } = await startMockBgGptServer((body, auth) => {
      capturedModel = body.model;
      capturedAuth = auth;
      capturedSystem = body.messages.find((m) => m.role === "system")?.content ?? "";
      return "Вашите промени в {project} са запазени. Вижте <strong>отчета</strong> на https://plinta.dev/reports с `plinta_gate`.";
    });

    const fakeKey = ["bggpt", "test", "key12345"].join("_");
    const env: NodeJS.ProcessEnv = {
      BGGPT_BASE_URL: baseUrl,
      BGGPT_API_KEY: fakeKey,
      BGGPT_MODEL: "BgGPT-4-27B"
    };

    expect(isBgPolishConfigured(env)).toBe(true);

    const result = await polishBulgarian(
      {
        text: "Промените ти в {project} бяха запазени. Провери <strong>отчета</strong> на https://plinta.dev/reports чрез `plinta_gate`.",
        tone: "business",
        register: "Вие",
        context: "save confirmation banner"
      },
      env
    );

    expect(result.ok).toBe(true);
    expect(result.configured).toBe(true);
    expect(result.preservedTokensOk).toBe(true);
    expect(result.missingTokens).toEqual([]);
    expect(result.model).toBe("BgGPT-4-27B");
    expect(capturedModel).toBe("BgGPT-4-27B");
    expect(capturedAuth).toBe(`Bearer ${fakeKey}`);
    expect(capturedSystem).toContain("Вие");
    expect(capturedSystem).toContain("{project}");
    expect(JSON.stringify(result)).not.toContain(fakeKey);
  });

  it("flags preservedTokensOk=false with missingTokens when mock BgGPT drops a placeholder", async () => {
    const { baseUrl } = await startMockBgGptServer(() => {
      return "Добре дошъл обратно! Провери настройките на https://plinta.dev/settings.";
    });

    const env: NodeJS.ProcessEnv = { BGGPT_BASE_URL: baseUrl };
    const result = await polishBulgarian(
      {
        text: "Добре дошъл, {{firstName}}! Провери {pendingCount} настройки на https://plinta.dev/settings.",
        tone: "casual",
        register: "ти"
      },
      env
    );

    expect(result.ok).toBe(true);
    expect(result.configured).toBe(true);
    expect(result.preservedTokensOk).toBe(false);
    expect(result.missingTokens).toEqual(["{{firstName}}", "{pendingCount}"]);
    expect(result.warning).toMatch(/dropped/i);
  });

  it("blocks SSRF metadata IP in BGGPT_BASE_URL", async () => {
    await expect(
      polishBulgarian(
        { text: "Тест", tone: "ui", register: "Вие" },
        { BGGPT_BASE_URL: "http://169.254.169.254/v1" }
      )
    ).rejects.toThrow(/Blocked/i);
  });
});
