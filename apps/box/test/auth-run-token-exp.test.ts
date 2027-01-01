import { expect, test } from "vitest";
import { mintRunToken, toBase64Url, verifyRunToken, type RunTokenClaims } from "../src/auth.ts";

const claims: RunTokenClaims = {
  org: "org_0123456789ABCDEFGHJKMNPQRS" as RunTokenClaims["org"],
  project: "prj_0123456789ABCDEFGHJKMNPQRS" as RunTokenClaims["project"],
  container: "ctr_0123456789ABCDEFGHJKMNPQRS" as RunTokenClaims["container"],
  lease: "lse_0123456789ABCDEFGHJKMNPQRS" as RunTokenClaims["lease"],
  trusted: true,
  exp: 2000,
};

async function signBody(bodyJson: string, secret: string): Promise<string> {
  const body = toBase64Url(new TextEncoder().encode(bodyJson));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`run:${body}`));
  return `vc_run_${body}.${toBase64Url(new Uint8Array(sig))}`;
}

test("verifyRunToken rejects a non-finite exp and accepts a finite one", async () => {
  const secret = "test-secret";
  const minted = await mintRunToken(claims, secret);
  expect(await verifyRunToken(minted, secret, 1000)).toEqual({ valid: true, claims });
  expect(await verifyRunToken(minted, secret, 3000)).toEqual({ valid: false, reason: "expired" });
  const infinite = await signBody(
    JSON.stringify({ ...claims, exp: 0 }).replace('"exp":0', '"exp":1e999'),
    secret,
  );
  expect(await verifyRunToken(infinite, secret, 1000)).toEqual({
    valid: false,
    reason: "malformed",
  });
});
