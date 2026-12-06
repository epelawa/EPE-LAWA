import Link from "../../components/site-link";
import { segmentBody, splitQuote } from "../../lib/member-social";
import styles from "./forum.module.css";

/**
 * A forum message: a leading "> quote" becomes a quote card, @handles link to
 * member profiles and http(s) links open safely in a new tab. Everything else
 * is plain text (React escapes it), so no markup from a post is ever rendered.
 */
export default function PostBody({ body }: { body: string }) {
  const { quote, text } = splitQuote(body);
  return <span className={styles.bubbleBody}>
    {quote ? <span className={styles.quoteCard}>{quote}</span> : null}
    {segmentBody(text).map((segment, index) => segment.type === "mention"
      ? <Link key={index} className={styles.mention} href={`/members/${segment.value.slice(1).toLowerCase()}`}>{segment.value}</Link>
      : segment.type === "link"
        ? <a key={index} className="ui-text-link" href={segment.value} target="_blank" rel="noopener noreferrer nofollow ugc">{segment.value}</a>
        : <span key={index}>{segment.value}</span>)}
  </span>;
}
