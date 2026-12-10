"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

export interface HeroStat {
  value: string;
  label: string;
}

export interface HeroSlide {
  id: string;
  eyebrow: string;
  titleLines: [string, string, string];
  description: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  image: string;
  imageAlt: string;
  stats: HeroStat[];
}

const DEFAULT_SLIDES: HeroSlide[] = [
  {
    id: "signature-style",
    eyebrow: "New Season",
    titleLines: ["Find clothes", "that match", "your style"],
    description:
      "Browse through our diverse range of meticulously crafted garments, designed to bring out your individuality and cater to your sense of style.",
    ctaLabel: "Shop Now",
    ctaHref: "/products",
    image:
      "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?w=1200&auto=format&fit=crop&q=80",
    imageAlt: "Find clothes that match your style",
    stats: [
      { value: "200+", label: "International Brands" },
      { value: "2,000+", label: "High-Quality Products" },
      { value: "30,000+", label: "Happy Customers" },
    ],
  },
  {
    id: "new-arrivals",
    eyebrow: "Autumn / Winter",
    titleLines: ["Minimalist", "essentials", "redefined"],
    description:
      "Timeless silhouettes crafted in breathable cotton, structured wool, and heavyweight denim built for effortless everyday layering.",
    ctaLabel: "Explore Arrivals",
    ctaHref: "/products?tag=new",
    secondaryCtaLabel: "Browse All",
    secondaryCtaHref: "/products",
    image:
      "https://images.unsplash.com/photo-1483985988355-763728e1935b?w=1200&auto=format&fit=crop&q=80",
    imageAlt: "Minimalist essentials new arrivals collection",
    stats: [
      { value: "45+", label: "New Arrivals" },
      { value: "100%", label: "Natural Fabrics" },
      { value: "24h", label: "Express Dispatch" },
    ],
  },
  {
    id: "seasonal-sale",
    eyebrow: "Limited Offer",
    titleLines: ["Elevate your", "everyday", "wardrobe"],
    description:
      "Discover bold cuts, tailored outerwear, and statement pieces selected to take you from casual mornings to late-night outings.",
    ctaLabel: "Shop On Sale",
    ctaHref: "/products?tag=sale",
    secondaryCtaLabel: "Featured Brands",
    secondaryCtaHref: "/products?tag=featured",
    image:
      "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=900&auto=format&fit=crop&q=80",
    imageAlt: "Seasonal sale statement outerwear and fashion pieces",
    stats: [
      { value: "40%", label: "Seasonal Savings" },
      { value: "Free", label: "Shipping Over $80" },
      { value: "30 Days", label: "Easy Returns" },
    ],
  },
];

const AUTOPLAY_MS = 6000;
const SWIPE_THRESHOLD_PX = 40;

