import { ScrollView as NativeScrollView, type ScrollViewInstance, type ScrollViewProps } from "react-native";
import type { Ref } from "react";
import { SCROLL_FEEL } from "../../lib/scroll-feel";
import { railTouch } from "../../features/gestures/store";

/**
 * ScrollView with the app-wide scroll feel. Same props and ref as the native one.
 * A horizontal one owns its own swipes: while the finger is on it, the section
 * pager does not move (no accidental section change from a chip rail or strip).
 */
export function ScrollView({ ref, ...props }: ScrollViewProps & { ref?: Ref<ScrollViewInstance> }) {
  if (!props.horizontal) return <NativeScrollView {...SCROLL_FEEL} {...props} ref={ref} />;
  return (
    <NativeScrollView
      {...SCROLL_FEEL}
      {...props}
      ref={ref}
      onTouchStart={(event) => { railTouch(true); props.onTouchStart?.(event); }}
      onTouchEnd={(event) => { railTouch(false); props.onTouchEnd?.(event); }}
      onTouchCancel={(event) => { railTouch(false); props.onTouchCancel?.(event); }}
      onScrollBeginDrag={(event) => { railTouch(true); props.onScrollBeginDrag?.(event); }}
      onMomentumScrollEnd={(event) => { railTouch(false); props.onMomentumScrollEnd?.(event); }}
    />
  );
}
/** The instance a ref receives (scrollTo, scrollToEnd…). */
export type ScrollView = ScrollViewInstance;
