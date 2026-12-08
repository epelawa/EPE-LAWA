import { FlatList, Platform, SectionList } from "react-native";

/**
 * One scroll feel for the whole app.
 *
 * Android's stock fling glides a long way from a small flick and then stretches
 * at the edges, which feels "too light". These defaults give every list the
 * weight people expect: the page follows the finger while dragging, momentum
 * settles sooner, and the ends stop without a rubbery stretch. A screen can
 * still override any of these by passing the prop itself.
 */
export const SCROLL_FEEL = {
  // More friction than the stock fling (Android ≈0.985, iOS "normal" = 0.998):
  // a flick travels a little less far and settles softly instead of gliding on.
  decelerationRate: Platform.OS === "android" ? 0.975 : 0.996,
  overScrollMode: "never" as const,
  bounces: Platform.OS === "ios",
  keyboardShouldPersistTaps: "handled" as const,
  scrollEventThrottle: 16,
};

/**
 * Lists keep their rows drawn while their section is off-screen. Android's default
 * (removeClippedSubviews on) detaches rows outside the viewport and only re-adds them
 * when the list itself scrolls, so a section swiped into view showed blank first.
 * Virtualization still unmounts far-away rows, so memory stays bounded.
 */
const LIST_DEFAULTS = { removeClippedSubviews: false };

type WithDefaults = { defaultProps?: Record<string, unknown> };

let applied = false;

/**
 * FlatList and SectionList are class components, so their defaults can be set
 * once here. ScrollView is a function component in this React Native version;
 * screens import the wrapper from components/ui/scroll instead.
 */
export function applyScrollFeel(): void {
  if (applied) return;
  applied = true;
  for (const component of [FlatList, SectionList] as unknown as WithDefaults[]) {
    component.defaultProps = { ...SCROLL_FEEL, ...LIST_DEFAULTS, ...(component.defaultProps ?? {}) };
  }
}
