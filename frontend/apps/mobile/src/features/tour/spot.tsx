import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { useTourTarget } from "./store";

/** Wraps something the pointing tour can point at (for lists, where a hook per item is not possible). */
export function TourSpot({ id, style, children }: { id: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const target = useTourTarget(id);
  return <View {...target} style={style}>{children}</View>;
}
