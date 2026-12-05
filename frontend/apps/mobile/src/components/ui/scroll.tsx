import { ScrollView as NativeScrollView, type ScrollViewInstance, type ScrollViewProps } from "react-native";
import type { Ref } from "react";
import { SCROLL_FEEL } from "../../lib/scroll-feel";

/** ScrollView with the app-wide scroll feel. Same props and ref as the native one. */
export function ScrollView({ ref, ...props }: ScrollViewProps & { ref?: Ref<ScrollViewInstance> }) {
  return <NativeScrollView {...SCROLL_FEEL} {...props} ref={ref} />;
}
/** The instance a ref receives (scrollTo, scrollToEnd…). */
export type ScrollView = ScrollViewInstance;
