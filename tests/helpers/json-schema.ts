type Json = Record<string, unknown>;

/** A small JSON Schema check covering what the spec uses: $ref, type unions, enum, formats, properties, items. */
export function conform(schema: Json, value: unknown, at: string, schemas: Record<string, Json>): string[] {
  if (typeof schema.$ref === "string") return conform(schemas[schema.$ref.split("/").pop()!]!, value, at, schemas);
  const types = schema.type === undefined ? null : ([] as string[]).concat(schema.type as string | string[]);
  const actual =
    value === null
      ? "null"
      : Array.isArray(value)
        ? "array"
        : Number.isInteger(value)
          ? "integer"
          : typeof value === "number"
            ? "number"
            : typeof value;
  if (types && !types.includes(actual) && !(actual === "integer" && types.includes("number")))
    return [`${at}: ${actual}, expected ${types.join("|")}`];
  if (value === null) return [];
  const errors: string[] = [];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${at}: ${String(value)} not in enum`);
  if (typeof value === "string") {
    if (schema.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${at}: not a date`);
    if (schema.format === "date-time" && Number.isNaN(Date.parse(value))) errors.push(`${at}: not a date-time`);
    if (schema.format === "uri" && !URL.canParse(value)) errors.push(`${at}: not a URI`);
  }
  if (actual === "array" && schema.items)
    (value as unknown[]).forEach((v, i) => errors.push(...conform(schema.items as Json, v, `${at}[${i}]`, schemas)));
  if (actual === "object" && schema.properties) {
    const props = schema.properties as Record<string, Json>;
    const obj = value as Json;
    for (const key of (schema.required as string[] | undefined) ?? []) if (!(key in obj)) errors.push(`${at}.${key}: missing`);
    for (const [key, v] of Object.entries(obj)) {
      if (props[key]) errors.push(...conform(props[key], v, `${at}.${key}`, schemas));
      else if (schema.additionalProperties === false) errors.push(`${at}.${key}: not in the spec`);
    }
  }
  return errors;
}
