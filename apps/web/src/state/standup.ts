import { useAtomValue } from "@effect/atom-react";
import { StandupDay } from "@t3tools/contracts";
import type {
  DailySummaryLearning,
  EnvironmentId,
  StandupItem,
  StandupLearnProposal,
  StandupState,
  StandupSummary,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import { useState } from "react";

import { useServerConfigs } from "./entities";
import { serverEnvironment } from "./server";
import { useAtomCommand } from "./use-atom-command";
import { useAtomQueryRunner } from "./use-atom-query-runner";

/**
 * The zone the user experiences their day in, which the server buckets by.
 * Read once: a machine does not change zone mid-session.
 */
const REPORTING_TIME_ZONE: string = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
})();

const standupStateAtom = Atom.family((key: string) =>
  Atom.make((get): AsyncResult.AsyncResult<StandupState, unknown> => {
    const { environmentId, input } = JSON.parse(key) as {
      environmentId: EnvironmentId;
      input: { timeZone: string; day?: StandupDay };
    };
    return get(serverEnvironment.standupState({ environmentId, input }));
  }).pipe(Atom.withLabel(`web-standup:state:${key}`)),
);

export interface StandupView {
  /** The day on screen, or `null` before the server has named one. */
  readonly day: StandupDay | null;
  readonly storedDays: readonly StandupDay[];
  readonly summary: StandupSummary | null;
  readonly hasWork: boolean;
  readonly isLoading: boolean;
  readonly isGenerating: boolean;
  readonly error: string | null;
  /** The bullets the user kept, as the text they would paste. */
  readonly text: string;
  readonly showDay: (day: string) => void;
  readonly generate: () => Promise<void>;
  readonly setItemExcluded: (itemId: string, excluded: boolean) => Promise<void>;
  /** Rewrites one bullet. Blank text is ignored; removing is `setItemExcluded`. */
  readonly setItemText: (itemId: string, text: string) => Promise<void>;
  readonly addItem: (text: string) => Promise<void>;
  /** Stores a new bullet order. The panel shows the drag result immediately. */
  readonly reorderItems: (items: readonly StandupItem[]) => Promise<void>;
  readonly save: () => Promise<void>;
  /**
   * Sends a question or an instruction to the model. The list changes in
   * place when the model returns one; `undoInstruct` puts the old list back.
   */
  readonly instruct: (instruction: string) => Promise<InstructOutcome | null>;
  readonly canUndoInstruct: boolean;
  readonly undoInstruct: () => Promise<void>;
  readonly isInstructing: boolean;
  /** Asks the model which lasting rules the day's edits show. Saves nothing. */
  readonly learn: () => Promise<readonly StandupLearnProposal[] | null>;
  readonly isLearning: boolean;
  /** Appends rules to the environment's learned-rules setting. */
  readonly addLearnings: (
    rules: readonly string[],
    origin: DailySummaryLearning["origin"],
  ) => Promise<void>;
}

export interface InstructOutcome {
  readonly reply: string;
  readonly changed: boolean;
  readonly suggestedRule: string | null;
}

/** Renders the kept items the way the user pastes them into a chat message. */
function formatStandupText(items: readonly StandupItem[]): string {
  return items
    .filter((item) => !item.excluded)
    .map((item) => `• ${item.text}`)
    .join("\n");
}

