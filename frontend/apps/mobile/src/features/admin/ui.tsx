/**
 * Admin mode UI kit. Admin mode has its own look — a midnight command bar, sectioned
 * cards and large touch targets — so it is never confused with the member app, and
 * every admin screen lines up the same way: header, sections, cards, actions.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Switch, View, type StyleProp, type ViewStyle } from "react-native";
import { ScrollView } from "../../components/ui/scroll";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, shadow, spacing, touch } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { TextField } from "../../components/ui/text-field";
import { goBack } from "../../components/ui/detail-header";
import { SubTabSwipe } from "../../components/ui/sub-tab-swipe";
import { haptic } from "../../lib/haptics";
import { signsInWithGoogle, useAuth } from "../../stores/auth";
import { can, useAdminMode, type AdminCapability } from "./mode";
import { adminErrorText, confirmStepUp } from "./api";
import { useStepUp } from "./step-up";

export type IconName = keyof typeof Ionicons.glyphMap;
export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "live";

const TONE: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: colors.mist, fg: colors.inkSoft },
  info: { bg: "#E3ECFC", fg: colors.royalSteel },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  live: { bg: colors.live, fg: colors.white },
};

/** Leave admin mode for the member app (Home tab). */
export function toMemberApp() {
  haptic.select();
  router.replace("/(tabs)/home");
}

/** Every admin screen: midnight command bar, then sectioned content with pull-to-refresh. */
/**
 * Swipe between an admin module's tabs: the main `Segmented` of a screen registers
 * here (`swipe`), and AdminScreen moves between its options when the content is
 * swiped left/right. The host is always rendered (no remounts); with nothing
 * registered the swipe is simply off.
 */
type SwipeTarget = { index: number; count: number; dirty: boolean; onChange: (next: number) => void; onEdge?: (dir: -1 | 1) => boolean };
const SwipeHostContext = createContext<((target: SwipeTarget | null) => void) | null>(null);

function SwipeHost({ children, grow }: { children: ReactNode; grow: boolean }) {
  const [target, setTarget] = useState<SwipeTarget | null>(null);
  return (
    <SwipeHostContext.Provider value={setTarget}>
      <SubTabSwipe
        index={target?.index ?? 0}
        count={target?.count ?? 1}
        enabled={Boolean(target && target.count > 1)}
        dirty={target?.dirty ?? false}
        onEdge={target?.onEdge}
        onChange={(next) => target?.onChange(next)}
        grow={grow}
      >
        {children}
      </SubTabSwipe>
    </SwipeHostContext.Provider>
  );
}

/** Let an inner filter row (e.g. status chips) take over the module swipe, handing back at its ends. */
export function useAdminSwipe(target: { index: number; count: number; onChange: (next: number) => void; dirty?: boolean; onEdge?: (dir: -1 | 1) => boolean } | null): void {
  const register = useContext(SwipeHostContext);
  const latest = useRef(target);
  latest.current = target;
  const active = Boolean(target);
  const index = target?.index ?? 0;
  const count = target?.count ?? 0;
  const dirty = Boolean(target?.dirty);
  const hasEdge = Boolean(target?.onEdge);
  useEffect(() => {
    if (!register || !active) return;
    register({
      index,
      count,
      dirty,
      onChange: (next) => latest.current?.onChange(next),
      onEdge: hasEdge ? (dir) => latest.current?.onEdge?.(dir) ?? false : undefined,
    });
    return () => register(null);
  }, [register, active, index, count, dirty, hasEdge]);
}

