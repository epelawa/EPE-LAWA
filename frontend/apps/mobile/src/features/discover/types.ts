/** Discover data shapes — every field maps to a real column on the website's
 * public views (`published_businesses`, `published_people`, `people_offices`,
 * `people_sources`, `business_categories`). No marketplace: the website has no
 * marketplace backend yet, so none is faked here. */

export type BusinessListItem = {
  id: string;
  slug: string;
  name: string;
  category_slug: string;
  category_label: string;
  description: string | null;
  area: string | null;
  address: string | null;
  is_verified: boolean;
  logo_key: string | null;
  published_at: string | null;
};

export type BusinessCategory = {
  slug: string;
  label: string;
};

export type BusinessDetail = BusinessListItem & {
  landmark: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  website: string | null;
  hours?: unknown;
};

export type PersonListItem = {
  id: string;
  slug: string;
  full_name: string;
  preferred_name: string | null;
  community: string | null;
  is_verified: boolean;
  portrait_key: string | null;
  portrait_alt: string | null;
};

export type PersonOffice = {
  id: string;
  title: string;
  institution: string | null;
  term_start: string | null;
  term_end: string | null;
  is_current: boolean | null;
};

export type PersonSource = {
  id: string;
  kind: string;
  citation: string;
  url: string | null;
};

export type PersonDetail = PersonListItem & {
  community_note: string | null;
  biography: string | null;
  is_deceased: boolean;
  portrait_credit: string | null;
  offices: PersonOffice[];
  sources: PersonSource[];
};
