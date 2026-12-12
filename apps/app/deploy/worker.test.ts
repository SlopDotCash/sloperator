// spec/app/github/index.md, "Story: Add a GitHub account"
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Providers } from "@alchemy.run/cloudflare/Providers";
import * as Workers from "@alchemy.run/cloudflare/Workers";
import * as Test from "@alchemy.run/test/Vitest";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { chromium } from "playwright";
import { expect } from "vitest";
import { hashAssetDirectory, resolveStage, verifyDeploymentEndpoints, workerOnlyProviders } from "vibestack/alchemy";

const distDir = path.resolve(import.meta.dirname, "../dist");
const workerMain = path.resolve(import.meta.dirname, "./worker.ts");
const stage = resolveStage({ mode: "test", cwd: path.resolve(import.meta.dirname, "..") }).stage;
const providers = await workerOnlyProviders<Providers>({ from: import.meta.url });

interface ExchangeCapture {
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

const capturedExchanges: ExchangeCapture[] = [];

const fakeGitHubServer = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      capturedExchanges.push({
        clientId: form.get("client_id") ?? "",
        clientSecret: form.get("client_secret") ?? "",
        code: form.get("code") ?? "",
        codeVerifier: form.get("code_verifier") ?? "",
        redirectUri: form.get("redirect_uri") ?? "",
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ access_token: "gho_test_token_1234567890", token_type: "bearer", scope: "repo,workflow,read:org" }));
    });
    return;
  }
  if (req.method === "GET" && url.pathname === "/user") {
    if (req.headers.authorization !== "Bearer gho_test_token_1234567890") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "Bad credentials" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ login: "grace-hopper", name: "Grace Hopper" }));
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not_found" }));
});

const fakeGitHubOrigin = await new Promise<string>((resolve, reject) => {
  fakeGitHubServer.once("error", reject);
  fakeGitHubServer.listen(0, "127.0.0.1", () => {
    const address = fakeGitHubServer.address() as AddressInfo;
    resolve(`http://127.0.0.1:${address.port}`);
  });
});

const AppStack = Alchemy.Stack(
  "SloperatorWorkerdTest",
  {
    providers,
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const assets = hashAssetDirectory(distDir);
    const worker = yield* Workers.Worker("App", {
      main: workerMain,
      assets: {
        directory: assets.directory,
        hash: assets.hash,
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*"],
      },
      env: {
        GITHUB_AUTH_FLOW: Workers.DurableObject("GitHubAuthFlow"),
        GITHUB_OAUTH_CLIENT_ID: Redacted.make("test-client-id"),
        GITHUB_OAUTH_CLIENT_SECRET: Redacted.make("test-client-secret"),
        GITHUB_OAUTH_BASE: fakeGitHubOrigin,
        GITHUB_API_BASE: fakeGitHubOrigin,
      },
      workersDev: true,
    });
    const unconfigured = yield* Workers.Worker("AppUnconfigured", {
      main: workerMain,
      assets: {
        directory: assets.directory,
        hash: assets.hash,
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*"],
      },
      env: {
        GITHUB_AUTH_FLOW: Workers.DurableObject("GitHubAuthFlow"),
      },
      workersDev: true,
    });
    return { url: worker.url, unconfiguredUrl: unconfigured.url, assetHash: assets.hash };
  }),
);

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers,
  dev: true,
  sidecar: false,
  stage,
});

const stack = beforeAll(deploy(AppStack));
afterAll(
  Effect.ensuring(
    destroy(AppStack),
    Effect.promise(() => new Promise<void>((resolve) => {
      fakeGitHubServer.close(() => resolve());
    })),
  ),
);

function extractCookiePair(setCookie: string | null): string {
  expect(setCookie).not.toBeNull();
  return (setCookie ?? "").split(";")[0] ?? "";
}

