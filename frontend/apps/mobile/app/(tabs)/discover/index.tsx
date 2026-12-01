import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState } from "../../../src/components/ui/state-views";

export default function DiscoverScreen() {
  return (
    <Screen>
      <AppText variant="headline">Discover</AppText>
      <EmptyState
        title="Discovery arrives in Stage 4"
        note="Businesses, marketplace listings, Who Is Who and places around Epe Division."
      />
    </Screen>
  );
}
