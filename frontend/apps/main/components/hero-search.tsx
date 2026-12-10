"use client";

import type { FormEvent } from "react";
import { SearchIcon } from "./icons";
import { openSiteSearch } from "../lib/site-search-events";

/**
 * Homepage hero search. With JavaScript it opens the header search dialog in
 * place, query filled in; without it the form still works (GET /?open=search&q=…,
 * which site-search.tsx reads on load).
 */
export default function HeroSearch() {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get("q") ?? "").trim();
    openSiteSearch(query);
  }
  return (
    <form className="home-hero__search" action="/" method="get" role="search" aria-label="Search EPE LAWA" onSubmit={submit}>
      <input type="hidden" name="open" value="search" />
      <SearchIcon size={18} />
      <input type="search" name="q" placeholder="Search news, businesses and places" aria-label="Search news, businesses and places" maxLength={120} autoComplete="off" enterKeyHint="search" />
      <button type="submit">Search</button>
    </form>
  );
}
