import fs from "node:fs/promises";
import path from "node:path";
import { fileExists, resolveXmemPaths } from "../core/paths.js";

export interface ClearOptions {
  all?: boolean;
  force?: boolean;
}

export interface ClearResult {
  removedFiles: string[];
  snapshotsCleared: number;
  featuresPreserved: boolean;
}

export async function runClear(
  projectRoot: string,
  options: ClearOptions = {}
): Promise<ClearResult> {
  const paths = resolveXmemPaths(projectRoot);
  const removedFiles: string[] = [];
  let snapshotsCleared = 0;

  if (await fileExists(paths.activeContextFile)) {
    await fs.unlink(paths.activeContextFile);
    removedFiles.push(".xmem/local/active-context.md");
  }

  if (await fileExists(paths.stateFile)) {
    await fs.unlink(paths.stateFile);
    removedFiles.push(".xmem/local/state.json");
  }

  if (options.all && (await fileExists(paths.snapshotsDir))) {
    const entries = await fs.readdir(paths.snapshotsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile()) {
        await fs.unlink(path.join(paths.snapshotsDir, entry.name));
        snapshotsCleared += 1;
      }
    }
  }

  const featuresPreserved = await fileExists(paths.featuresDir);

  console.log("Cleared xmem local session state.");
  console.log(
    `- Removed active files: ${removedFiles.length > 0 ? removedFiles.join(", ") : "none"}`
  );
  console.log(
    `- Snapshots: ${options.all ? `removed ${snapshotsCleared} snapshot(s)` : "preserved (pass --all to remove)"}`
  );
  console.log("- Team features (.xmem/features/): preserved");

  return {
    removedFiles,
    snapshotsCleared,
    featuresPreserved,
  };
}
