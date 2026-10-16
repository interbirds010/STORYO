// Explicit manual verification only; this makes bounded subscription requests.
import { z } from "zod";
import { runCodex } from "../server/core/engine.mjs";
import { writeFile } from "node:fs/promises";
const output = process.argv[2];
if (!output) throw new Error("external evidence output required");
const results = [];
const schema = z.object({ text: z.string() }).strict();
for (const [name, options] of [
  ["invalid-model", { model: "storyo-invalid-model" }],
  ["timeout", { timeoutMs: 1000 }],
]) {
  const started = Date.now();
  try {
    await runCodex({
      schema,
      prompt: "Return a short Korean sentence as JSON.",
      ...options,
    });
    results.push({ name, unexpectedSuccess: true });
  } catch (e) {
    results.push({
      name,
      code: e.code,
      message: e.message,
      elapsedMs: Date.now() - started,
    });
  }
}
await writeFile(output, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results));
if (results[0]?.code !== "MODEL" || results[1]?.code !== "TIMEOUT")
  process.exitCode = 1;
