// spec/tui/index.md, "Story: Run Sloperator in a terminal"
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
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

it("drops body headers when a redirect turns a POST into a GET", async () => {
  const seen: { method?: string; headers?: Record<string, string>; body?: unknown }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: { method?: string; headers?: Record<string, string>; body?: unknown }) => {
    seen.push(init);
    if (seen.length === 1) {
      return new Response(null, { status: 303, headers: { location: "https://api.github.com/repos/a/b" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  });
  try {
    const request = requester(() => Effect.succeed(undefined));
    const answer = await Effect.runPromise(request({
      method: "POST",
      url: "https://api.github.com/repos/a/b/issues",
      headers: { "content-type": "application/json", "content-length": "13", accept: "application/json" },
      body: "{\"title\":\"x\"}",
    }));
    expect(answer.status).toBe(200);
    expect(seen).toHaveLength(2);
    expect(seen[1]?.method).toBe("GET");
    expect(seen[1]?.body).toBeUndefined();
    // The redirected GET carries no body, so it must not keep the POST's
    // content-length/content-type: a server honouring content-length waits
    // for bytes that never arrive.
    expect(seen[1]?.headers).toEqual({ accept: "application/json" });
  } finally {
    vi.unstubAllGlobals();
  }
});
