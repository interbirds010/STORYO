import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
const [root, phase, baseVersionNumber] = process.argv.slice(2);
if (!root || !["after-generation", "after-restart"].includes(phase))
  throw new Error("External evidence root and phase required");
const original = JSON.parse(
  await readFile(path.join(root, "workspace-baseline-raw.json"), "utf8"),
);
const w = await (
  await fetch("http://127.0.0.1:3107/api/workspaces/" + original.id)
).json();
const baseVersion = original.versions.find((v) =>
  baseVersionNumber
    ? v.version_no === Number(baseVersionNumber)
    : v.id === original.document.currentVersionId,
);
assert.ok(
  baseVersion,
  "Requested base version must exist in preserved baseline",
);
assert.ok(
  isDeepStrictEqual(w.document, original.document),
  "Active document, research, review, images and approval must remain unchanged",
);
assert.equal(w.revision, original.revision);
assert.ok(
  isDeepStrictEqual(w.assets, original.assets),
  "Original assets must remain unchanged",
);
for (const record of original.editorialRecords || [])
  assert.ok(
    isDeepStrictEqual(
      w.editorialRecords.find((r) => r.jobId === record.jobId),
      record,
    ),
    "Previous writing and fact-check records must remain unchanged",
  );
for (const v of original.versions)
  assert.ok(
    isDeepStrictEqual(
      w.versions.find((n) => n.id === v.id),
      v,
    ),
    "Prior version must remain unchanged: " + v.version_no,
  );
assert.equal(w.versions.length, original.versions.length + 1);
const nextNumber = Math.max(...original.versions.map((v) => v.version_no)) + 1;
const candidate = w.versions.find((v) => v.version_no === nextNumber);
assert.ok(candidate);
assert.equal(candidate.parent_id, baseVersion.id);
const writing = w.editorialRecords.find(
  (r) => r.versionId === candidate.id && r.editorial,
);
const review = w.editorialRecords.find(
  (r) => r.versionId === candidate.id && r.review,
);
assert.ok(writing);
assert.ok(review);
assert.equal(
  review.review.needsChanges,
  false,
  "Candidate must not conceal unresolved factual findings",
);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const assets = [];
for (const a of w.assets)
  for (const name of [a.original, a.preview])
    assets.push({
      name,
      sha256: sha(
        await readFile(
          path.join(process.env.LOCALAPPDATA, "STORYO", "uploads", name),
        ),
      ),
    });
const summary = {
  workspaceId: w.id,
  versionId: candidate.id,
  priorVersionsUnchanged: true,
  activeDocumentUnchanged: true,
  revisionUnchanged: true,
  approvalUnchanged: true,
  assetMetadataUnchanged: true,
  assets,
  candidateReview: review.review,
  writing: writing.editorial,
};
if (phase === "after-restart") {
  const before = JSON.parse(
    await readFile(path.join(root, "workspace-after-generation.json"), "utf8"),
  );
  assert.ok(
    isDeepStrictEqual(w, before),
    "Exact workspace persistence after app restart",
  );
  const checks = JSON.parse(
    await readFile(
      path.join(root, "verification-after-generation.json"),
      "utf8",
    ),
  );
  assert.deepEqual(assets, checks.assets);
  summary.restartPersistenceExact = true;
}
await writeFile(
  path.join(root, `workspace-${phase}.json`),
  JSON.stringify(w, null, 2),
  { flag: "wx" },
);
await writeFile(
  path.join(root, `verification-${phase}.json`),
  JSON.stringify(summary, null, 2),
  { flag: "wx" },
);
for (const v of [baseVersion, candidate]) {
  const file = path.join(root, `draft-v${v.version_no}.md`),
    bytes = `# ${v.title}\n\n${v.content}\n`;
  try {
    await writeFile(file, bytes, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST" || (await readFile(file, "utf8")) !== bytes)
      throw e;
  }
}
console.log(
  JSON.stringify(
    {
      phase,
      priorVersions: original.versions.length,
      totalVersions: w.versions.length,
      candidateVersion: candidate.version_no,
      originalDocumentUnchanged: true,
      reviewNeedsChanges: review.review.needsChanges,
      restartPersistenceExact: summary.restartPersistenceExact,
    },
    null,
    2,
  ),
);