export function AdminScreen({ title, subtitle, children, onRefresh, home = false, scroll = true, right }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onRefresh?: () => Promise<unknown> | void;
  home?: boolean;
  scroll?: boolean;
  right?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }, [onRefresh]);
  const header = (
    <LinearGradient colors={[...gradients.hero]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.bar, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.barRow}>
        {home ? (
          <View style={styles.barBadge}>
            <Ionicons name="shield-checkmark" size={14} color={colors.focus} />
            <AppText variant="label" style={styles.barBadgeText}>Admin mode</AppText>
          </View>
        ) : (
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={styles.barBack}>
            <Ionicons name="arrow-back" size={20} color={colors.white} />
          </Pressable>
        )}
        <View style={styles.flex} />
        {right}
        <Pressable onPress={toMemberApp} accessibilityRole="button" accessibilityLabel="Switch to the member app" style={styles.memberPill}>
          <Ionicons name="swap-horizontal" size={14} color={colors.heading} />
          <AppText variant="caption" style={styles.memberPillText}>Member app</AppText>
        </Pressable>
      </View>
      <AppText variant={home ? "display" : "headline"} tone="inverse" numberOfLines={2}>{title}</AppText>
      {subtitle ? <AppText variant="small" tone="inverseMuted">{subtitle}</AppText> : null}
    </LinearGradient>
  );
  if (!scroll) {
    return (
      <View style={styles.screen}>
        {header}
        <SwipeHost grow><View style={styles.flex}>{children}</View></SwipeHost>
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      {header}
      <SwipeHost grow>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.royalSteel} colors={[colors.royalSteel]} /> : undefined}
        >
          {children}
        </ScrollView>
      </SwipeHost>
    </View>
  );
}

/** Checks the admin capability for a screen; shows a calm explanation instead of the content when missing. */
/** Without a capability, any staff member may open the screen (their dashboard). */
export function AdminGate({ capability, children }: { capability?: AdminCapability; children: ReactNode }) {
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const access = useAdminMode((s) => s.access);
  const capabilities = useAdminMode((s) => s.capabilities);
  const [checking, setChecking] = useState(access !== "yes");
  useEffect(() => {
    if (access === "yes" && useAdminMode.getState().userId === userId) {
      // Show the screen straight away; check() reuses a fresh answer and asks again once it
      // is older than the recheck interval, so a changed role reaches this screen too.
      setChecking(false);
      void useAdminMode.getState().check(userId);
      return;
    }
    // "No" or "unknown": ask the database again (someone just made staff gets in straight away).
    setChecking(true);
    void useAdminMode.getState().check(userId, { force: access === "no" }).finally(() => setChecking(false));
  }, [access, userId]);
  if (checking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.royalSteel} />
      </View>
    );
  }
  if (!userId || access !== "yes" || (capability && !can(capabilities, capability))) {
    return (
      <View style={styles.denied}>
        <View style={styles.deniedIcon}><Ionicons name="lock-closed-outline" size={26} color={colors.royalSteel} /></View>
        <AppText variant="title" style={styles.centerText}>{access === "unknown" ? "Admin access could not be checked" : "Not part of your role"}</AppText>
        <AppText variant="small" tone="muted" style={styles.centerText}>
          {!userId ? "Sign in with your admin account first." : access === "unknown" ? "Check your connection and open this section again." : "Ask the owner to give your account this permission. Everything else in admin mode stays available."}
        </AppText>
        <Button label="Back to the member app" variant="secondary" onPress={toMemberApp} />
      </View>
    );
  }
  return <StepUpGate userId={userId}>{children}</StepUpGate>;
}

/**
 * Admin mode needs a step-up on top of the ordinary sign-in: the password (or a sign-in
 * in the last 10 minutes, tried silently first) unlocks it for 12 hours on this phone.
 * Accounts that sign in with Google are never asked for a password: the server confirms
 * them from their Google sign-in, so the silent try opens admin mode straight away.
 */
