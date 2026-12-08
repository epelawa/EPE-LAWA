"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { preconnect, preload } from "react-dom";
import heroImages from "../lib/hero-images.json";
import { afterFirstInteraction } from "../lib/first-interaction";
import { siteImageOrigin, siteImageUrl } from "../lib/site-images";

type ImageVariant = { src: string; width: number };
/** `medium` is optional: it lets a phone (about 412px at 1.75x) take a 960px file instead of 1280px. */
type ImageFormat = { small: ImageVariant; medium?: ImageVariant; large: ImageVariant };
export type HeroSlide = {
  slug: string;
  alt: string;
  label: string;
  author: string;
  license: string;
  source: string;
  licenseUrl: string;
  width: number;
  height: number;
  avif: ImageFormat;
  webp: ImageFormat;
  fallbackSrc: string;
};

/** Approved local Epe photographs; only the visible image and a small nearby window are requested. */
export const HERO_SLIDES = heroImages as unknown as readonly HeroSlide[];
const MAX_HERO_SLIDES = 60;
const INITIAL_SLIDE = 0;
/** Points every variant at R2 when NEXT_PUBLIC_SITE_IMAGES_FROM_R2 is on (see lib/site-images.ts). */
function hostedFormat(format: ImageFormat): ImageFormat {
  const host = (variant: ImageVariant): ImageVariant => ({ ...variant, src: siteImageUrl(variant.src) });
  return { small: host(format.small), ...(format.medium ? { medium: host(format.medium) } : {}), large: host(format.large) };
}
const slides = HERO_SLIDES.slice(0, MAX_HERO_SLIDES).map((slide) => ({ ...slide, avif: hostedFormat(slide.avif), webp: hostedFormat(slide.webp), fallbackSrc: siteImageUrl(slide.fallbackSrc) }));
const IMAGE_ORIGIN = siteImageOrigin();
/** Full width on phones; the photo takes the right half of the split hero from 961px. */
const IMAGE_SIZES = "(min-width: 961px) 52vw, 100vw";
const ROTATION_DELAY_MS = 7200;

