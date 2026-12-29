import { expect, test } from "vitest";
import { extractDeployedUrl } from "../src/commands/deploy.ts";

test("extractDeployedUrl matches APP_DOMAIN given with a port or trailing dot", () => {
  const output = "see https://app.example.com/dashboard";
  expect(extractDeployedUrl(output, "app.example.com")).toBe("https://app.example.com/dashboard");
  expect(extractDeployedUrl(output, "https://app.example.com:8443")).toBe("https://app.example.com/dashboard");
  expect(extractDeployedUrl(output, "app.example.com.")).toBe("https://app.example.com/dashboard");
  expect(extractDeployedUrl("see https://app.example.com./dashboard", "app.example.com")).toBe("https://app.example.com./dashboard");
  expect(extractDeployedUrl(output, "other.example.com")).toBeUndefined();
});
