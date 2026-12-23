import { FACTORY_COMPLETED_PHASES, ForkThreadStateError, type ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type { PlatformError } from "effect/PlatformError";
import * as Path from "effect/Path";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ForkThreadStateStore from "./ForkThreadStateStore.ts";

type Input = {
  readonly scope: "completed" | "all" | "thread";
  readonly threadId?: ThreadId | undefined;
};
type Usage = { readonly bytes: number; readonly folders: number };

export class FactoryTargetStorage extends Context.Service<
  FactoryTargetStorage,
  {
    readonly inspect: (input: Input) => Effect.Effect<Usage, ForkThreadStateError>;
    readonly clean: (input: Input) => Effect.Effect<Usage, ForkThreadStateError>;
  }
>()("t3/fork/FactoryTargetStorage") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const store = yield* ForkThreadStateStore.ForkThreadStateStore;
  const projections = yield* ProjectionStore.ProjectionStoreV2;

  const sizes = new Map<string, Effect.Effect<number, PlatformError>>();

  // Recursive metadata reads share the enclosing inspection span.
  const size = Effect.fnUntraced(function* (
    directory: string,
  ): Effect.fn.Return<number, PlatformError> {
    const info = yield* fs.stat(directory);
    if ((yield* fs.realPath(directory)) !== directory) return 0;
    if (info.type !== "Directory") return Number(info.size);
    const entries = yield* fs.readDirectory(directory);
    let bytes = 0;
    for (const entry of entries) bytes += yield* size(path.join(directory, entry));
    return bytes;
  });

  const operate = Effect.fn("FactoryTargetStorage.operate")(
    function* (input: Input, remove: boolean) {
      const states = yield* store.list;
      const seen = new Set<string>();
      let bytes = 0;
      let folders = 0;
      for (const state of states) {
        if (state.factory === null) continue;
        if (input.scope === "thread" && state.threadId !== input.threadId) continue;
        if (input.scope === "completed" && !FACTORY_COMPLETED_PHASES.includes(state.factory.phase))
          continue;
        const thread = yield* projections.getThreadShell(state.threadId);
        if (thread?.worktreePath == null || thread.activeRunId !== null) continue;
        const workspace = path.resolve(thread.worktreePath);
        if (!(yield* fs.exists(workspace))) continue;
        // A linked target can be shared with another checkout; never follow it during cleanup.
        if ((yield* fs.realPath(workspace)) !== workspace) continue;
        const snapshot = yield* projections.getShellSnapshot({ worktreePath: workspace });
        if (
          [...snapshot.threads, ...snapshot.archivedThreads].some(
            (candidate) => candidate.activeRunId !== null || candidate.activityRunStatus != null,
          )
        )
          continue;
        const target = path.join(workspace, "target");
        if (seen.has(target) || !(yield* fs.exists(target))) continue;
        seen.add(target);
        if ((yield* fs.realPath(target)) !== target) continue;
        let cached = sizes.get(target);
        if (cached === undefined) {
          cached = yield* Effect.cachedWithTTL(size(target), "1 minute");
          sizes.set(target, cached);
        }
        const targetBytes = remove ? 0 : yield* cached;
        if (remove) {
          yield* fs.remove(target, { recursive: true });
          sizes.delete(target);
        }
        bytes += targetBytes;
        folders++;
      }
      return { bytes, folders };
    },
    Effect.mapError(
      (cause) =>
        new ForkThreadStateError({
          operation: "target-storage",
          message: "Could not inspect or clean factory build outputs.",
          cause,
        }),
    ),
  );

  return FactoryTargetStorage.of({
    inspect: Effect.fn("FactoryTargetStorage.inspect")((input: Input) => operate(input, false)),
    clean: Effect.fn("FactoryTargetStorage.clean")((input: Input) => operate(input, true)),
  });
});
export const layer = Layer.effect(FactoryTargetStorage, make);
