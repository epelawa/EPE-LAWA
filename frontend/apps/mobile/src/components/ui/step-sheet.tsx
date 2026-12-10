/**
 * A Sheet that walks through a long form one step at a time (T143), so no
 * button ever sits below the fold: each step's fields scroll inside the sheet
 * and Back / Next (or the final action) stay pinned in the footer. A step can
 * block Next with a short reason ("Give the product a name."); the dots and
 * "Step 2 of 3" show where you are. Opening the sheet always starts at step 1.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { colors, spacing } from "../../theme";
import { Button } from "./button";
import { AppText } from "./text";
import { Sheet } from "./sheet";
import { showToast } from "./dialog";
import { animateIn } from "../../lib/motion";
import { haptic } from "../../lib/haptics";

export type SheetStep = {
  /** Short name shown as "Step 2 of 3 · Price and stock". */
  label: string;
  content: ReactNode;
  /** Why this step can't continue yet, or null when it can. */
  problem?: string | null;
};

export function StepSheet({
  visible,
  onClose,
  title,
  steps,
  finishLabel,
  finishIcon = "checkmark",
  onFinish,
  busy = false,
  disabled = false,
  extra,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  steps: SheetStep[];
  finishLabel: string;
  finishIcon?: Parameters<typeof Button>[0]["icon"];
  onFinish: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Optional extra action under the main buttons on the last step (for example Delete). */
  extra?: ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => { if (visible) setIndex(0); }, [visible]);
  const last = steps.length - 1;
  const at = Math.min(index, last);
  const step = steps[at]!;

  const go = (next: number) => {
    fade.setValue(0);
    setIndex(next);
    animateIn(fade).start();
  };
  const forward = () => {
    if (step.problem) { haptic.warning(); showToast(step.problem); return; }
    haptic.tap();
    if (at < last) go(at + 1);
    else onFinish();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={`Step ${at + 1} of ${steps.length} · ${step.label}`}
      scroll
      footer={
        <>
          <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {steps.map((s, i) => <View key={s.label} style={[styles.dot, i === at && styles.dotOn, i < at && styles.dotDone]} />)}
          </View>
          <View style={styles.row}>
            {at > 0 ? <Button label="Back" icon="arrow-back" variant="secondary" onPress={() => go(at - 1)} disabled={busy} style={styles.flex} /> : null}
            <Button
              label={at < last ? "Next" : finishLabel}
              icon={at < last ? "arrow-forward" : finishIcon}
              onPress={forward}
              loading={at === last && busy}
              disabled={disabled}
              style={styles.flex}
            />
          </View>
          {at === last && extra ? extra : null}
        </>
      }
    >
      <Animated.View style={[styles.body, { opacity: fade }]}>
        {step.content}
        {step.problem ? <AppText variant="small" tone="muted">{step.problem}</AppText> : null}
      </Animated.View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm },
  flex: { flex: 1 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.hairline },
  dotOn: { width: 18, backgroundColor: colors.royalSteel },
  dotDone: { backgroundColor: colors.silver },
});
