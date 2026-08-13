import { mapCheckToRegistry } from "./mapper.ts";
import { validateGovernance, type ValidationResult } from "./validator.ts";
import { diffFields, detectManualConflicts, type Change, type ManualReview } from "./diff-generator.ts";

export const TOOL_VERSION = "1.0.0";

export interface SkillPlan {
  skill_id: string;
  changes: Change[];
  manual_review: ManualReview[];
  validation: ValidationResult;
}

export interface UpdatePlan {
  generated_at: string;
  tool_version: string;
  dry_run: boolean;
  inputs: { registry: string; check: string; skill_yaml?: string };
  summary: { skills: number; changes: number; manual_review: number; validation: string };
  skills: SkillPlan[];
}

export interface PlanInputs {
  registryPath: string;
  checkPath: string;
  skillYamlPath?: string;
  skillYamlDoc?: any;
  dryRun: boolean;
}

export function buildPlan(check: any, registry: any, inputs: PlanInputs): UpdatePlan {
  const skillId: string = check.skill_id ?? "unknown";
  const entry = (registry.user_skills ?? []).find(
    (u: any) => u.name === skillId || u.skill_id === skillId,
  );
  let mapped: any = null;
  let validation: ValidationResult;
  if (!entry) {
    validation = { status: "FAIL", errors: [`registry 中未找到 skill_id/name: ${skillId}`] };
  } else {
    mapped = mapCheckToRegistry(check);
    validation = validateGovernance(mapped);
  }
  const changes: Change[] = mapped ? diffFields(entry, mapped) : [];
  const manualReview: ManualReview[] = entry
    ? detectManualConflicts(entry, inputs.skillYamlDoc)
    : [];
  const plan: UpdatePlan = {
    generated_at: new Date().toISOString(),
    tool_version: TOOL_VERSION,
    dry_run: inputs.dryRun,
    inputs: {
      registry: inputs.registryPath,
      check: inputs.checkPath,
      ...(inputs.skillYamlPath ? { skill_yaml: inputs.skillYamlPath } : {}),
    },
    summary: {
      skills: 1,
      changes: changes.length,
      manual_review: manualReview.length,
      validation: validation.status,
    },
    skills: [
      {
        skill_id: skillId,
        changes,
        manual_review: manualReview,
        validation,
      },
    ],
  };
  return plan;
}