type NetworkConnection = EventTarget & { saveData?: boolean; effectiveType?: string };
function getNetworkConnection(): NetworkConnection | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { connection?: NetworkConnection }).connection;
}
function isConstrainedConnection() {
  const connection = getNetworkConnection();
  return Boolean(connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g");
}
function uniqueVariants(format: ImageFormat): ImageVariant[] {
  const bySource = new Map<string, ImageVariant>();
  for (const variant of [format.small, format.medium, format.large]) if (variant) bySource.set(variant.src, variant);
  return [...bySource.values()].sort((a, b) => a.width - b.width);
}
function responsiveSrcSet(format: ImageFormat) {
  return uniqueVariants(format).map((variant) => `${variant.src} ${variant.width}w`).join(", ");
}
/** Mirrors the browser's srcset choice for sizes="100vw": the smallest variant covering the viewport's device width. */
function variantForViewport(format: ImageFormat) {
  const needed = window.innerWidth * (window.devicePixelRatio || 1);
  const variants = uniqueVariants(format);
  return variants.find((variant) => variant.width >= needed) ?? variants[variants.length - 1];
}

export default function HeroCarousel({ children }: { children: ReactNode }) {
  const [index, setIndex] = useState(Math.min(INITIAL_SLIDE, Math.max(0, slides.length - 1)));
  const photoRef = useRef<HTMLImageElement>(null);
  const [loadedIndex, setLoadedIndex] = useState(-1);
  const [activeCurrentSrc, setActiveCurrentSrc] = useState("");
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  // The photo only starts rotating (and the next photos are only fetched) once the visitor
  // scrolls, taps or types, so the first view is complete and still as soon as it paints.
  const [armed, setArmed] = useState(false);

  useEffect(() => afterFirstInteraction(() => setArmed(true)), []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setReducedMotion(query.matches);
    syncPreference();
    query.addEventListener("change", syncPreference);
    return () => query.removeEventListener("change", syncPreference);
  }, []);

  useEffect(() => {
    const syncVisibility = () => setPageVisible(!document.hidden);
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    const image = photoRef.current;
    if (!image?.complete || image.naturalWidth === 0) return;
    setActiveCurrentSrc(image.currentSrc || image.src);
    setLoadedIndex(index);
  }, [index]);

  useEffect(() => {
    if (!armed || loadedIndex !== index || !activeCurrentSrc || slides.length < 2 || focused || hovered || !pageVisible || reducedMotion || isConstrainedConnection()) return;
    const timeout = window.setTimeout(() => {
      setActiveCurrentSrc("");
      setLoadedIndex(-1);
      setIndex((current) => (current + 1) % slides.length);
    }, ROTATION_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [armed, loadedIndex, index, activeCurrentSrc, focused, hovered, pageVisible, reducedMotion]);

  useEffect(() => {
    if (!armed || loadedIndex !== index || !activeCurrentSrc || slides.length < 2 || focused || hovered || !pageVisible || reducedMotion || isConstrainedConnection()) return;
    const connection = getNetworkConnection();
    const count = Math.min(slides.length - 1, connection?.effectiveType === "3g" ? 1 : 2);
    // Only the format is taken from the current slide; the width follows the viewport, because some
    // slides exist only at 640px and copying their width would prefetch the wrong file for the next one.
    const formatName = /\.avif(?:\?.*)?$/i.test(activeCurrentSrc) ? "avif" : "webp";
    for (let offset = 1; offset <= count; offset += 1) {
      const nextSlide = slides[(index + offset) % slides.length];
      const image = new window.Image();
      image.decoding = "async";
      image.fetchPriority = "low";
      image.src = variantForViewport(nextSlide[formatName]).src;
    }
  }, [armed, loadedIndex, index, activeCurrentSrc, focused, hovered, pageVisible, reducedMotion]);

  if (!slides.length) return null;
  const slide = slides[index] ?? slides[0];
  // The first photo is the page's Largest Contentful Paint. A <head> preload with the same
  // srcset/sizes lets the browser start it with the document instead of after the header markup
  // and stylesheets (PageSpeed "LCP request discovery"). Browsers without AVIF skip it by type.
  const first = slides[INITIAL_SLIDE];
  if (first && IMAGE_ORIGIN) preconnect(IMAGE_ORIGIN);
  if (first) preload(first.avif.large.src, { as: "image", type: "image/avif", imageSrcSet: responsiveSrcSet(first.avif), imageSizes: IMAGE_SIZES, fetchPriority: "high" });
  return (
    <>
      <div className="home-hero__visual" onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
        <figure
          className="home-hero__media"
          role="group"
          aria-roledescription="carousel"
          aria-label="Photographs of Epe"
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
          onPointerLeave={(event) => { if (event.pointerType === "mouse") setHovered(false); }}
        >
      <div className="home-hero__carousel-stage" role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${slides.length}`}>
        {/* Keyed with the image: replacing the whole <picture> keeps the outgoing <img> inside its
            <picture> parent, so the browser does not re-select (and download) its WebP fallback. */}
        <picture key={slide.slug}>
          <source type="image/avif" srcSet={responsiveSrcSet(slide.avif)} sizes={IMAGE_SIZES} />
          <img
            key={slide.slug}
            ref={photoRef}
            className="home-hero__photo"
            src={slide.fallbackSrc}
            srcSet={responsiveSrcSet(slide.webp)}
            sizes={IMAGE_SIZES}
            alt={slide.alt}
            width={slide.width}
            height={slide.height}
            fetchPriority={index === INITIAL_SLIDE ? "high" : "auto"}
            loading="eager"
            decoding="async"
            onLoad={(event) => {
              setActiveCurrentSrc(event.currentTarget.currentSrc || event.currentTarget.src);
              setLoadedIndex(index);
            }}
          />
        </picture>
      </div>
        </figure>
        {children}
      </div>
    </>
  );
}
