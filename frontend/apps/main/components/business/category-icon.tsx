import { BedIcon, BriefcaseIcon, CarIcon, ChurchIcon, ForkIcon, GradCapIcon, HeartPulseIcon, LeafIcon, ScissorsIcon, StoreIcon, WrenchIcon } from "./business-icons";

/** Keyword → icon, checked against the category slug and label. Unknown categories get the market stall. */
const RULES: Array<[RegExp, (props: { size?: number }) => React.ReactElement]> = [
  [/hotel|lodg|guest|stay|accommod/, BedIcon],
  [/food|drink|restaurant|eat|cater|bakery|bar/, ForkIcon],
  [/fashion|tailor|salon|beauty|hair|barb/, ScissorsIcon],
  [/health|pharm|clinic|hospital|medic/, HeartPulseIcon],
  [/educat|school|tutor|lesson|train/, GradCapIcon],
  [/transport|logistic|car|taxi|bus|ride|auto/, CarIcon],
  [/trade|repair|build|mechanic|electric|plumb|craft/, WrenchIcon],
  [/service|professional|finance|bank|legal|consult/, BriefcaseIcon],
  [/church|mosque|faith|relig/, ChurchIcon],
  [/farm|agric|garden/, LeafIcon],
  [/market|shop|store|retail/, StoreIcon],
];

export default function CategoryIcon({ slug, label, size = 18 }: { slug: string; label?: string; size?: number }) {
  const key = `${slug} ${label ?? ""}`.toLowerCase();
  const Icon = RULES.find(([pattern]) => pattern.test(key))?.[1] ?? StoreIcon;
  return <Icon size={size} />;
}
