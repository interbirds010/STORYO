import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { secretsRoot } from "../server/core/config.mjs";
const exe = "C:\\Program Files\\MariaDB 11.8\\bin\\mariadb.exe";
const args = [
  `--defaults-file=${path.join(secretsRoot, "admin.cnf")}`,
  "--protocol=tcp",
  "--host=127.0.0.1",
  "--port=3307",
  "--database=storyo",
  "--batch",
  "--skip-column-names",
];
function sql(s) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", () => {});
    p.on("error", () => reject(new Error("MariaDB client not available")));
    p.on("close", (code) =>
      code === 0
        ? resolve(out.trim())
        : reject(
            new Error(
              "Migration failed; credentials or table definitions require inspection",
            ),
          ),
    );
    p.stdin.end(s);
  });
}
try {
  const target = await sql("SELECT DATABASE(),CURRENT_USER(),@@port;");
  if (target !== "storyo\tstoryo_admin@127.0.0.1\t3307")
    throw new Error("Migration target mismatch");
  const before = await sql("SHOW TABLES;");
  await sql(
    await readFile(
      new URL("../migrations/001_workspace.sql", import.meta.url),
      "utf8",
    ),
  );
  const after = await sql("SHOW TABLES;");
  console.log(
    JSON.stringify({
      target: "127.0.0.1:3307/storyo",
      account: "storyo_admin",
      before: before ? before.split("\n") : [],
      after: after.split("\n"),
      serviceRestarted: false,
      privilegesChanged: false,
    }),
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
