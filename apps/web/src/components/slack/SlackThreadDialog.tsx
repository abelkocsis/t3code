import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { parseSlackThreadUrl, type ScopedThreadRef, type SlackThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useForkThreadStates, useSetThreadSlackThread } from "~/state/fork";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";

/**
 * Which threads have the Slack dialog open. Set by a thread menu or the pull-request panel and
 * rendered once by the app layout, so a menu that closes on click cannot take the dialog with it.
 */
const slackThreadDialogAtom = Atom.make<ReadonlyArray<ScopedThreadRef> | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("slack:thread-dialog"),
);

export function openSlackThreadDialog(threadRefs: ReadonlyArray<ScopedThreadRef>): void {
  if (threadRefs.length > 0) appAtomRegistry.set(slackThreadDialogAtom, threadRefs);
}

export function SlackThreadDialogHost() {
  const threadRefs = useAtomValue(slackThreadDialogAtom);
  if (threadRefs === null) return null;
  return (
    <SlackThreadDialog
      threadRefs={threadRefs}
      onClose={() => appAtomRegistry.set(slackThreadDialogAtom, null)}
    />
  );
}

function SlackThreadDialog({
  threadRefs,
  onClose,
}: {
  threadRefs: ReadonlyArray<ScopedThreadRef>;
  onClose: () => void;
}) {
  const gt = useGT();
  const inputRef = useRef<HTMLInputElement>(null);
  const forkThreadStates = useForkThreadStates();
  const current = threadRefs.map(
    (threadRef) => forkThreadStates.get(scopedThreadKey(threadRef))?.slackThread ?? null,
  );
  // Prefilled only when every selected thread already points at the same message.
  const shared =
    current.length > 0 && current.every((link) => link?.url === current[0]?.url)
      ? (current[0] ?? null)
      : null;
  const anyLinked = current.some((link) => link !== null);
  const [value, setValue] = useState(shared?.url ?? "");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const setSlackThread = useSetThreadSlackThread();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the input DOM node once the dialog has mounted
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const parsed = parseSlackThreadUrl(value);

  const apply = async (slackThread: SlackThreadRef | null) => {
    setPending(true);
    setSubmitError(null);
    const results = await Promise.all(
      threadRefs.map((threadRef) =>
        setSlackThread(threadRef.environmentId, threadRef.threadId, slackThread),
      ),
    );
    setPending(false);
    if (results.some((result) => result._tag === "Failure")) {
      setSubmitError(
        slackThread
          ? gt("Could not link the Slack thread.")
          : gt("Could not unlink the Slack thread."),
      );
      return;
    }
    onClose();
  };

  const submit = () => {
    setDirty(true);
    if (parsed !== null) void apply(parsed);
  };

  const validation =
    dirty && parsed === null ? gt("Paste a Slack message link (Slack → Copy link).") : null;
  const count = threadRefs.length;

  return (
    <Dialog open onOpenChange={(open) => (!open && !pending ? onClose() : undefined)}>
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <T>Link Slack thread</T>
          </DialogTitle>
          <DialogDescription>
            {count === 1
              ? gt(
                  "This thread's agents are told about the Slack thread, and review requests can be posted under it as replies.",
                )
              : gt(
                  "These {count} threads' agents are told about the Slack thread, and review requests can be posted under it as replies.",
                  { count },
                )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Input
            ref={inputRef}
            placeholder="https://team.slack.com/archives/C0123ABC/p1700000000123456"
            value={value}
            onChange={(event) => {
              setDirty(true);
              setValue(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              submit();
            }}
          />
          {(validation ?? submitError) ? (
            <p className="text-destructive text-xs">{validation ?? submitError}</p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          {anyLinked ? (
            <Button
              type="button"
              variant="destructive-outline"
              size="sm"
              disabled={pending}
              onClick={() => void apply(null)}
            >
              <T>Unlink</T>
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button type="button" size="sm" disabled={pending || parsed === null} onClick={submit}>
            {pending ? gt("Linking...") : gt("Link")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
