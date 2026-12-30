// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts grocery-purchase when cleaning a trace", () => {
  for (const line of ["value grocery_purchase_history=hunter2secretvalue done", "value food_delivery_order_history=hunter2secretvalue done", "value meal_kit_order_record=hunter2secretvalue done", "value restaurant_order_history=hunter2secretvalue done", "value groceryPurchaseHistory=hunter2secretvalue done", JSON.stringify({ "grocery_purchase_history": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value store_name=acme done")).toBe("value store_name=acme done");
});
