import type { ProviderDriverKind } from "@t3tools/contracts";

/**
 * One directory of provider state that should follow the work into a new
 * workspace.
 *
 * Both sides are segments below the provider's config directory rather than
 * whole paths, so the caller joins them with the platform's own separator.
 */
export interface WorkspaceStateLink {
  readonly driver: ProviderDriverKind;
  /** Short name for logs, since a path says nothing about what was carried. */
  readonly label: string;
  /** What the provider already holds for the project's own checkout. */
  readonly sourceSegments: ReadonlyArray<string>;
  /** Where the provider will look once it runs in the new workspace. */
  readonly destinationSegments: ReadonlyArray<string>;
}

/**
 * Claude Code names a project directory after its absolute path with every
 * separator and dot replaced by `-` (`/Users/me/code/app` becomes
 * `-Users-me-code-app`). The convention is owned, not promised, so callers
 * treat a miss as "nothing to carry" rather than an error.
 */
export function claudeProjectDirectoryName(absolutePath: string): string {
  return absolutePath.replaceAll(/[/\\.]/gu, "-");
}

export interface WorkspaceStateInput {
  readonly driver: ProviderDriverKind;
  /** The project's checkout, which holds the state worth carrying. */
  readonly projectPath: string;
  /** The new workspace, which has none of it yet. */
  readonly worktreePath: string;
}

/**
 * Only Claude Code is carried: it keys project state to a directory named
 * after the path. Codex keeps memories in one SQLite database per home. Where
 * Cursor, Grok, OpenCode and Antigravity keep project state is unconfirmed,
 * an open question rather than a finding that they are unaffected.
 */
export function workspaceStateLinks(input: WorkspaceStateInput): ReadonlyArray<WorkspaceStateLink> {
  const { driver, projectPath, worktreePath } = input;
  // A local thread runs in the project itself, so there is nothing to carry.
  if (driver !== "claudeAgent" || projectPath === worktreePath) return [];
  return [
    {
      driver,
      label: "memory",
      sourceSegments: ["projects", claudeProjectDirectoryName(projectPath), "memory"],
      destinationSegments: ["projects", claudeProjectDirectoryName(worktreePath), "memory"],
    },
  ];
}
