import { expect, it } from "vitest";
import { checkSourceSize, maxDocumentBytes } from "./document-limits";
import { sanitizeDocumentRichText } from "./normalize";
import { createEmptyDocument } from "./document";
import { toMjml } from "./export";

it("checks file byte counts at the inclusive boundary", () => {
  expect(() => checkSourceSize(maxDocumentBytes)).not.toThrow();
  expect(() => checkSourceSize(maxDocumentBytes + 1)).toThrow("32 MiB");
});

it("applies the depth budget to serialized editor and export input", () => {
  const doc = createEmptyDocument();
  let metadata: unknown = "sample";
  for (let n = 0; n < 130; n++) metadata = [metadata];
  const value = { ...doc, metadata };
  expect(() => sanitizeDocumentRichText(value)).toThrow("structural limits");
  expect(() => toMjml(value)).toThrow("structural limits");
});
