import type { EnvironmentId, ModelSelection, ProviderDriverKind } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { createModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import {
  getDefaultProviderInstanceModel,
  providerInstanceEntriesFor,
  resolveDefaultProviderModelSelection,
  resolveSelectableProviderInstanceEntry,
} from "../../providerInstances";
import { useEnvironmentProviders } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";

/**
 * The model a task starts with: the user's pick when it is still offered, else the project
 * default, else the first offered instance. Callers that start work read the same answer the
 * picker shows, so an untouched picker never means "no model".
 */
export function useTaskModelSelection({
  environmentId,
  project,
  value,
  lockedProvider = null,
}: {
  environmentId: EnvironmentId;
  project: EnvironmentProject | null;
  value: ModelSelection | null;
  lockedProvider?: ProviderDriverKind | null;
}) {
  const settings = useEnvironmentSettings(environmentId);
  const providers = useEnvironmentProviders().get(environmentId) ?? EMPTY_SERVER_PROVIDERS;
  const projectDefault = project
    ? (resolveProjectSettings(settings, project.id, project).settings.defaultModelSelection ??
      project.defaultModelSelection)
    : settings.defaultModelSelection;
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null).filter(
    (entry) => lockedProvider === null || entry.driverKind === lockedProvider,
  );
  const resolved = resolveDefaultProviderModelSelection(providers, value ?? projectDefault);
  const selection =
    resolved && entries.some((entry) => entry.instanceId === resolved.instanceId)
      ? resolved
      : lockedEntrySelection(entries, providers);
  return { settings, providers, entries, selection };
}

/**
 * The model and effort a new factory task starts with. It opens on the project's default
 * model, so a task the user does not touch starts the way it always did.
 */
export function TaskModelPicker({
  environmentId,
  project,
  value,
  onChange,
  lockedProvider = null,
}: {
  environmentId: EnvironmentId;
  project: EnvironmentProject | null;
  /** The user's pick; null follows the project default. */
  value: ModelSelection | null;
  onChange: (selection: ModelSelection) => void;
  /** Only this driver's instances are offered, and the default moves onto one of them. */
  lockedProvider?: ProviderDriverKind | null;
}) {
  const { settings, providers, entries, selection } = useTaskModelSelection({
    environmentId,
    project,
    value,
    lockedProvider,
  });
  const activeEntry = entries.find((entry) => entry.instanceId === selection?.instanceId);
  if (!selection || !activeEntry) return null;
  const modelOptions = getCustomModelOptionsByInstance(
    settings,
    providers,
    selection.instanceId,
    selection.model,
  );

  return (
    <div className="flex items-center gap-1">
      <ProviderModelPicker
        environmentId={environmentId}
        activeInstanceId={selection.instanceId}
        model={selection.model}
        lockedProvider={lockedProvider}
        instanceEntries={entries}
        modelOptionsByInstance={modelOptions}
        onInstanceModelChange={(instanceId, model) =>
          onChange(createModelSelection(instanceId, model))
        }
      />
      <TraitsPicker
        provider={activeEntry.driverKind}
        instanceId={selection.instanceId}
        models={activeEntry.models}
        model={selection.model}
        modelOptions={selection.options ?? []}
        allowPromptInjectedEffort={false}
        includePlanAgent={selectsPlanAgent(selection.options)}
        onModelOptionsChange={(options) =>
          onChange(createModelSelection(selection.instanceId, selection.model, options))
        }
      />
    </div>
  );
}

function lockedEntrySelection(
  entries: ReadonlyArray<ReturnType<typeof providerInstanceEntriesFor>[number]>,
  providers: Parameters<typeof getDefaultProviderInstanceModel>[0],
): ModelSelection | null {
  const entry = resolveSelectableProviderInstanceEntry(entries, undefined);
  const model = entry ? getDefaultProviderInstanceModel(providers, entry.instanceId) : undefined;
  return entry && model ? { instanceId: entry.instanceId, model } : null;
}
