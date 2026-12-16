import type { Metadata } from "next";
import { publicDb } from "../../lib/supabase-public";
import { RadioIcon } from "../../components/icons";
import { PageFrame, PageIntro, SectionHeading, Notice, EmptyPanel } from "../../components/design-system";
import { pageMetadata } from "../../lib/metadata";
import { publicMediaUrl } from "../../lib/media";
import styles from "./broadcasters.module.css";

// Same public content for every visitor: rebuild at most every 5 minutes, CDN serves the rest.
export const revalidate = 300;

type Broadcaster = {
  id: string;
  name: string;
  role: string;
  photo_key: string | null;
  photo_alt: string | null;
  highlights: string | null;
  sort_order: number;
  published_at: string | null;
};

export const metadata: Metadata = pageMetadata({
  title: "Broadcasters",
  description: "Meet the voices of EPE LAWA Radio: presenters, producers and the people behind the programmes.",
  path: "/broadcasters",
});

export default async function BroadcastersPage() {
  let broadcasters: Broadcaster[] = [];
  let failed = false;
  try {
    const supabase = publicDb();
    const result = await supabase
      .from("published_broadcasters")
      .select("id,name,role,photo_key,photo_alt,highlights,sort_order,published_at")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .limit(200);
    if (result.error) {
      failed = true;
      console.error("broadcasters public read failed", { code: result.error.code });
    } else {
      broadcasters = (result.data ?? []) as Broadcaster[];
    }
  } catch {
    failed = true;
  }

  return (
    <PageFrame className="ui-stack">
      <PageIntro kicker="Radio & Live"
        title="Broadcasters"
        description="The voices of EPE LAWA Radio: presenters, producers and the people behind the programmes you hear every week."
        meta={<span>Published roster · Maintained by the radio team</span>}
      />
      {failed ? (
        <Notice tone="danger" role="alert">The roster could not be loaded. Please try again shortly.</Notice>
      ) : broadcasters.length === 0 ? (
        <EmptyPanel
          icon={<RadioIcon size={26} />}
          title="No broadcasters published yet"
          description="The on-air roster is being prepared. Profiles appear here as soon as the team publishes them."
        />
      ) : (
        <section className="ui-stack" aria-labelledby="roster-heading">
          <SectionHeading
            title="On air at EPE LAWA"
            description="Every profile is published by staff. Names, roles and highlights come straight from the radio desk."
            id="roster-heading"
          />
          <ul className={styles.roster}>
            {broadcasters.map((person) => {
              const photo = publicMediaUrl(person.photo_key);
              return (
                <li key={person.id} className={styles.card}>
                  {photo ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      className={styles.photo}
                      src={photo}
                      alt={person.photo_alt ?? `Portrait of ${person.name}`}
                      width={320}
                      height={320}
                      loading="lazy"
                    />
                  ) : (
                    <span className={styles.initials} aria-hidden="true">
                      {person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("")}
                    </span>
                  )}
                  <div className={styles.body}>
                    <h3>{person.name}</h3>
                    <p className={styles.role}>{person.role}</p>
                    {person.highlights ? <p className={styles.highlights}>{person.highlights}</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </PageFrame>
  );
}
