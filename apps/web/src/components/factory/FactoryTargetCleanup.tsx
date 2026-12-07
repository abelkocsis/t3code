import { useEffect, useState } from "react";
import { useGT } from "gt-react";
import { type EnvironmentId, type ThreadId } from "@t3tools/contracts";
import { useEnvironments } from "../../state/environments";
import { useAtomValue } from "@effect/atom-react";
import { forkEnvironment } from "../../state/fork";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { MenuItem } from "../ui/menu";

type Scope = "completed" | "all" | "thread";

function CleanupAction({
  environmentId,
  scope,
  threadId,
  menu = false,
}: {
  environmentId: EnvironmentId;
  scope: Scope;
  threadId?: ThreadId;
  menu?: boolean;
}) {
  const gt = useGT();
  const allowed = useAtomValue(forkEnvironment.cleanTargets.permissionAtom(environmentId));
  const inspect = useAtomCommand(forkEnvironment.targetStorage);
  const clean = useAtomCommand(forkEnvironment.cleanTargets);
  const [bytes, setBytes] = useState(0);
  const [busy, setBusy] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads disk usage from the connected server while this control is mounted
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      const result = await inspect({
        environmentId,
        input: { scope, ...(threadId ? { threadId } : {}) },
      });
      if (!disposed && result._tag === "Success") setBytes(result.value.bytes);
    };
    void refresh();
    const onClean = () => void refresh();
    window.addEventListener("factory-targets-cleaned", onClean);
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("factory-targets-cleaned", onClean);
    };
  }, [environmentId, scope, threadId, inspect]);
  if (!allowed || bytes <= 0) return null;
  const size = `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  const label =
    scope === "completed"
      ? gt("Clean completed targets (~{size})", { size })
      : scope === "all"
        ? gt("Clean all targets (~{size})", { size })
        : gt("Delete target folder (~{size})", { size });
  const run = async () => {
    setBusy(true);
    const result = await clean({
      environmentId,
      input: { scope, ...(threadId ? { threadId } : {}) },
    });
    if (result._tag === "Success") {
      setBytes(0);
      window.dispatchEvent(new Event("factory-targets-cleaned"));
    }
    setBusy(false);
  };
  return menu ? (
    <MenuItem disabled={busy} onClick={() => void run()}>
      {label}
    </MenuItem>
  ) : (
    <Button size="xs" variant="outline" disabled={busy} onClick={() => void run()}>
      {label}
    </Button>
  );
}

export function FactoryTargetCleanup({
  environmentIds,
}: {
  environmentIds?: readonly EnvironmentId[];
}) {
  const { environments } = useEnvironments();
  return (
    <div className="flex flex-wrap gap-2">
      {environments
        .filter(
          (environment) =>
            environment.connection.phase === "connected" &&
            (!environmentIds || environmentIds.includes(environment.environmentId)),
        )
        .map((environment) => (
          <div key={environment.environmentId} className="flex flex-wrap gap-2">
            <CleanupAction environmentId={environment.environmentId} scope="completed" />
            <CleanupAction environmentId={environment.environmentId} scope="all" />
          </div>
        ))}
    </div>
  );
}

export function FactoryTaskTargetCleanup({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  return <CleanupAction environmentId={environmentId} scope="thread" threadId={threadId} menu />;
}
