import fs from "node:fs/promises";
import type { AgentName, XmemConfig, XmemState } from "../types.js";
import { fileExists, resolveXmemPaths } from "./paths.js";

export const DEFAULT_CONFIG: XmemConfig = {
  schemaVersion: 1,
  tokenBudget: 1800,
  maxSnapshots: 10,
  redactSecrets: true,
  defaultAgent: "codex",
};

export function isAgentName(value: unknown): value is AgentName {
  return value === "antigravity" || value === "codex";
}

function sanitizeConfig(raw: Partial<XmemConfig>): XmemConfig {
  return {
    schemaVersion:
      typeof raw.schemaVersion === "number" && raw.schemaVersion > 0
        ? Math.floor(raw.schemaVersion)
        : DEFAULT_CONFIG.schemaVersion,
    tokenBudget:
      typeof raw.tokenBudget === "number" && raw.tokenBudget > 0
        ? Math.floor(raw.tokenBudget)
        : DEFAULT_CONFIG.tokenBudget,
    maxSnapshots:
      typeof raw.maxSnapshots === "number" && raw.maxSnapshots >= 1
        ? Math.floor(raw.maxSnapshots)
        : DEFAULT_CONFIG.maxSnapshots,
    redactSecrets:
      typeof raw.redactSecrets === "boolean"
        ? raw.redactSecrets
        : DEFAULT_CONFIG.redactSecrets,
    defaultAgent: isAgentName(raw.defaultAgent)
      ? raw.defaultAgent
      : DEFAULT_CONFIG.defaultAgent,
  };
}

export async function readConfig(projectRoot: string): Promise<XmemConfig> {
  const paths = resolveXmemPaths(projectRoot);
  if (!(await fileExists(paths.configFile))) {
    return { ...DEFAULT_CONFIG };
  }

  const rawText = await fs.readFile(paths.configFile, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in ${paths.configFile}: ${message}`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid config object in ${paths.configFile}`);
  }

  return sanitizeConfig(parsed as Partial<XmemConfig>);
}

export async function writeConfig(
  projectRoot: string,
  partial: Partial<XmemConfig> = {}
): Promise<XmemConfig> {
  const paths = resolveXmemPaths(projectRoot);
  await fs.mkdir(paths.xmemDir, { recursive: true });
  const merged = sanitizeConfig({ ...DEFAULT_CONFIG, ...partial });
  await fs.writeFile(
    paths.configFile,
    `${JSON.stringify(merged, null, 2)}\n`,
    "utf8"
  );
  return merged;
}

export async function readState(projectRoot: string): Promise<XmemState | null> {
  const paths = resolveXmemPaths(projectRoot);
  if (!(await fileExists(paths.stateFile))) {
    return null;
  }

  try {
    const raw = await fs.readFile(paths.stateFile, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as XmemState;
  } catch {
    return null;
  }
}
