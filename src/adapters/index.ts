import type { AgentAdapter, AgentName } from "../types.js";
import { AntigravityAdapter } from "./antigravity.js";
import { CodexAdapter } from "./codex.js";

const ADAPTER_FACTORIES: Record<AgentName, () => AgentAdapter> = {
  antigravity: () => new AntigravityAdapter(),
  codex: () => new CodexAdapter(),
};

export function listSupportedAgents(): AgentName[] {
  return Object.keys(ADAPTER_FACTORIES) as AgentName[];
}

export function getAdapter(name: string): AgentAdapter {
  const normalized = name.trim().toLowerCase() as AgentName;
  const factory = ADAPTER_FACTORIES[normalized];
  if (!factory) {
    throw new Error(
      `Unsupported agent "${name}". Supported agents: ${listSupportedAgents().join(", ")}.`
    );
  }
  return factory();
}
