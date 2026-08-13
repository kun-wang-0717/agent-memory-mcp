import { readFileSync } from "node:fs";
import yaml from "js-yaml";

export interface SchemaInfo {
  schema: any;
  registry_version: string;
}

export function loadSchema(schemaPath: string): SchemaInfo {
  const doc = yaml.load(readFileSync(schemaPath, "utf8")) as any;
  const version = doc?.schema_version ?? "1.2";
  return { schema: doc ?? {}, registry_version: version.startsWith("v") ? version : `v${version}` };
}
