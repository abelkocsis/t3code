import { useGT } from "gt-react";
import { BitSafeGeneralSettings } from "./BitSafeGeneralSettings";
import { BitSafeSettingsViewContext } from "./bitsafeSettingCatalog";
import { WorktreeCleanupSection } from "./StorageSettings";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";

export function BitSafeSettings() {
  const gt = useGT();
  return (
    <BitSafeSettingsViewContext value={true}>
      <SettingsPageContainer>
        <SettingsSection id="bitsafe-factory" title={gt("Code factory")}>
          <BitSafeGeneralSettings section="factory" />
        </SettingsSection>
        <SettingsSection id="bitsafe-general" title={gt("General")}>
          <BitSafeGeneralSettings section="organization" />
          <BitSafeGeneralSettings section="behavior" />
          <BitSafeGeneralSettings section="desktop" />
          <BitSafeGeneralSettings section="text-generation" />
          <BitSafeGeneralSettings section="about" />
        </SettingsSection>
        <WorktreeCleanupSection ignorePatternsOnly />
      </SettingsPageContainer>
    </BitSafeSettingsViewContext>
  );
}
