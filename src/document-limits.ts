import { intrinsicSourceBytes } from "./intrinsic-source";

export const maxDocumentBytes = 32 * 1024 * 1024;

export function checkSourceSize(source: number | string): void {
  const size = typeof source === "number" ? source : source.length;
  if (
    size > maxDocumentBytes ||
    (typeof source === "string" && intrinsicSourceBytes(source) > maxDocumentBytes)
  )
    throw new Error("Email document exceeds 32 MiB");
}

/** Bound nested JSON before normalization, serialization or editor traversal. */
export function checkDocumentShape(document: unknown): void {
  let remaining = maxDocumentBytes;
  let count = 0;
  function consume(text: string) {
    if (text.length > remaining) throw new Error("Email document exceeds 32 MiB");
    remaining -= intrinsicSourceBytes(text);
    if (remaining < 0) throw new Error("Email document exceeds 32 MiB");
  }
  function visit(value: unknown, depth: number) {
    if (depth > 128 || ++count > 100_000)
      throw new Error("Email document exceeds structural limits");
    if (typeof value === "string") consume(value);
    else if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
    } else if (value && typeof value === "object") {
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        consume(key);
        visit((value as Record<string, unknown>)[key], depth + 1);
      }
    }
  }
  visit(document, 0);
}
