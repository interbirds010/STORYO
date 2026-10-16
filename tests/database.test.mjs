import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { database, closeDatabase } from "../server/core/db.mjs";
test("native STORYO instance permits own transactional CRUD and denies system/test data", async () => {
  const conn = await (await database()).getConnection();
  try {
    const meta = await conn.query(
      "SELECT DATABASE() AS db,@@port AS port,CURRENT_USER() AS account",
    );
    assert.equal(meta[0].db, "storyo");
    assert.equal(meta[0].port, 3307);
    assert.equal(meta[0].account, "storyo_user@127.0.0.1");
    await assert.rejects(
      conn.query("SELECT User FROM mysql.user LIMIT 0"),
      (e) => e.errno === 1142,
    );
    await assert.rejects(conn.query("USE test"), (e) => e.errno === 1044);
    await conn.beginTransaction();
    const id = randomUUID();
    await conn.query(
      "INSERT INTO storyo_workspaces(id,title,document) VALUES (?,?,?)",
      [id, "transactional verification", "{}"],
    );
    const r = await conn.query(
      "SELECT title FROM storyo_workspaces WHERE id=?",
      [id],
    );
    assert.equal(r[0].title, "transactional verification");
    await conn.query("UPDATE storyo_workspaces SET title=? WHERE id=?", [
      "updated verification",
      id,
    ]);
    assert.equal(
      (
        await conn.query("SELECT title FROM storyo_workspaces WHERE id=?", [id])
      )[0].title,
      "updated verification",
    );
    await conn.rollback();
    assert.equal(
      (await conn.query("SELECT id FROM storyo_workspaces WHERE id=?", [id]))
        .length,
      0,
    );
  } finally {
    await conn.rollback();
    conn.release();
    await closeDatabase();
  }
});
