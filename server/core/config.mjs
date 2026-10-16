import path from "node:path";
import os from "node:os";
import { readFile, mkdir, readdir, stat } from "node:fs/promises";

export const localRoot = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
  "STORYO",
);
export const runtimeRoot = path.join(localRoot, "runtime");
export const uploadsRoot = path.join(localRoot, "uploads");
export const secretsRoot = path.join(localRoot, "secrets");
export async function runtimeDirs() {
  await mkdir(runtimeRoot, { recursive: true });
  await mkdir(uploadsRoot, { recursive: true });
}
export async function databaseConfig() {
  const c = JSON.parse(
    await readFile(path.join(secretsRoot, "database.json"), "utf8"),
  );
  if (
    c.host !== "127.0.0.1" ||
    Number(c.port) !== 3307 ||
    c.database !== "storyo" ||
    c.user !== "storyo_user"
  )
    throw new Error("STORYO_DB_TARGET_MISMATCH");
  return {
    ...c,
    connectionLimit: 4,
    connectTimeout: 5000,
    acquireTimeout: 7000,
    bigIntAsNumber: true,
    insertIdAsNumber: true,
  };
}
export async function codexPath() {
  const base = path.join(
    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
    "OpenAI",
    "Codex",
    "bin",
  );
  if (process.env.STORYO_CODEX_BIN) {
    const p = path.resolve(process.env.STORYO_CODEX_BIN);
    if (
      !p.toLowerCase().startsWith((base + path.sep).toLowerCase()) ||
      path.basename(p).toLowerCase() !== "codex.exe"
    )
      throw new Error("CODEX_PATH_NOT_DESKTOP");
    await stat(p);
    return p;
  }
  // Prefer the runtime whose subscription execution was verified. Never resolve PATH.
  const verified = path.join(base, "9614f1d9b40d9c4f", "codex.exe");
  try {
    await stat(verified);
    return verified;
  } catch {}
  const candidates = [];
  for (const d of await readdir(base, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const p = path.join(base, d.name, "codex.exe");
    try {
      candidates.push({ p, time: (await stat(p)).mtimeMs });
    } catch {}
  }
  candidates.sort((a, b) => b.time - a.time);
  if (!candidates.length) throw new Error("CODEX_DESKTOP_NOT_FOUND");
  return candidates[0].p;
}
export function subscriptionEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env))
    if (
      /^(OPENAI_API_KEY|CODEX_API_KEY|OPENAI_BASE_URL|CODEX_ACCESS_TOKEN|OPENAI_FEDERATION_RULE_ID|OPENAI_IDENTITY_TOKEN_FILE)$/i.test(
        k,
      )
    )
      delete env[k];
  return env;
}
