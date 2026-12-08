import Link from "./site-link";
import type { ReactNode } from "react";
import { PageFrame, PageIntro } from "./design-system";
import InfoToc from "./info-toc";

/** One template for every information page: header, sticky "On this page" + related pages, readable prose. */
export default function InformationPage({ title, description, children, kicker = "Information" }: { title: string; description: string; children: ReactNode; kicker?: string }) {
  return <PageFrame><PageIntro kicker={kicker} title={title} description={description}/><div className="info-layout"><aside className="info-aside"><div className="info-aside__sticky"><InfoToc targetId="info-content" /><p className="info-aside__title">Useful to know</p><nav aria-label="Information pages"><Link href="/about">About EPE LAWA</Link><Link href="/editorial-policy">Editorial policy</Link><Link href="/corrections">Corrections</Link><Link href="/guidelines">Community guidelines</Link><Link href="/privacy">Privacy notice</Link><Link href="/terms">Terms of use</Link><Link href="/contact">Contact availability</Link></nav></div></aside><article className="info-content" id="info-content"><div className="ui-prose">{children}</div></article></div></PageFrame>;
}
