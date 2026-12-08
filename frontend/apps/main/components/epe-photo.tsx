import heroImages from "../lib/hero-images.json";
import { siteImageUrl } from "../lib/site-images";

type Variant = { src: string; width: number };
type Format = { small: Variant; medium?: Variant; large: Variant };
type Slide = { slug: string; alt: string; label: string; author: string; license: string; width: number; height: number; avif: Format; webp: Format; fallbackSrc: string };

const SLIDES = heroImages as unknown as readonly Slide[];

function srcSet(format: Format): string {
  const seen = new Set<number>();
  return [format.small, format.medium, format.large]
    .filter((variant): variant is Variant => Boolean(variant) && !seen.has((variant as Variant).width) && Boolean(seen.add((variant as Variant).width)))
    .map((variant) => `${siteImageUrl(variant.src)} ${variant.width}w`).join(", ");
}

export function epePhoto(slug: string): Slide | null {
  return SLIDES.find((slide) => slide.slug === slug) ?? null;
}

/**
 * One of the approved, credited Epe photographs (lib/hero-images.json, credited on /photo-credits),
 * served responsively. Below-the-fold by default: lazy and low priority.
 */
export default function EpePhoto({ slug, sizes, className, credit = true, eager = false }: { slug: string; sizes: string; className?: string; credit?: boolean; eager?: boolean }) {
  const slide = epePhoto(slug);
  if (!slide) return null;
  return (
    <figure className={`epe-photo ${className ?? ""}`}>
      <picture>
        <source type="image/avif" srcSet={srcSet(slide.avif)} sizes={sizes} />
        <img src={siteImageUrl(slide.fallbackSrc)} srcSet={srcSet(slide.webp)} sizes={sizes} alt={slide.alt} width={slide.width} height={slide.height} loading={eager ? "eager" : "lazy"} decoding="async" />
      </picture>
      {credit ? <figcaption className="epe-photo__credit">Photo: {slide.author} · {slide.license}</figcaption> : null}
    </figure>
  );
}
