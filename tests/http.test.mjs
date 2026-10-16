import test from "node:test";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:3107";
test("running local app rejects cross-origin mutations and malformed input without launching AI", async () => {
  const available = await fetch(base + "/api/diagnostics");
  assert.equal(available.status, 200);
  assert.equal((await available.json()).db, true);
  let r = await fetch(base + "/api/jobs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://foreign.example",
      "x-storyo-request": "1",
    },
    body: '{"task":"discover"}',
  });
  assert.equal(r.status, 403);
  r = await fetch(base + "/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"task":"discover"}',
  });
  assert.equal(r.status, 403);
  r = await fetch(base + "/api/jobs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: base,
      "x-storyo-request": "1",
    },
    body: '{"task":"exec-shell"}',
  });
  assert.equal(r.status, 400);
});