test("serves built SPA, security headers, fallback route, and JS assets inside local workerd", Effect.gen(function* () {
  const outputs = yield* stack;
  expect(outputs?.url).toMatch(/^http:\/\/(?:localhost|127\.0\.0\.1):/);
  const url = outputs?.url;
  if (!url) throw new Error("Missing local workerd URL");
  const indexHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
  const scriptMatch = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(indexHtml);
  expect(scriptMatch).not.toBeNull();
  const scriptPath = scriptMatch?.[1] ?? "";
  const securityHeaders = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "content-security-policy": "default-src 'self'",
  };
  const receipt = yield* Effect.promise(() =>
    verifyDeploymentEndpoints(
      url,
      [
        {
          path: "/",
          expectedStatus: 200,
          expectedHeaders: {
            ...securityHeaders,
            "cache-control": "must-revalidate",
          },
          bodyIncludes: ['id="root"'],
        },
        {
          path: "/demo",
          expectedStatus: 200,
          expectedHeaders: {
            ...securityHeaders,
            "cache-control": "must-revalidate",
          },
          bodyIncludes: ['id="root"'],
        },
        {
          path: "/screenshots/accounts.png",
          expectedStatus: 200,
          expectedHeaders: {
            "content-type": "image/png",
            "x-content-type-options": "nosniff",
          },
        },
        {
          path: "/maintainer",
          expectedStatus: 200,
          expectedHeaders: {
            ...securityHeaders,
            "cache-control": "must-revalidate",
          },
          bodyIncludes: ['id="root"'],
        },
        {
          path: scriptPath,
          expectedStatus: 200,
          expectedHeaders: {
            "content-type": "javascript",
            "x-content-type-options": "nosniff",
            "cache-control": "immutable",
          },
        },
      ],
      { assetHash: outputs.assetHash },
    ),
  );
  expect(receipt.ok).toBe(true);
  expect(receipt.probes).toHaveLength(5);
  yield* Effect.promise(async () => {
    const browser = await chromium.launch();
    try {
      const heading = "Automatic repository maintenance and contribution.";
      const card = "https://app.slop.cash/sloperator-card.png";
      const preview = await browser.newPage({ javaScriptEnabled: false });
      await preview.goto(url);
      for (const [property, content] of Object.entries({
        "og:title": `Sloperator — ${heading}`,
        "og:url": "https://app.slop.cash/",
        "og:image": card,
        "og:image:width": "1200",
        "og:image:height": "630",
      })) {
        expect(await preview.locator(`head meta[property="${property}"]`).getAttribute("content")).toBe(content);
      }
      expect(await preview.locator('head meta[name="twitter:card"]').getAttribute("content")).toBe("summary_large_image");
      expect(await preview.locator('head link[rel="alternate"][type="application/json+oembed"]').getAttribute("href")).toBe("https://app.slop.cash/oembed.json");
      const embed = await preview.request.get(`${url}/oembed.json`);
      expect(embed.status()).toBe(200);
      expect(embed.headers()["content-type"]).toContain("application/json");
      expect(await embed.json()).toMatchObject({ type: "photo", version: "1.0", url: card, width: 1200, height: 630 });
      const image = await preview.goto(`${url}/sloperator-card.png`);
      expect(image?.status()).toBe(200);
      expect(image?.headers()["content-type"]).toContain("image/png");
      expect(await preview.locator("img").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1200, 630]);
      await preview.close();

      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(url);
      await page.getByRole("heading", { level: 1, name: heading, exact: true }).waitFor();
      const copy = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      expect(copy).toContain("Sloperator manages multiple subscriptions from each provider");
      expect(copy).toContain("earn money contributing to slop.cash projects.");
      const mac = page.getByRole("link", { name: "macOS", exact: true });
      expect(await mac.getAttribute("href")).toMatch(/releases\/latest\/download\/Sloperator\.dmg$/);
      expect(await page.evaluate(() => performance.getEntriesByType("resource").some((item) => item.name.includes("/runtime-")))).toBe(false);
      const saved = () => page.evaluate(() => Object.keys(localStorage));
      expect(await saved()).toEqual([]);
      expect(await page.locator('a[href^="/demo"]').count()).toBe(0);
      await page.goto(`${url}/demo`);
      const signIn = page.getByRole("button", { name: "Sign in to GitHub" });
      await signIn.waitFor();
      expect(await page.evaluate(() => "sloperatorRead" in window)).toBe(false);
      await signIn.click();
      const fromCli = page.getByRole("button", { name: "Use ada-lovelace from gh" });
      await fromCli.waitFor();
      const choices = await page.getByRole("dialog").getByRole("button").allTextContents();
      expect(choices).toContain("Use ada-lovelace from gh");
      expect(choices).toContain("Continue in the browser");
      expect(choices.indexOf("Use ada-lovelace from gh")).toBeLessThan(choices.indexOf("Continue in the browser"));
      await fromCli.click();
      const account = page.getByRole("button", { name: "Remove ada-lovelace" });
      await account.waitFor();
      await signIn.click();
      const workCli = page.getByRole("button", { name: "Use ada-at-work from gh" });
      await workCli.click();
      await page.getByRole("button", { name: "Remove ada-at-work" }).waitFor();
      await signIn.click();
      const refresh = page.getByRole("button", { name: "Check gh again" });
      await refresh.click();
      await refresh.waitFor();
      expect(await fromCli.count()).toBe(0);
      expect(await workCli.count()).toBe(0);
      await page.getByText("gh auth login --hostname github.com --web", { exact: true }).waitFor();
      expect(await saved()).toEqual([]);
      await page.reload();
      await signIn.waitFor();
      expect(await account.count()).toBe(0);
      await page.getByRole("link", { name: "Back to overview" }).click();
      await mac.waitFor();
      expect(await saved()).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  });
}));

