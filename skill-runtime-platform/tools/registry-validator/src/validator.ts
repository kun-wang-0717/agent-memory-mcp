import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import yaml from "js-yaml";
import { loadSchema } from "./schema-loader.ts";
import { checkRegistry, type CheckStatus } from "./registry-checker.ts";

export const TOOL_VERSION = "1.0.0";

export interface ValidationOutput {
  tool_version: string;
  registry_version: string;
  checked_at: string;
  registry_hash: string;
  result: CheckStatus;
  skills_checked: number;
  errors: string[];
  warnings: string[];
  checks: Record<string, CheckStatus>;
}

export function validateRegistry(registryPath: string, schemaPath: string, expectedSkillCount?: number): ValidationOutput {
  const schema = loadSchema(schemaPath);
  const hash = createHash("sha256").update(readFileSync(registryPath)).digest("hex");
  let registry: any;
  let errors: string[] = [];
  try {
    registry = yaml.load(readFileSync(registryPath, "utf8"));
  } catch (e) {
    errors = [`R1: registry YAML 解析失败: ${String(e)}`];
  }
  const checked = registry !== undefined ? checkRegistry(registry, expectedSkillCount) : {
    result: "FAIL" as CheckStatus,
    errors,
    warnings: [],
    skill_count: 0,
    checks: { schema: "FAIL" as CheckStatus },
    details: {},
  };
  return {
    tool_version: TOOL_VERSION,
    registry_version: schema.registry_version,
    checked_at: new Date().toISOString(),
    registry_hash: hash,
    result: checked.result,
    skills_checked: checked.skill_count,
    errors: checked.errors,
    warnings: checked.warnings,
    checks: checked.checks,
  };
}