export function formatStandupHtml(items: readonly StandupItem[]): string {
  const rows = items
    .filter((item) => !item.excluded)
    .map((item) => `<li>${escapeHtml(item.text)}</li>`)
    .join("");
  return `<ul>${rows}</ul>`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function useStandup(environmentId: EnvironmentId | null): StandupView {
  const gt = useGT();
  const timeZone = REPORTING_TIME_ZONE;
  const [requestedDay, setRequestedDay] = useState<StandupDay | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isInstructing, setIsInstructing] = useState(false);
  const [isLearning, setIsLearning] = useState(false);
  /** The list before the last instruct that changed it, keyed by day so a day change drops it. */
  const [undo, setUndo] = useState<{ day: StandupDay; items: readonly StandupItem[] } | null>(null);
  const serverConfigs = useServerConfigs();

  const input = requestedDay === null ? { timeZone } : { timeZone, day: requestedDay };
  const key = environmentId === null ? null : JSON.stringify({ environmentId, input });

  const result = useAtomValue(
    key === null ? EMPTY_STATE_ATOM : standupStateAtom(key),
  ) as AsyncResult.AsyncResult<StandupState, unknown>;

  const state = Option.getOrNull(AsyncResult.value(result));
  const day = state?.day ?? requestedDay;

  const refreshState = useAtomQueryRunner(serverEnvironment.standupState, {
    label: "web-standup:refresh",
    refresh: true,
    reportFailure: false,
  });
  const runGenerate = useAtomCommand(serverEnvironment.generateStandupSummary, {
    label: "web-standup:generate",
  });
  const runUpdateItems = useAtomCommand(serverEnvironment.updateStandupItems, {
    label: "web-standup:update-items",
  });
  const runSave = useAtomCommand(serverEnvironment.saveStandupSummary, {
    label: "web-standup:save",
  });
  const runInstruct = useAtomCommand(serverEnvironment.instructStandupSummary, {
    label: "web-standup:instruct",
  });
  const runLearn = useAtomCommand(serverEnvironment.learnStandupSummary, {
    label: "web-standup:learn",
  });
  const runUpdateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "web-standup:update-settings",
  });

  const reload = async () => {
    if (environmentId === null) return;
    await refreshState({ environmentId, input });
  };

  const generate = async () => {
    if (environmentId === null || day === null) return;
    setIsGenerating(true);
    await runGenerate({ environmentId, input: { day, timeZone } }).finally(() =>
      setIsGenerating(false),
    );
    await reload();
  };

  const writeItems = async (items: readonly StandupItem[]) => {
    if (environmentId === null || day === null) return;
    await runUpdateItems({ environmentId, input: { day, timeZone, items } });
    await reload();
  };

  const items = state?.summary?.items ?? EMPTY_ITEMS;

  const setItemExcluded = (itemId: string, excluded: boolean) =>
    writeItems(items.map((item) => (item.itemId === itemId ? { ...item, excluded } : item)));

  // The source stays as it was, so a regeneration feeds the edited wording to
  // the model as a kept item instead of pinning it verbatim like a typed one.
  const setItemText = (itemId: string, text: string) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return Promise.resolve();
    const current = items.find((item) => item.itemId === itemId);
    if (current === undefined || current.text === trimmed) return Promise.resolve();
    return writeItems(
      items.map((item) => (item.itemId === itemId ? { ...item, text: trimmed } : item)),
    );
  };

  const addItem = (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return Promise.resolve();
    return writeItems([
      ...items,
      {
        itemId: newManualItemId(),
        text: trimmed,
        source: "manual",
        excluded: false,
      },
    ]);
  };

  const text = formatStandupText(items);

  const instruct = async (instruction: string): Promise<InstructOutcome | null> => {
    const trimmed = instruction.trim();
    if (environmentId === null || day === null || trimmed.length === 0) return null;
    const before = items;
    setIsInstructing(true);
    const result = await runInstruct({
      environmentId,
      input: { day, timeZone, instruction: trimmed },
    });
    if (result._tag !== "Success") {
      setIsInstructing(false);
      return null;
    }
    if (result.value.changed) setUndo({ day, items: before });
    await reload();
    setIsInstructing(false);
    return {
      reply: result.value.reply,
      changed: result.value.changed,
      suggestedRule: result.value.suggestedRule ?? null,
    };
  };

  const canUndoInstruct = undo !== null && undo.day === day;

  const undoInstruct = async () => {
    if (undo === null || undo.day !== day) return;
    setUndo(null);
    await writeItems(undo.items);
  };

  const learn = async () => {
    if (environmentId === null || day === null) return null;
    setIsLearning(true);
    const result = await runLearn({ environmentId, input: { day, timeZone } });
    setIsLearning(false);
    return result._tag === "Success" ? result.value.proposals : null;
  };

  const addLearnings = async (rules: readonly string[], origin: DailySummaryLearning["origin"]) => {
    if (environmentId === null) return;
    const cleaned = rules.map((rule) => rule.trim()).filter((rule) => rule.length > 0);
    if (cleaned.length === 0) return;
    const current = serverConfigs.get(environmentId)?.settings.dailySummaryLearnings ?? [];
    const known = new Set(current.map((rule) => rule.text.toLowerCase()));
    const addedAt = new Date().toISOString();
    const additions = cleaned
      .filter((rule) => !known.has(rule.toLowerCase()))
      .map((rule): DailySummaryLearning => ({ text: rule, addedAt, origin }));
    if (additions.length === 0) return;
    await runUpdateSettings({
      environmentId,
      input: { patch: { dailySummaryLearnings: [...current, ...additions] } },
    });
  };

  const save = async () => {
    if (environmentId === null || day === null) return;
    await runSave({ environmentId, input: { day, timeZone, text } });
    await reload();
  };

  return {
    day,
    storedDays: state?.storedDays ?? EMPTY_DAYS,
    summary: state?.summary ?? null,
    hasWork: state?.hasWork ?? false,
    isLoading: result.waiting,
    isGenerating,
    error: result._tag === "Failure" ? gt("The daily summary could not be read.") : null,
    text,
    showDay: (next) => setRequestedDay(StandupDay.make(next)),
    generate,
    setItemExcluded,
    setItemText,
    addItem,
    reorderItems: writeItems,
    save,
    instruct,
    canUndoInstruct,
    undoInstruct,
    isInstructing,
    learn,
    isLearning,
    addLearnings,
  };
}

function newManualItemId(): string {
  return `manual-${Date.now()}`;
}

const EMPTY_ITEMS: readonly StandupItem[] = [];
const EMPTY_DAYS: readonly StandupDay[] = [];

/** Placeholder for a panel rendered before any environment is connected. */
const EMPTY_STATE_ATOM = Atom.make((): AsyncResult.AsyncResult<StandupState, unknown> =>
  AsyncResult.initial(),
).pipe(Atom.withLabel("web-standup:state:none"));