test("returns 503 github_oauth_not_configured when GitHub OAuth secrets are absent", Effect.gen(function* () {
  const outputs = yield* stack;
  const unconfiguredUrl = outputs?.unconfiguredUrl;
  if (!unconfiguredUrl) throw new Error("Missing unconfigured local workerd URL");
  const res = yield* Effect.promise(() => fetch(`${unconfiguredUrl}/api/github/start`, { method: "POST" }));
  expect(res.status).toBe(503);
  const body = yield* Effect.promise(() => res.json() as Promise<Record<string, unknown>>);
  expect(body).toEqual({ error: "github_oauth_not_configured" });
}));

test("runs GitHub OAuth start, authorize, state verification, callback, single-consume poll, and capability checks", Effect.gen(function* () {
  const outputs = yield* stack;
  const baseUrl = outputs?.url;
  if (!baseUrl) throw new Error("Missing local workerd URL");
  capturedExchanges.length = 0;

  const startRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/start`, { method: "POST" }));
  expect(startRes.status).toBe(201);
  const started = yield* Effect.promise(() => startRes.json() as Promise<{
    flowId: string;
    authorizationUrl: string;
    pollCapability: string;
    expiresAt: string;
    pollAfterSeconds: number;
  }>);
  expect(started.flowId).toMatch(/^gh_/);
  expect(started.authorizationUrl).toBe(`${baseUrl}/api/github/authorize?flow=${started.flowId}`);
  expect(started.pollAfterSeconds).toBe(2);
  expect(Date.parse(started.expiresAt)).toBeGreaterThan(Date.now());

  const pendingRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flowId: started.flowId, pollCapability: started.pollCapability }),
  }));
  expect(pendingRes.status).toBe(200);
  expect(yield* Effect.promise(() => pendingRes.json())).toEqual({ status: "pending", retryAfterSeconds: 2 });

  const authRes = yield* Effect.promise(() => fetch(started.authorizationUrl, { redirect: "manual" }));
  expect(authRes.status).toBe(302);
  const location = authRes.headers.get("location");
  expect(location).not.toBeNull();
  const redirectUrl = new URL(location ?? "");
  expect(redirectUrl.origin).toBe(fakeGitHubOrigin);
  expect(redirectUrl.pathname).toBe("/login/oauth/authorize");
  expect(redirectUrl.searchParams.get("client_id")).toBe("test-client-id");
  expect(redirectUrl.searchParams.get("redirect_uri")).toBe(`${baseUrl}/api/github/callback`);
  expect(redirectUrl.searchParams.get("scope")).toBe("repo workflow read:org");
  expect(redirectUrl.searchParams.get("code_challenge_method")).toBe("S256");
  const state = redirectUrl.searchParams.get("state") ?? "";
  const challenge = redirectUrl.searchParams.get("code_challenge") ?? "";
  expect(state.startsWith(`${started.flowId}.`)).toBe(true);
  const cookieHeader = extractCookiePair(authRes.headers.get("set-cookie"));
  expect(cookieHeader).toBe(`sloperator_gh_state=${state}`);

  const badStateRes = yield* Effect.promise(() => fetch(
    `${baseUrl}/api/github/callback?code=oauth-code-1&state=${encodeURIComponent(state)}`,
    { headers: { cookie: "sloperator_gh_state=wrong-state" } },
  ));
  expect(badStateRes.status).toBe(400);

  const callbackRes = yield* Effect.promise(() => fetch(
    `${baseUrl}/api/github/callback?code=oauth-code-1&state=${encodeURIComponent(state)}`,
    { headers: { cookie: cookieHeader } },
  ));
  expect(callbackRes.status).toBe(200);
  expect(callbackRes.headers.get("set-cookie")).toContain("Max-Age=0");
  const callbackHtml = yield* Effect.promise(() => callbackRes.text());
  expect(callbackHtml).toContain("Signed in to GitHub");
  expect(callbackHtml).toContain("grace-hopper");

  expect(capturedExchanges).toHaveLength(1);
  const exchanged = capturedExchanges[0];
  expect(exchanged?.clientId).toBe("test-client-id");
  expect(exchanged?.clientSecret).toBe("test-client-secret");
  expect(exchanged?.code).toBe("oauth-code-1");
  expect(exchanged?.redirectUri).toBe(`${baseUrl}/api/github/callback`);
  const computedChallenge = crypto
    .createHash("sha256")
    .update(exchanged?.codeVerifier ?? "")
    .digest("base64url");
  expect(computedChallenge).toBe(challenge);

  const badCapRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flowId: started.flowId, pollCapability: "wrong-capability" }),
  }));
  expect(badCapRes.status).toBe(403);
  expect(yield* Effect.promise(() => badCapRes.json())).toEqual({ error: "invalid_capability" });

  const completeRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flowId: started.flowId, pollCapability: started.pollCapability }),
  }));
  expect(completeRes.status).toBe(200);
  expect(yield* Effect.promise(() => completeRes.json())).toEqual({
    status: "complete",
    accessToken: "gho_test_token_1234567890",
    login: "grace-hopper",
    name: "Grace Hopper",
  });

  const replayRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flowId: started.flowId, pollCapability: started.pollCapability }),
  }));
  expect(replayRes.status).toBe(404);
  expect(yield* Effect.promise(() => replayRes.json())).toEqual({ error: "flow_not_found" });
}));

test("records GitHub OAuth denial error and deletes flow after error poll", Effect.gen(function* () {
  const outputs = yield* stack;
  const baseUrl = outputs?.url;
  if (!baseUrl) throw new Error("Missing local workerd URL");

  const startRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/start`, { method: "POST" }));
  expect(startRes.status).toBe(201);
  const started = yield* Effect.promise(() => startRes.json() as Promise<{
    flowId: string;
    authorizationUrl: string;
    pollCapability: string;
  }>);

  const authRes = yield* Effect.promise(() => fetch(started.authorizationUrl, { redirect: "manual" }));
  const state = new URL(authRes.headers.get("location") ?? "").searchParams.get("state") ?? "";
  const cookieHeader = extractCookiePair(authRes.headers.get("set-cookie"));

  const deniedRes = yield* Effect.promise(() => fetch(
    `${baseUrl}/api/github/callback?error=access_denied&state=${encodeURIComponent(state)}`,
    { headers: { cookie: cookieHeader } },
  ));
  expect(deniedRes.status).toBe(400);

  const pollRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flowId: started.flowId, pollCapability: started.pollCapability }),
  }));
  expect(pollRes.status).toBe(200);
  expect(yield* Effect.promise(() => pollRes.json())).toEqual({
    status: "error",
    error: "access_denied",
  });

  const secondPollRes = yield* Effect.promise(() => fetch(`${baseUrl}/api/github/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ flowId: started.flowId, pollCapability: started.pollCapability }),
  }));
  expect(secondPollRes.status).toBe(404);
}));
