import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const output = process.argv[2];
if (!output) throw new Error("external evidence path required");
const base = "http://127.0.0.1:3107";
const workspaces = await (await fetch(base + "/api/workspaces")).json();
assert.ok(workspaces.length);
const w = await (
  await fetch(base + "/api/workspaces/" + workspaces[0].id)
).json();
assert.ok(w.document.images.length);
const bad = await fetch(base + "/api/workspaces/" + w.id + "/images", {
  method: "POST",
  headers: {
    Origin: base,
    "x-storyo-request": "1",
    "x-storyo-card": w.document.images[0].id,
    "content-type": "image/svg+xml",
  },
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200"/></svg>',
});
const exported = await fetch(base + "/api/workspaces/" + w.id + "/export");
const approval = await fetch(base + "/api/workspaces/" + w.id + "/approve", {
  method: "POST",
  headers: {
    Origin: base,
    "x-storyo-request": "1",
    "content-type": "application/json",
  },
  body: JSON.stringify({ revision: w.revision, confirmed: false }),
});
assert.equal(bad.status, 400);
assert.equal(exported.status, 400);
assert.equal(approval.status, 400);
assert.equal(w.document.approvedVersionId, null);
const files = [];
for (const a of w.assets) {
  await fs.stat(
    path.join(process.env.LOCALAPPDATA, "STORYO", "uploads", a.original),
  );
  await fs.stat(
    path.join(process.env.LOCALAPPDATA, "STORYO", "uploads", a.preview),
  );
  files.push({ id: a.id, originalPreserved: true, previewPreserved: true });
}
const result = {
  workspaceId: w.id,
  versions: w.versions.length,
  assets: w.assets.length,
  imageKind: w.document.images[0].kind,
  svgRejected: bad.status,
  unapprovedExportRejected: exported.status,
  unconfirmedApprovalRejected: approval.status,
  approvedVersion: w.document.approvedVersionId,
  files,
};
await fs.writeFile(output, JSON.stringify(result, null, 2), { flag: "wx" });
console.log(JSON.stringify(result, null, 2));
