import { T } from "gt-react";
import { usePrimarySettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";

export function ComposerLimitsButton({ onOpen }: { readonly onOpen: (() => void) | undefined }) {
  const enabled = usePrimarySettings((settings) => settings.composerUsageLimitsButton);
  if (!enabled || !onOpen) return null;
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onOpen}>
      <T>Limits</T>
    </Button>
  );
}
