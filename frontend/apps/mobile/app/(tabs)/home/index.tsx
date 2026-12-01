import { ScrollView } from "react-native";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState } from "../../../src/components/ui/state-views";

export default function HomeScreen() {
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <AppText variant="display">EPE LAWA</AppText>
        <AppText variant="caption">The Voice of Epe Division</AppText>
        <EmptyState
          title="Your community dashboard arrives in Stage 4"
          note="Breaking news, trending stories, Village Square highlights, featured radio and Map AI will load here from the live backend."
        />
      </ScrollView>
    </Screen>
  );
}
