import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState } from "../../../src/components/ui/state-views";

export default function RadioScreen() {
  return (
    <Screen>
      <AppText variant="headline">Radio</AppText>
      <EmptyState
        title="Radio arrives in Stage 5"
        note="Radio Lagos 107.5, Guts FM 104.9 and Eagle FM 102.5 with background playback and the programme guide."
      />
    </Screen>
  );
}
