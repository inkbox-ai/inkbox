export function validateIds(values: unknown): asserts values is string[] {
  if (!Array.isArray(values) || Array.from(values).some(v => typeof v !== "string" || !v || v.trim() !== v || /[\x00-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(v))
      || values.length !== new Set(values).size) {
    throw new TypeError("Expected a list of distinct, nonempty strings");
  }
}
