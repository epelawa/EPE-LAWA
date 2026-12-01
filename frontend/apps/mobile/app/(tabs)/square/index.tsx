import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState } from "../../../src/components/ui/state-views";

export default function SquareScreen() {
  return (
    <Screen>
      <AppText variant="headline">Village Square</AppText>
      <EmptyState
        title="The Village Square opens in Stage 4"
        note="Moderated community discussions — read as a guest, join with your EPE LAWA account."
      />
    </Screen>
  );
}
