import test from "node:test";
import assert from "node:assert/strict";
import { fetchWithDeadline, withDeadline } from "../network.js";

test("startup timeout rejects rather than leaving the screen waiting", async () => {
  await assert.rejects(withDeadline(new Promise(() => {}), 8), /zamanında/);
  assert.equal(await withDeadline(Promise.resolve("connected"), 100), "connected");
});
test("slow fetch is cancelled without repeating the request", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  });
  await assert.rejects(fetchWithDeadline("https://example.test", {}, 8), /zamanında/);
  assert.equal(calls, 1);
});
test("preserves caller cancellation and passes normal responses through", async (t) => {
  t.mock.method(globalThis, "fetch", (_url, { signal }) => {
    if (signal.aborted) return Promise.reject(signal.reason);
    return Promise.resolve(new Response("ok"));
  });
  const abort = new AbortController();
  abort.abort(Error("cancelled"));
  await assert.rejects(fetchWithDeadline("https://example.test", { signal: abort.signal }), /cancelled/);
  assert.equal(await (await fetchWithDeadline("https://example.test")).text(), "ok");
});
