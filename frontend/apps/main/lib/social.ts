/** EPE LAWA's official social accounts: one list for the footer and the About page. */
export type SocialLink = { id: "facebook" | "youtube"; name: string; handle: string; href: string; label: string; path: string; blurb: string };

export const SOCIAL_LINKS: ReadonlyArray<SocialLink> = [
  {
    id: "facebook",
    name: "Facebook",
    handle: "EPE LAWA",
    href: "https://www.facebook.com/people/EPE-LAWA/100092630340226/",
    label: "EPE LAWA on Facebook (opens in a new tab)",
    path: "M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.5 1.6-1.5h1.7V3.9c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3V10H7.5v3h2.6v8h3.4Z",
    blurb: "Daily updates, community notices and conversations from across Epe Division.",
  },
  {
    id: "youtube",
    name: "YouTube",
    handle: "@EPE_LAWA",
    href: "https://www.youtube.com/@EPE_LAWA",
    label: "EPE LAWA on YouTube (opens in a new tab)",
    path: "M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2 12a28 28 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28 28 0 0 0 22 12a28 28 0 0 0-.4-4.8ZM10 15.4V8.6l5.8 3.4L10 15.4Z",
    blurb: "Videos, interviews, events and stories from Epe, in sound and picture.",
  },
];
