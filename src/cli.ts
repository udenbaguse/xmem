#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runClear } from "./commands/clear.js";
import { runExport } from "./commands/export.js";
import { runInit } from "./commands/init.js";
import { runLoad } from "./commands/load.js";
import { runSave } from "./commands/save.js";
import { runStatus } from "./commands/status.js";

const VERSION = "0.1.0";

function printHelp(): void {
  console.log(`xmem v${VERSION} — Local-first cross-agent memory CLI

Usage:
  xmem <command> [options]

Commands:
  init                       Initialize .xmem/, update .gitignore and AGENTS.md
  save [options]             Capture agent session & Git state to .xmem/local/
  load [options]             Assemble progressive handoff prompt for target agent
  status                     Show active branch, token budget, Git drift, and features
  export [options]           Export curated memory into a portable Markdown bundle
  clear [options]            Clear local session state without touching .xmem/features/

Save Options:
  -a, --agent <name>         Source agent: antigravity | codex
  -m, --message <text>       Manual focus note or progress summary
  -f, --feature [name]       Save/update .xmem/features/<slug>.md (defaults to branch)
      --save-feature         Save/update feature context using active Git branch

Load Options:
  -a, --agent <name>         Target agent: antigravity | codex
  -i, --include <slug>       Include full body of feature slug (repeatable)
      --stdout               Print handoff prompt to stdout instead of clipboard
      --run                  Launch target CLI with handoff prompt (codex)

Export & Clear Options:
  -o, --out <filepath>       Output path for export (default: xmem-export-<ts>.md)
      --all                  Also remove archived snapshots in .xmem/local/snapshots/
      --force                Skip confirmation prompts on clear

Global Options:
      --cwd <dir>            Target project directory (default: current directory)
  -h, --help                 Show this help message
  -v, --version              Show CLI version`);
}

function preprocessSaveFeatureFlag(rawArgs: string[]): {
  normalizedArgs: string[];
  implicitSaveFeature: boolean;
} {
  const normalizedArgs: string[] = [];
  let implicitSaveFeature = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const token = rawArgs[i];
    if (token === "--feature" || token === "-f") {
      const next = rawArgs[i + 1];
      if (!next || next.startsWith("-")) {
        implicitSaveFeature = true;
        continue;
      }
    }
    normalizedArgs.push(token);
  }

  return { normalizedArgs, implicitSaveFeature };
}

function extractGlobalCwd(rawArgs: string[]): {
  projectRoot: string;
  remainingArgs: string[];
} {
  let cwd = process.cwd();
  const remainingArgs: string[] = [];

  for (let i = 0; i < rawArgs.length; i++) {
    const token = rawArgs[i];
    if (token === "--cwd" && rawArgs[i + 1]) {
      cwd = path.resolve(rawArgs[i + 1]);
      i += 1;
      continue;
    }
    if (token.startsWith("--cwd=")) {
      cwd = path.resolve(token.slice("--cwd=".length));
      continue;
    }
    remainingArgs.push(token);
  }

  return { projectRoot: cwd, remainingArgs };
}

export async function runCli(argv: string[]): Promise<void> {
  const { projectRoot, remainingArgs } = extractGlobalCwd(argv);

  if (remainingArgs.length === 0) {
    printHelp();
    return;
  }

  const first = remainingArgs[0];
  if (first === "-h" || first === "--help" || first === "help") {
    printHelp();
    return;
  }
  if (first === "-v" || first === "--version") {
    console.log(VERSION);
    return;
  }

  const command = first;
  const cmdArgs = remainingArgs.slice(1);

  if (cmdArgs.includes("-h") || cmdArgs.includes("--help")) {
    printHelp();
    return;
  }

  switch (command) {
    case "init": {
      parseArgs({ args: cmdArgs, options: {}, strict: true });
      await runInit(projectRoot);
      break;
    }

    case "save": {
      const { normalizedArgs, implicitSaveFeature } =
        preprocessSaveFeatureFlag(cmdArgs);
      const { values } = parseArgs({
        args: normalizedArgs,
        options: {
          agent: { type: "string", short: "a" },
          message: { type: "string", short: "m" },
          feature: { type: "string", short: "f" },
          "save-feature": { type: "boolean" },
        },
        strict: true,
      });

      await runSave(projectRoot, {
        agent: values.agent,
        message: values.message,
        feature: values.feature,
        saveFeature: Boolean(values["save-feature"] || implicitSaveFeature),
      });
      break;
    }

    case "load": {
      const { values } = parseArgs({
        args: cmdArgs,
        options: {
          agent: { type: "string", short: "a" },
          include: { type: "string", short: "i", multiple: true },
          run: { type: "boolean" },
          stdout: { type: "boolean" },
        },
        strict: true,
      });

      await runLoad(projectRoot, {
        agent: values.agent,
        include: values.include,
        run: Boolean(values.run),
        stdout: Boolean(values.stdout),
      });
      break;
    }

    case "status": {
      parseArgs({ args: cmdArgs, options: {}, strict: true });
      await runStatus(projectRoot);
      break;
    }

    case "export": {
      const { values } = parseArgs({
        args: cmdArgs,
        options: {
          out: { type: "string", short: "o" },
        },
        strict: true,
      });

      await runExport(projectRoot, {
        out: values.out,
      });
      break;
    }

    case "clear": {
      const { values } = parseArgs({
        args: cmdArgs,
        options: {
          all: { type: "boolean" },
          force: { type: "boolean", short: "f" },
        },
        strict: true,
      });

      await runClear(projectRoot, {
        all: Boolean(values.all),
        force: Boolean(values.force),
      });
      break;
    }

    default: {
      throw new Error(
        `Unknown command "${command}". Run "xmem --help" for usage.`
      );
    }
  }
}

function isDirectCliRun(): boolean {
  if (typeof process.argv[1] !== "string") return false;
  try {
    const argvPath = fs.realpathSync(process.argv[1]);
    const modulePath = fs.realpathSync(fileURLToPath(import.meta.url));
    return process.platform === "win32"
      ? argvPath.toLowerCase() === modulePath.toLowerCase()
      : argvPath === modulePath;
  } catch {
    return (
      path.resolve(process.argv[1]).toLowerCase() ===
      path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
    );
  }
}

if (isDirectCliRun()) {
  runCli(process.argv.slice(2)).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  });
}
