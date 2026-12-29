import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { requester } from "../src/requests.ts";

vi.mock("@repo/app", () => ({
  HostFailed: class HostFailed extends Error {
    readonly what: string;
    readonly why: string;
    readonly reason: string;
    constructor(fields: { what: string; why: string; reason: string }) {
      super(fields.why);
      this.what = fields.what;
      this.why = fields.why;
      this.reason = fields.reason;
    }
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it("returns 304 and 300 answers instead of following their Location header, and still follows a 302", async () => {
  const request = requester(() => Effect.succeed(undefined));
  for (const status of [304, 300]) {
    const fetched = vi.fn(async () => new Response(status === 304 ? null : "choose", {
      status,
      headers: { location: "https://api.github.com/other" },
    }));
    vi.stubGlobal("fetch", fetched);
    const answer = await Effect.runPromise(request({
      method: "GET",
      url: "https://api.github.com/repos/ada/engine",
      headers: { "if-none-match": "\"abc\"" },
    }));
    expect(answer.status).toBe(status);
    expect(fetched).toHaveBeenCalledTimes(1);
  }

  const redirected = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://api.github.com/other" } }))
    .mockResolvedValueOnce(new Response("moved", { status: 200 }));
  vi.stubGlobal("fetch", redirected);
  const followed = await Effect.runPromise(request({ method: "GET", url: "https://api.github.com/repos/ada/engine" }));
  expect(followed).toMatchObject({ status: 200, body: "moved" });
  expect(redirected).toHaveBeenCalledTimes(2);
});
