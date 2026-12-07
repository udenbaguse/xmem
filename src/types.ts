export type AgentName = "antigravity" | "codex";

export interface SessionTurn {
  role: "user" | "assistant";
  text: string;
  touchedFiles?: string[];
  timestamp?: string;
}

export interface NormalizedSession {
  agent: AgentName;
  capturedAt: string;
  sourcePath: string | null;
  turns: SessionTurn[];
  lastError?: string;
  summary?: string;
  artifacts?: string[];
}

export interface InjectOptions {
  run?: boolean;
  stdout?: boolean;
}

export interface InjectResult {
  method: "clipboard" | "pointer-file" | "cli-spawn" | "stdout";
  detail: string;
}

export interface AgentAdapter {
  readonly name: AgentName;
  extract(projectRoot: string): Promise<NormalizedSession | null>;
  inject(
    projectRoot: string,
    handoffPrompt: string,
    options: InjectOptions
  ): Promise<InjectResult>;
}

export interface XmemConfig {
  schemaVersion: number;
  tokenBudget: number;
  maxSnapshots: number;
  redactSecrets: boolean;
  defaultAgent: AgentName;
}

export interface XmemState {
  schemaVersion: number;
  activeBranch: string;
  linkedFeature: string | null;
  lastAgent: AgentName;
  savedAt: string;
  git: {
    head: string;
    dirtyFiles: string[];
  };
  tokens: {
    activeContext: number;
    budgetLimit: number;
  };
  latestSnapshot: string | null;
  message?: string;
}

export interface FeatureFrontmatter {
  feature: string;
  title: string;
  status: string;
  branch: string;
  updated_at: string;
  last_agent: string;
  summary: string;
  key_files: string[];
  [key: string]: string | string[];
}

export interface GitSnapshot {
  isRepo: boolean;
  branch: string;
  head: string;
  dirtyFiles: string[];
  diffStat: string;
}

export interface RedactResult {
  text: string;
  redactedCount: number;
  types: string[];
}

export interface SnapshotArchive {
  schemaVersion: number;
  savedAt: string;
  agent: AgentName;
  branch: string;
  head: string;
  message?: string;
  session: NormalizedSession | null;
  git: GitSnapshot;
  redactedCount: number;
}
