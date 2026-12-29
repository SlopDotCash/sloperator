import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";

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

const { requester } = await import("../src/requests.ts");

afterEach(() => {
  vi.unstubAllGlobals();
});

it("a GET with an empty body is sent without a body instead of failing", async () => {
  const seen: (RequestInit | undefined)[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
    seen.push(init);
    if (init?.body !== undefined) throw new TypeError("Request with GET/HEAD method cannot have body.");
    return new Response("zen", { status: 200 });
  });
  const request = requester(() => Effect.succeed(undefined));
  const answer = await Effect.runPromise(request({ method: "GET", url: "https://api.github.com/zen", body: "" }));
  expect(answer.status).toBe(200);
  expect(answer.body).toBe("zen");
  expect(seen).toHaveLength(1);
  expect(seen[0]?.body).toBeUndefined();
});
