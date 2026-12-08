"use client";

import { useEffect, useState } from "react";

type Entry = { id: string; text: string };

function slug(text: string, used: Set<string>): string {
  const base = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "section";
  let id = base;
  for (let n = 2; used.has(id) || document.getElementById(id); n += 1) id = `${base}-${n}`;
  used.add(id);
  return id;
}

/**
 * "On this page" list for long information pages, built from the article's h2s after
 * hydration (the pages stay plain server-rendered prose). Hidden when a page has fewer than 3.
 */
export default function InfoToc({ targetId }: { targetId: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const root = document.getElementById(targetId);
    if (!root) return;
    const used = new Set<string>();
    const headings = [...root.querySelectorAll<HTMLHeadingElement>("h2")];
    const list = headings.map((heading) => {
      if (!heading.id) heading.id = slug(heading.textContent ?? "", used);
      return { id: heading.id, text: (heading.textContent ?? "").trim() };
    }).filter((entry) => entry.text);
    setEntries(list);
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((records) => {
      const visible = records.filter((record) => record.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActive(visible.target.id);
    }, { rootMargin: "-120px 0px -65% 0px" });
    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [targetId]);
  if (entries.length < 3) return null;
  return (
    <nav className="info-toc" aria-label="On this page">
      <p className="info-toc__title">On this page</p>
      <ol>{entries.map((entry) => <li key={entry.id}><a href={`#${entry.id}`} aria-current={active === entry.id ? "location" : undefined}>{entry.text}</a></li>)}</ol>
    </nav>
  );
}
