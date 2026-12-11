import { T, useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";

import { useUpstreamRelease } from "../../hooks/useUpstreamRelease";
import { Button } from "../ui/button";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

// Silent until the first check answers. Only stable tags count: the fork replays
// onto stable releases (scripts/fork-update.sh), never onto nightly or preview tags.
export function UpstreamReleaseSection() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const status = useUpstreamRelease();
  if (status === null) return null;

  const published =
    status.latest.publishedAt === null
      ? null
      : new Date(status.latest.publishedAt).toLocaleDateString();

  return (
    <SettingsRow
      {...setting("upstream-release")}
      description={
        status.isBehind
          ? published
            ? gt(
                "Upstream released {tag} on {published}. This build is on {baseTag}. Run scripts/fork-update.sh to replay onto it.",
                { tag: status.latest.tag, published, baseTag: status.baseTag },
              )
            : gt(
                "Upstream released {tag}. This build is on {baseTag}. Run scripts/fork-update.sh to replay onto it.",
                { tag: status.latest.tag, baseTag: status.baseTag },
              )
          : gt("This build is on {baseTag}, the newest upstream stable release.", {
              baseTag: status.baseTag,
            })
      }
      status={
        status.isBehind ? (
          <span className="text-warning">
            <T>Update available</T>
          </span>
        ) : null
      }
      control={
        <Button
          size="sm"
          variant="outline"
          render={<a href={status.latest.url} rel="noreferrer noopener" target="_blank" />}
        >
          <ExternalLinkIcon aria-hidden />
          <T>Release notes</T>
        </Button>
      }
    />
  );
}
