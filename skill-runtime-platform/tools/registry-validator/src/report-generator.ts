import type { ValidationOutput } from "./validator.ts";

export function toTerminal(o: ValidationOutput): string {
  const L: string[] = [];
  L.push("Registry Schema Validation");
  L.push(`Result: ${o.result}`);
  L.push(`Skills: ${o.skills_checked}`);
  L.push(`Errors: ${o.errors.length}`);
  L.push(`Warnings: ${o.warnings.length}`);
  for (const e of o.errors) L.push(`  ERROR: ${e}`);
  for (const w of o.warnings) L.push(`  WARN: ${w}`);
  return L.join("\n");
}

export function toJson(o: ValidationOutput): string {
  const keys = ["schema", "manifest", "quality_gate", "token_budget", "legacy_fields"];
  const checks: Record<string, string> = {};
  for (const k of keys) checks[k] = o.checks[k] ?? "PASS";
  for (const k of ["entries", "lifecycle", "integrity"]) {
    if (o.checks[k]) checks[k] = o.checks[k];
  }
  return JSON.stringify(
    {
      tool_version: o.tool_version,
      registry_version: o.registry_version,
      checked_at: o.checked_at,
      registry_hash: o.registry_hash,
      result: o.result,
      skills_checked: o.skills_checked,
      errors: o.errors,
      warnings: o.warnings,
      checks,
    },
    null,
    2,
  );
}