function StepUpGate({ userId, children }: { userId: string; children: ReactNode }) {
  const token = useStepUp((s) => s.tokenFor(userId));
  const loaded = useStepUp((s) => s.loaded);
  const google = useAuth((s) => signsInWithGoogle(s.session));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [silent, setSilent] = useState<"idle" | "trying" | "done">("idle");
  useEffect(() => { void useStepUp.getState().load(); }, []);
  // Each time the confirmation is missing (first open, expired, danger zone wants a fresh one), try once silently.
  useEffect(() => { if (token) setSilent("idle"); }, [token]);
  useEffect(() => {
    if (!loaded || token || silent !== "idle") return;
    setSilent("trying");
    // Just signed in, or signed in with Google? No password needed.
    void confirmStepUp()
      .then(() => setMessage(null), (error: unknown) => { if (google) setMessage(error instanceof Error ? error.message : "Admin mode could not be opened."); })
      .finally(() => setSilent("done"));
  }, [loaded, token, silent, google]);
  if (token) return <>{children}</>;
  if (!loaded || silent !== "done") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.royalSteel} />
      </View>
    );
  }
  const submit = async () => {
    if (!google && !password) return;
    setBusy(true);
    setMessage(null);
    try {
      await confirmStepUp(google ? undefined : password);
      haptic.success();
      setPassword("");
    } catch (error) {
      haptic.error();
      setMessage(error instanceof Error ? error.message : "Admin mode could not be opened.");
    } finally {
      setBusy(false);
    }
  };
  if (google) {
    return (
      <View style={styles.denied}>
        <View style={styles.deniedIcon}><Ionicons name="shield-checkmark-outline" size={26} color={colors.royalSteel} /></View>
        <AppText variant="title" style={styles.centerText}>Open admin mode</AppText>
        <AppText variant="small" tone="muted" style={styles.centerText}>
          You sign in with Google, so no password is needed. Admin mode stays open on this phone for 12 hours.
        </AppText>
        {message ? <AppText variant="small" tone="danger" style={styles.centerText}>{message}</AppText> : null}
        <Button label={busy ? "Opening..." : "Open admin mode"} onPress={() => void submit()} disabled={busy} />
        <Button label="Back to the member app" variant="ghost" onPress={toMemberApp} />
      </View>
    );
  }
  return (
    <View style={styles.denied}>
      <View style={styles.deniedIcon}><Ionicons name="shield-checkmark-outline" size={26} color={colors.royalSteel} /></View>
      <AppText variant="title" style={styles.centerText}>Confirm it's you</AppText>
      <AppText variant="small" tone="muted" style={styles.centerText}>
        Enter your password to open admin mode on this phone for 12 hours.
      </AppText>
      <View style={styles.stepUpField}>
        <TextField label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void submit()} error={message ?? undefined} />
      </View>
      <Button label={busy ? "Checking..." : "Open admin mode"} onPress={() => void submit()} disabled={busy || !password} />
      <Button label="Back to the member app" variant="ghost" onPress={toMemberApp} />
    </View>
  );
}

