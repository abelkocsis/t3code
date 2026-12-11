import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";

import { isElectron } from "../../env";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

/**
 * Overlay mode's two switches. Desktop only: the overlay is an Electron
 * window, so a browser tab has nothing these settings could drive.
 */
export function OverlaySettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const overlayModeEnabled = useClientSettings((settings) => settings.overlayModeEnabled);
  const overlayHiddenUntil = useClientSettings((settings) => settings.overlayHiddenUntil);
  const overlayShowIdlePill = useClientSettings((settings) => settings.overlayShowIdlePill);
  if (!isElectron) return null;

  return (
    <>
      <SettingsRow
        {...setting("overlay-mode")}
        description={gt(
          "A small window that floats over your other apps and lists the threads you have not looked at. It hides while you are in T3 Code.",
        )}
        status={
          overlayHiddenUntil === null ? null : (
            <span>
              <T>
                Hidden until <Var>{formatHiddenUntil(gt, overlayHiddenUntil)}</Var>.
              </T>
            </span>
          )
        }
        resetAction={
          overlayModeEnabled !== DEFAULT_CLIENT_SETTINGS.overlayModeEnabled ||
          overlayHiddenUntil !== null ? (
            <SettingResetButton
              ariaLabel={gt("Reset overlay mode to default")}
              onClick={() =>
                void updateClientSettings({
                  overlayModeEnabled: DEFAULT_CLIENT_SETTINGS.overlayModeEnabled,
                  overlayHiddenUntil: null,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={overlayModeEnabled}
            onCheckedChange={(checked) =>
              // Switching it back on clears a temporary hide too, otherwise
              // the overlay would stay invisible and read as broken.
              void updateClientSettings({
                overlayModeEnabled: Boolean(checked),
                ...(checked ? { overlayHiddenUntil: null } : {}),
              })
            }
            aria-label={gt("Overlay mode")}
          />
        }
      />
      <SettingsRow
        {...setting("overlay-idle-pill")}
        description={gt(
          "With this off the overlay stays off screen until something needs you, instead of resting as a small bar.",
        )}
        resetAction={
          overlayShowIdlePill !== DEFAULT_CLIENT_SETTINGS.overlayShowIdlePill ? (
            <SettingResetButton
              ariaLabel={gt("Reset idle pill to default")}
              onClick={() =>
                void updateClientSettings({
                  overlayShowIdlePill: DEFAULT_CLIENT_SETTINGS.overlayShowIdlePill,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={overlayShowIdlePill}
            disabled={!overlayModeEnabled}
            onCheckedChange={(checked) =>
              void updateClientSettings({ overlayShowIdlePill: Boolean(checked) })
            }
            aria-label={gt("Show the overlay pill when nothing needs you")}
          />
        }
      />
    </>
  );
}

function formatHiddenUntil(gt: ReturnType<typeof useGT>, value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return gt("later");
  return parsed.toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
