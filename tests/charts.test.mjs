import test from "node:test";
import assert from "node:assert/strict";
import { validateChart } from "../server/core/charts.mjs";
const research = {
  claims: [
    {
      id: "c1",
      status: "supported",
      text: "3kg 조건 세제 비용은 56원과 176원",
      sourceUrls: ["https://example.com"],
    },
  ],
  sources: [
    {
      url: "https://example.com",
      status: "verified",
      excerpt: "세제 비용은 56원과 176원, 3kg 동일 조건",
    },
  ],
};
const data = {
  cardId: "i1",
  claimId: "c1",
  title: "1회 비용",
  unit: "원",
  condition: "3kg",
  points: [
    { label: "A", value: 56 },
    { label: "B", value: 176 },
  ],
};
test("local chart rejects numbers or units absent from retrieved evidence", () => {
  assert.equal(validateChart(data, research).points.length, 2);
  assert.throws(() =>
    validateChart(
      {
        ...data,
        points: [
          { label: "A", value: 55 },
          { label: "B", value: 176 },
        ],
      },
      research,
    ),
  );
  assert.throws(() => validateChart({ ...data, unit: "배" }, research));
  assert.throws(() => validateChart({ ...data, claimId: "missing" }, research));
});
