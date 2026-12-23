import { expect, test } from "bun:test";
import { productionServer } from "./server";

const url = productionServer();

test("GET /api/health returns the exact public liveness response without caching", async () => {
  const response = await fetch(url("/api/health"), { redirect: "error" });

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.text()).toBe('{"status":"ok"}');
});
