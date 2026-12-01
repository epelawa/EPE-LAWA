import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState } from "../../../src/components/ui/state-views";

export default function NewsScreen() {
  return (
    <Screen>
      <AppText variant="headline">News</AppText>
      <EmptyState
        title="News arrives in Stage 4"
        note="Published stories, categories, search and bookmarks — only content live on epelawa.com."
      />
    </Screen>
  );
}
