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

it("keeps HEAD a HEAD across a 303 redirect, while POST still becomes GET", async () => {
  const seen: { method?: string }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: { method?: string }) => {
    seen.push(init);
    if (seen.length % 2 === 1) {
      return new Response(null, { status: 303, headers: { location: "https://api.github.com/repos/a/b" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  });
  try {
    const request = requester(() => Effect.succeed(undefined));
    const head = await Effect.runPromise(request({ method: "HEAD", url: "https://api.github.com/repos/a/b" }));
    expect(head.status).toBe(200);
    expect(seen[1]?.method).toBe("HEAD");
    const post = await Effect.runPromise(request({ method: "POST", url: "https://api.github.com/repos/a/b/issues", body: "{}" }));
    expect(post.status).toBe(200);
    expect(seen[3]?.method).toBe("GET");
  } finally {
    vi.unstubAllGlobals();
  }
});
