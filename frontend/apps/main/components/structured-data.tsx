import { jsonLdScript } from "../lib/structured-data";

/**
 * Server-only JSON-LD emission. JSON-LD is a data block that browsers never run,
 * so it needs no script code and does not read the request (pages stay cacheable).
 */
export default function StructuredData({ data }: { data: object[] }) {
  if (!data.length) return null;
  return (
    <>
      {data.map((entry, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(entry) }}
        />
      ))}
    </>
  );
}