export function Section({ title, note, count, children, action }: { title: string; note?: string; count?: number; children: ReactNode; action?: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <View style={styles.flex}>
          <View style={styles.sectionTitleRow}>
            <AppText variant="label" tone="accent">{title}</AppText>
            {typeof count === "number" ? <Pill label={String(count)} tone={count ? "info" : "neutral"} /> : null}
          </View>
          {note ? <AppText variant="caption">{note}</AppText> : null}
        </View>
        {action}
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

export function Card({ children, style, tone }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: Tone }) {
  return <View style={[styles.card, tone ? { borderLeftWidth: 4, borderLeftColor: TONE[tone].fg } : null, style]}>{children}</View>;
}

export function Pill({ label, tone = "neutral", icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const t = TONE[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      {icon ? <Ionicons name={icon} size={12} color={t.fg} /> : null}
      <AppText variant="caption" style={{ color: t.fg, fontWeight: "800" }} numberOfLines={1}>{label}</AppText>
    </View>
  );
}

/** Dashboard tile: icon, label, a live count and a hint. */
export function Tile({ icon, label, hint, count, tone = "info", onPress, wide }: { icon: IconName; label: string; hint?: string; count?: number | null; tone?: Tone; onPress: () => void; wide?: boolean }) {
  const t = TONE[tone];
  return (
    <Pressable
      onPress={() => { haptic.select(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={`${label}${typeof count === "number" ? `, ${count} waiting` : ""}${hint ? `. ${hint}` : ""}`}
      style={({ pressed }) => [styles.tile, wide && styles.tileWide, pressed && styles.pressed]}
    >
      <View style={styles.tileTop}>
        <View style={[styles.tileIcon, { backgroundColor: t.bg }]}><Ionicons name={icon} size={20} color={t.fg} /></View>
        {typeof count === "number" && count > 0 ? <View style={styles.tileCount}><AppText variant="caption" style={styles.tileCountText}>{count > 99 ? "99+" : count}</AppText></View> : null}
      </View>
      <AppText variant="subtitle" numberOfLines={1}>{label}</AppText>
      {hint ? <AppText variant="caption" numberOfLines={2}>{hint}</AppText> : null}
    </Pressable>
  );
}

export function Segmented<T extends string>({ value, options, onChange, swipe = false, dirty = false, onEdge }: {
  value: T;
  options: Array<{ value: T; label: string; count?: number }>;
  onChange: (value: T) => void;
  /** The screen's main tabs: swiping the content left/right moves between them. */
  swipe?: boolean;
  /** Unsaved edits on the current tab: a swipe away asks first. */
  dirty?: boolean;
  onEdge?: (dir: -1 | 1) => boolean;
}) {
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  useAdminSwipe(swipe ? { index, count: options.length, dirty, onEdge, onChange: (next) => { const option = options[next]; if (option) onChange(option.value); } } : null);
  return (
    <View style={styles.segment} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => { haptic.select(); onChange(option.value); }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={[styles.segmentItem, selected && styles.segmentOn]}
          >
            <AppText variant="small" numberOfLines={1} style={[styles.segmentText, selected && styles.segmentTextOn]}>
              {option.label}{typeof option.count === "number" && option.count > 0 ? ` · ${option.count}` : ""}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Shown when unsaved text from an earlier visit was put back into a form. */
export function DraftRestored({ onDiscard }: { onDiscard: () => void }) {
  return (
    <View style={[styles.banner, { backgroundColor: TONE.info.bg }]} accessibilityLiveRegion="polite">
      <Ionicons name="document-text-outline" size={18} color={TONE.info.fg} />
      <AppText variant="small" style={[styles.flex, { color: TONE.info.fg }]}>Your unsaved changes were brought back.</AppText>
      <Pressable onPress={onDiscard} accessibilityRole="button" accessibilityLabel="Discard the unsaved changes" hitSlop={10} style={{ minHeight: touch.min, justifyContent: "center" }}>
        <AppText variant="small" style={{ color: TONE.info.fg, fontWeight: "700", textDecorationLine: "underline" }}>Discard</AppText>
      </Pressable>
    </View>
  );
}

export function Banner({ tone, text, onClose }: { tone: Tone; text: string; onClose?: () => void }) {
  const t = TONE[tone];
  return (
    <View style={[styles.banner, { backgroundColor: t.bg }]} accessibilityRole={tone === "danger" ? "alert" : undefined} accessibilityLiveRegion="polite">
      <Ionicons name={tone === "danger" ? "alert-circle" : tone === "success" ? "checkmark-circle" : "information-circle"} size={18} color={t.fg} />
      <AppText variant="small" style={[styles.flex, { color: t.fg }]}>{text}</AppText>
      {onClose ? (
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={8}><Ionicons name="close" size={16} color={t.fg} /></Pressable>
      ) : null}
    </View>
  );
}

export function ToggleRow({ label, note, value, onChange, disabled }: { label: string; note?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flex}>
        <AppText variant="body">{label}</AppText>
        {note ? <AppText variant="caption">{note}</AppText> : null}
      </View>
      <Switch value={value} disabled={disabled} onValueChange={(v) => { haptic.select(); onChange(v); }} trackColor={{ true: colors.cobalt, false: colors.hairline }} thumbColor={colors.white} accessibilityLabel={label} />
    </View>
  );
}

export function Meta({ children }: { children: ReactNode }) {
  return <AppText variant="caption" numberOfLines={2}>{children}</AppText>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <View style={styles.actions}>{children}</View>;
}

export function Empty({ icon = "checkmark-done-outline", title, note }: { icon?: IconName; title: string; note?: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={22} color={colors.success} />
      <View style={styles.flex}>
        <AppText variant="subtitle">{title}</AppText>
        {note ? <AppText variant="caption">{note}</AppText> : null}
      </View>
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.royalSteel} />
    </View>
  );
}

export function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Card tone="danger">
      <AppText variant="subtitle">Could not load</AppText>
      <AppText variant="small" tone="muted">{adminErrorText(error)}</AppText>
      <Actions><Button label="Try again" size="sm" variant="secondary" icon="refresh" onPress={onRetry} /></Actions>
    </Card>
  );
}

/**
 * A decision that needs a written reason (moderation, appeals, reviews). The reason
 * box opens only when an action is chosen, so lists stay short and tidy.
 */
export function ReasonAction({ label, placeholder, minLength = 5, maxLength = 1000, confirmLabel, variant = "secondary", icon, onSubmit }: {
  label: string;
  placeholder?: string;
  minLength?: number;
  maxLength?: number;
  confirmLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  icon?: IconName;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button label={label} size="sm" variant={variant} icon={icon} onPress={() => setOpen(true)} />;
  const short = reason.trim().length < minLength;
  return (
    <View style={styles.reason}>
      <TextField label={`${label}: reason`} hint={`At least ${minLength} characters. Kept in the audit record.`} value={reason} onChangeText={setReason} placeholder={placeholder} multiline maxLength={maxLength} error={error} />
      <Actions>
        <Button
          label={confirmLabel ?? label}
          size="sm"
          variant={variant === "secondary" ? "primary" : variant}
          loading={busy}
          disabled={short}
          onPress={() => {
            setBusy(true);
            setError(null);
            void onSubmit(reason.trim())
              .then(() => { setOpen(false); setReason(""); })
              .catch((e: unknown) => setError(adminErrorText(e)))
              .finally(() => setBusy(false));
          }}
        />
        <Button label="Cancel" size="sm" variant="ghost" onPress={() => { setOpen(false); setError(null); }} />
      </Actions>
    </View>
  );
}

export function when(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });
}

export const adminStyles = StyleSheet.create({
  gap: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  bold: { fontWeight: "700" },
  quote: { backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.md },
  pressedCard: { opacity: 0.88, transform: [{ scale: 0.99 }] },
});

const styles = StyleSheet.create({
  stepUpField: { alignSelf: "stretch" },
  roles: { gap: spacing.sm },
  role: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, padding: spacing.md, minHeight: touch.min, borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.surface },
  roleOn: { borderColor: colors.royalSteel, backgroundColor: colors.mist },
  roleText: { flex: 1, gap: 2 },
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bar: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.xs, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: touch.min, marginBottom: spacing.xs },
  barBack: { width: touch.min, height: touch.min, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" },
  barBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: "rgba(255,219,41,0.14)" },
  barBadgeText: { color: colors.focus },
  memberPill: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.surface },
  memberPillText: { color: colors.heading, fontWeight: "800" },
  content: { padding: spacing.lg, gap: spacing.xl },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xxl },
  centerText: { textAlign: "center" },
  denied: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xxl },
  deniedIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  section: { gap: spacing.sm },
  sectionHead: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  sectionBody: { gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.card },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  tile: { flexBasis: "47%", flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: 4, minHeight: 116, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.card },
  tileWide: { flexBasis: "100%" },
  tileTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: spacing.xs },
  tileIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  tileCount: { minWidth: 26, height: 26, paddingHorizontal: 6, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: colors.live },
  tileCountText: { color: colors.white, fontWeight: "800" },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  segment: { flexDirection: "row", backgroundColor: colors.mist, borderRadius: radius.pill, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, paddingHorizontal: spacing.sm },
  segmentOn: { backgroundColor: colors.navy },
  segmentText: { color: colors.heading, fontWeight: "700" },
  segmentTextOn: { color: colors.white },
  banner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: touch.min },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.xs },
  empty: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  loading: { padding: spacing.xl, alignItems: "center" },
  reason: { gap: spacing.sm, backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.md },
});

/** Pick one staff role. Each option says in plain words what that person will be able to do. */
export function RolePicker({ roles, value, onChange }: { roles: Array<{ id: string; name: string; description: string | null }>; value: string | null; onChange: (id: string) => void }) {
  return (
    <View style={styles.roles} accessibilityRole="radiogroup">
      {roles.map((role) => {
        const selected = role.id === value;
        return (
          <Pressable
            key={role.id}
            onPress={() => { haptic.select(); onChange(role.id); }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            style={[styles.role, selected && styles.roleOn]}
          >
            <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20} color={selected ? colors.royalSteel : colors.inkMuted} />
            <View style={styles.roleText}>
              <AppText variant="subtitle">{role.name}</AppText>
              {role.description ? <AppText variant="small" tone="muted">{role.description}</AppText> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
