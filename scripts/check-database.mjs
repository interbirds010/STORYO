import { query, closeDatabase } from "../server/core/db.mjs";
import { writeFile } from "node:fs/promises";
const output = process.argv[2];
try {
  const meta = (
    await query(
      "SELECT VERSION() AS version,@@port AS port,DATABASE() AS db,CURRENT_USER() AS account",
    )
  )[0];
  const raw = await query("SHOW GRANTS");
  const grants = raw.map((r) =>
    String(Object.values(r)[0])
      .replace(/\s+IDENTIFIED[\s\S]*$/i, "")
      .replace(/`/g, ""),
  );
  const allowed = grants.every(
    (g) =>
      /^GRANT USAGE ON \*\.\* TO /.test(g) ||
      /^GRANT SELECT, INSERT, UPDATE, DELETE ON storyo\.\* TO /.test(g),
  );
  const schemaPrivileges = await query(
    "SELECT TABLE_SCHEMA,PRIVILEGE_TYPE FROM information_schema.SCHEMA_PRIVILEGES ORDER BY TABLE_SCHEMA,PRIVILEGE_TYPE",
  );
  const result = {
    connection: meta,
    publicGrantCount: (await query("SHOW GRANTS FOR PUBLIC")).length,
    runtimePrivilegesRestricted: allowed,
    grantsWithoutAuthentication: grants,
    schemaPrivileges,
  };
  if (output)
    await writeFile(output, JSON.stringify(result, null, 2), { flag: "wx" });
  console.log(JSON.stringify(result, null, 2));
  if (!allowed || result.publicGrantCount !== 0) process.exitCode = 1;
} catch {
  console.error("STORYO DB 권한 확인 실패. 비밀정보를 표시하지 않습니다.");
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
