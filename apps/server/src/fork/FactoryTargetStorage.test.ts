import { assert, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  EventId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  RunId,
  NodeId,
  MessageId,
  ProviderDriverKind,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as ForkThreadStateStore from "./ForkThreadStateStore.ts";
import * as FactoryTargetStorage from "./FactoryTargetStorage.ts";

const dependencies = Layer.mergeAll(ProjectionStore.layer, ForkThreadStateStore.layer).pipe(
  Layer.provideMerge(Sqlite.layerMemory),
  Layer.provideMerge(NodeCrypto.layerDigest),
);
const layer = FactoryTargetStorage.layer.pipe(
  Layer.provideMerge(dependencies),
  Layer.provideMerge(NodeServices.layer),
);

it.layer(layer)("FactoryTargetStorage", (it) => {
  it.effect("limits completed cleanup and leaves source files and linked targets intact", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const store = yield* ForkThreadStateStore.ForkThreadStateStore;
      const storage = yield* FactoryTargetStorage.FactoryTargetStorage;
      const temp = yield* fs.makeTempDirectoryScoped();
      const root = yield* fs.realPath(temp);
      const now = yield* DateTime.now;
      const instanceId = ProviderInstanceId.make("codex");
      for (const [name, phase] of [
        ["finished", "merged"],
        ["waiting", "under-review"],
        ["linked", "done"],
      ] as const) {
        const workspace = path.join(root, name);
        yield* fs.makeDirectory(workspace);
        yield* fs.writeFileString(path.join(workspace, "source.rs"), "source");
        if (name === "linked") {
          yield* fs.makeDirectory(path.join(root, "shared"));
          yield* fs.writeFileString(path.join(root, "shared", "artifact"), "shared");
          yield* fs.symlink(path.join(root, "shared"), path.join(workspace, "target"));
        } else {
          yield* fs.makeDirectory(path.join(workspace, "target"));
          yield* fs.writeFileString(path.join(workspace, "target", "artifact"), "build");
        }
        const id = ThreadId.make(name);
        yield* projections.apply({
          id: EventId.make(name),
          type: "thread.created",
          threadId: id,
          occurredAt: now,
          payload: {
            id,
            projectId: ProjectId.make("project"),
            title: name,
            providerInstanceId: instanceId,
            modelSelection: { instanceId, model: "test" },
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: "test",
            worktreePath: workspace,
            activeProviderThreadId: null,
            lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
            forkedFrom: null,
            createdAt: now,
            updatedAt: now,
            archivedAt: null,
            settledOverride: null,
            settledAt: null,
            lastVisitedAt: null,
            deletedAt: null,
            createdBy: "user",
            creationSource: "web",
          },
        });
        yield* store.setFactory(id, {
          input: { kind: "free-text", value: name },
          phase,
          summary: null,
          startedAt: DateTime.formatIso(now),
          updatedAt: DateTime.formatIso(now),
        });
      }
      assert.deepEqual(yield* storage.inspect({ scope: "all" }), { bytes: 10, folders: 2 });
      assert.deepEqual(yield* storage.inspect({ scope: "completed" }), { bytes: 5, folders: 1 });
      yield* storage.clean({ scope: "completed" });
      assert.isFalse(yield* fs.exists(path.join(root, "finished", "target")));
      assert.isTrue(yield* fs.exists(path.join(root, "finished", "source.rs")));
      assert.isTrue(yield* fs.exists(path.join(root, "waiting", "target")));
      const threadId = ThreadId.make("waiting");
      const runId = RunId.make("busy");
      const run = {
        id: runId,
        threadId,
        ordinal: 1,
        providerInstanceId: instanceId,
        modelSelection: { instanceId, model: "test" },
        providerThreadId: null,
        userMessageId: MessageId.make("message"),
        rootNodeId: NodeId.make("node"),
        activeAttemptId: null,
        status: "running" as const,
        requestedAt: now,
        startedAt: now,
        completedAt: null,
        checkpointId: null,
        contextHandoffId: null,
      };
      yield* projections.apply({
        id: EventId.make("run-start"),
        type: "run.created",
        threadId,
        runId,
        nodeId: run.rootNodeId,
        driver: ProviderDriverKind.make("codex"),
        providerInstanceId: instanceId,
        occurredAt: now,
        payload: run,
      });
      yield* storage.clean({ scope: "all" });
      assert.isTrue(yield* fs.exists(path.join(root, "waiting", "target")));
      yield* projections.apply({
        id: EventId.make("run-end"),
        type: "run.updated",
        threadId,
        runId,
        nodeId: run.rootNodeId,
        driver: ProviderDriverKind.make("codex"),
        providerInstanceId: instanceId,
        occurredAt: now,
        payload: { ...run, status: "completed", completedAt: now },
      });
      yield* storage.clean({ scope: "thread", threadId: ThreadId.make("waiting") });
      assert.isFalse(yield* fs.exists(path.join(root, "waiting", "target")));
      assert.isTrue(yield* fs.exists(path.join(root, "shared", "artifact")));
      assert.deepEqual(yield* storage.inspect({ scope: "all" }), { bytes: 0, folders: 0 });
    }),
  );
});