export function Hero({ slides = DEFAULT_SLIDES }: { slides?: HeroSlide[] }) {
  const safeSlides = slides.length > 0 ? slides : DEFAULT_SLIDES;
  const total = safeSlides.length;

  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const currentIndex = activeIndex % total;

  const goTo = useCallback(
    (index: number) => {
      setActiveIndex(((index % total) + total) % total);
    },
    [total],
  );

  const goNext = useCallback(() => {
    setActiveIndex((prev) => (prev + 1) % total);
  }, [total]);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  useEffect(() => {
    if (total <= 1 || isPaused || isInteracting) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motionQuery.matches) return;

    const timer = window.setInterval(goNext, AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [total, isPaused, isInteracting, goNext]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (total <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    }
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    if (touchStartX.current === null || total <= 1) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = touchStartX.current - endX;
    touchStartX.current = null;

    if (Math.abs(delta) >= SWIPE_THRESHOLD_PX) {
      if (delta > 0) {
        goNext();
      } else {
        goPrev();
      }
    }
  };

  return (
    <section
      role="region"
      aria-roledescription="carousel"
      aria-label="Colecciones destacadas"
      className="relative overflow-hidden"
      style={{ backgroundColor: "var(--bg-soft)" }}
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => setIsInteracting(false)}
      onFocus={() => setIsInteracting(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsInteracting(false);
        }
      }}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Track */}
      <div className="overflow-hidden">
        <div
          className="flex transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ transform: `translateX(-${currentIndex * 100}%)` }}
        >
          {safeSlides.map((slide, index) => {
            const isActive = index === currentIndex;
            const HeadingTag = index === 0 ? "h1" : "h2";

            return (
              <div
                key={slide.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${index + 1} de ${total}: ${slide.titleLines.join(" ")}`}
                aria-hidden={!isActive}
                className="w-full shrink-0"
              >
                <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-8 px-4 pb-6 pt-8 sm:px-6 md:grid-cols-2 md:gap-10 md:pb-6 md:pt-10 lg:px-8">
                  {/* Left */}
                  <div className="flex flex-col justify-center pt-1 md:pt-4">
                    <span
                      className="mb-3 inline-flex w-fit items-center rounded-full border px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]"
                      style={{
                        borderColor: "var(--border)",
                        color: "var(--ink-soft)",
                      }}
                    >
                      {slide.eyebrow}
                    </span>

                    <HeadingTag className="font-integral text-[38px] sm:text-[48px] md:text-[52px] lg:text-[60px]">
                      {slide.titleLines[0]}
                      <br />
                      {slide.titleLines[1]}
                      <br />
                      {slide.titleLines[2]}
                    </HeadingTag>

                    <p className="mt-5 max-w-md text-[14px] leading-relaxed text-[color:var(--ink-soft)] md:text-[15px]">
                      {slide.description}
                    </p>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      <Link
                        href={slide.ctaHref}
                        tabIndex={isActive ? undefined : -1}
                        className="btn-primary"
                      >
                        {slide.ctaLabel}
                      </Link>
                      {slide.secondaryCtaLabel && slide.secondaryCtaHref ? (
                        <Link
                          href={slide.secondaryCtaHref}
                          tabIndex={isActive ? undefined : -1}
                          className="btn-outline"
                        >
                          {slide.secondaryCtaLabel}
                        </Link>
                      ) : null}
                    </div>

                    {/* Stats */}
                    <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 lg:flex-nowrap lg:gap-x-7">
                      {slide.stats.map((stat, statIndex) => (
                        <div key={stat.label} className="contents">
                          {statIndex > 0 ? (
                            <div
                              className="hidden h-12 w-px shrink-0 sm:block"
                              style={{ backgroundColor: "var(--border)" }}
                            />
                          ) : null}
                          <Stat value={stat.value} label={stat.label} />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right — image */}
                  <div className="relative flex items-end justify-center md:justify-end">
                    <div className="relative h-[340px] w-full overflow-hidden rounded-[28px] sm:h-[420px] md:h-[480px]">
                      <Image
                        src={slide.image}
                        alt={slide.imageAlt}
                        fill
                        priority={index === 0}
                        sizes="(max-width: 768px) 100vw, 50vw"
                        className="object-cover object-top"
                      />
                      {/* Decorative star/asterisk */}
                      <Star className="pointer-events-none absolute right-5 top-5 h-14 w-14 md:h-20 md:w-20" />
                      <Star className="pointer-events-none absolute bottom-16 left-5 h-9 w-9 md:h-14 md:w-14" />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Carousel controls */}
      {total > 1 ? (
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 pb-6 pt-1 sm:px-6 md:pb-8 lg:px-8">
          <div className="flex items-center gap-4">
            <span
              className="font-mono text-xs tracking-widest text-[color:var(--ink-soft)]"
              aria-live="polite"
            >
              {String(currentIndex + 1).padStart(2, "0")} /{" "}
              {String(total).padStart(2, "0")}
            </span>

            <div className="flex items-center gap-2" role="tablist" aria-label="Seleccionar slide">
              {safeSlides.map((slide, index) => {
                const isActive = index === currentIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Ir al slide ${index + 1}: ${slide.eyebrow}`}
                    onClick={() => goTo(index)}
                    className="h-2.5 rounded-full transition-all duration-300"
                    style={{
                      width: isActive ? "2rem" : "0.625rem",
                      backgroundColor: isActive
                        ? "var(--ink)"
                        : "var(--ink-faded)",
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={isPaused ? "Reanudar carrusel" : "Pausar carrusel"}
              aria-pressed={isPaused}
              onClick={() => setIsPaused((prev) => !prev)}
              className="flex h-10 w-10 items-center justify-center rounded-full border transition-colors hover:bg-[color:var(--bg)]"
              style={{ borderColor: "var(--border)" }}
            >
              {isPaused ? (
                <Play className="h-4 w-4" strokeWidth={2} />
              ) : (
                <Pause className="h-4 w-4" strokeWidth={2} />
              )}
            </button>
            <button
              type="button"
              aria-label="Slide anterior"
              onClick={goPrev}
              className="flex h-10 w-10 items-center justify-center rounded-full border transition-colors hover:bg-[color:var(--bg)]"
              style={{ borderColor: "var(--border)" }}
            >
              <ChevronLeft className="h-5 w-5" strokeWidth={2} />
            </button>
            <button
              type="button"
              aria-label="Siguiente slide"
              onClick={goNext}
              className="flex h-10 w-10 items-center justify-center rounded-full border transition-colors hover:bg-[color:var(--bg)]"
              style={{ borderColor: "var(--border)" }}
            >
              <ChevronRight className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0">
      <p className="whitespace-nowrap text-[24px] font-bold leading-none md:text-[30px] lg:text-[34px]">
        {value}
      </p>
      <p className="mt-1 text-[12px] text-[color:var(--ink-soft)] md:text-[13px]">
        {label}
      </p>
    </div>
  );
}

function Star({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden
    >
      <path
        d="M50 0L60 40L100 50L60 60L50 100L40 60L0 50L40 40L50 0Z"
        fill="var(--ink)"
      />
    </svg>
  );
}
