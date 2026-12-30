// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts travel-itinerary when cleaning a trace", () => {
  for (const line of ["value travel_itinerary_record=hunter2secretvalue done", "value flight_booking_record=hunter2secretvalue done", "value hotel_reservation_record=hunter2secretvalue done", "value vacation_itinerary_record=hunter2secretvalue done", "value travelItineraryRecord=hunter2secretvalue done", JSON.stringify({ "travel_itinerary_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value airline_name=acme done")).toBe("value airline_name=acme done");
});
