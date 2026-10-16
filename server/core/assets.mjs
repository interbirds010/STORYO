import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { uploadsRoot, runtimeDirs } from "./config.mjs";
import { query, parseDocument } from "./db.mjs";
export async function createAsset(workspaceId, cardId, buffer, extra = {}) {
  if (!buffer.length || buffer.length > 10000000) throw new Error("IMAGE_SIZE");
  const m = await sharp(buffer, { limitInputPixels: 40000000 }).metadata();
  if (
    !["jpeg", "png", "webp"].includes(m.format) ||
    !m.width ||
    !m.height ||
    m.width < 200 ||
    m.height < 150 ||
    m.width > 10000 ||
    m.height > 10000 ||
    (m.pages || 1) > 1
  )
    throw new Error("IMAGE_FORMAT");
  const id = randomUUID();
  await runtimeDirs();
  const original = id + ".original." + m.format;
  const preview = id + ".webp";
  const rendered = await sharp(buffer, { limitInputPixels: 40000000 })
    .rotate()
    .resize({
      width: 2000,
      height: 2000,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 90 })
    .toBuffer();
  await writeFile(path.join(uploadsRoot, original), buffer, { flag: "wx" });
  await writeFile(path.join(uploadsRoot, preview), rendered, { flag: "wx" });
  const metadata = {
    original,
    preview,
    width: m.width,
    height: m.height,
    format: m.format,
    bytes: buffer.length,
    caption: "사용자 업로드 이미지 · 표현 유형 직접 확인 필요",
    illustrative: true,
    ...extra,
  };
  await query(
    "INSERT INTO storyo_assets(id,workspace_id,card_id,metadata) VALUES (?,?,?,?)",
    [id, workspaceId, cardId, JSON.stringify(metadata)],
  );
  return { id, cardId, ...metadata };
}
export async function listAssets(workspaceId) {
  const rows = await query(
    "SELECT id,card_id,metadata,created_at FROM storyo_assets WHERE workspace_id=? ORDER BY created_at DESC",
    [workspaceId],
  );
  return rows.map((r) => ({
    id: r.id,
    cardId: r.card_id,
    ...parseDocument(r.metadata),
    createdAt: r.created_at,
  }));
}
export async function readAsset(id) {
  const rows = await query("SELECT metadata FROM storyo_assets WHERE id=?", [
    id,
  ]);
  if (!rows.length) return null;
  const m = parseDocument(rows[0].metadata);
  if (m.preview !== id + ".webp") throw new Error("INVALID_PATH");
  return readFile(path.join(uploadsRoot, m.preview));
}
