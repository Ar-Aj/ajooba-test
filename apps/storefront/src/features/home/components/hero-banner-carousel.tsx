'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import styles from './hero-banner-carousel.module.css';

export interface HeroBannerSlide {
  readonly id: string;
  readonly imageUrl: string;
  readonly alt: string;
  readonly ctaLabel: string;
  readonly href: string;
}

export const DEFAULT_HERO_BANNER_SLIDES: readonly HeroBannerSlide[] = [
  {
    id: 'impression-formal',
    imageUrl: '/banner/hero-1.jpg',
    alt: 'Ajooba Footwear — Made to Make an Impression, black patent leather lace-up formal shoe',
    ctaLabel: 'Shop Formal Shoes',
    href: '/products?subcategory=shoe',
  },
  {
    id: 'crafted-distinction',
    imageUrl: '/banner/hero-2.jpg',
    alt: 'Ajooba Footwear — Crafted for Distinction, black beaded cutwork loafer',
    ctaLabel: 'Shop Loafers',
    href: '/products?subcategory=loafers',
  },
  {
    id: 'royal-elegance',
    imageUrl: '/banner/hero-3.jpg',
    alt: 'Ajooba Footwear — A Touch of Royal Elegance, ivory gold embroidered wedding mojri',
    ctaLabel: 'Shop Mojris & Juttis',
    href: '/products?subcategory=mojri-jutti',
  },
  {
    id: 'built-distinction',
    imageUrl: '/banner/hero-4.jpg',
    alt: 'Ajooba Footwear — Built for Distinction, brown embossed suede leather boot',
    ctaLabel: 'Explore Collection',
    href: '/products',
  },
];

const AUTO_ADVANCE_MS = 5500;

export function HeroBannerCarousel({
  slides = DEFAULT_HERO_BANNER_SLIDES,
}: {
  slides?: readonly HeroBannerSlide[];
}) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ pointer: -1, startX: 0, scrollLeft: 0, moved: false });
  const total = slides.length;

  const scrollToSlide = useCallback(
    (index: number, immediate = false) => {
      const track = trackRef.current;
      if (!track || total === 0) return;
      const wrapped = ((index % total) + total) % total;
      const reduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollTo({
        left: wrapped * track.clientWidth,
        behavior: immediate || reduced ? 'instant' : 'smooth',
      });
      setActive(wrapped);
    },
    [total],
  );

  // Keep slide position aligned cleanly on resize or orientation change
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    let width = track.clientWidth;
    const observer = new ResizeObserver(() => {
      if (track.clientWidth === width) return;
      width = track.clientWidth;
      track.scrollTo({ left: active * width, behavior: 'instant' });
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [active]);

  // Auto-advance carousel when visible, unpaused, and reduced motion is not requested
  useEffect(() => {
    if (paused || interacting || total <= 1) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      if (document.hidden) return;
      scrollToSlide(active + 1);
    }, AUTO_ADVANCE_MS);

    return () => window.clearInterval(timer);
  }, [active, interacting, paused, scrollToSlide, total]);

  function handleScroll(track: HTMLDivElement) {
    if (track.clientWidth === 0 || dragState.current.pointer !== -1) return;
    const nextIndex = Math.round(track.scrollLeft / track.clientWidth);
    if (nextIndex >= 0 && nextIndex < total && nextIndex !== active) {
      setActive(nextIndex);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      scrollToSlide(active - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      scrollToSlide(active + 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      scrollToSlide(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      scrollToSlide(total - 1);
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    setInteracting(true);
    dragState.current = {
      pointer: event.pointerId,
      startX: event.clientX,
      scrollLeft: event.currentTarget.scrollLeft,
      moved: false,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = dragState.current;
    if (state.pointer !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    if (Math.abs(dx) > 8) {
      state.moved = true;
    }
    if (event.pointerType === 'mouse' && state.moved) {
      event.currentTarget.dataset.dragging = 'true';
      event.currentTarget.scrollLeft = state.scrollLeft - dx;
    }
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const state = dragState.current;
    if (state.pointer !== event.pointerId) return;
    const moved = state.moved;
    state.pointer = -1;
    delete event.currentTarget.dataset.dragging;
    setInteracting(false);

    if (moved && event.currentTarget.clientWidth > 0) {
      const snapped = Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth);
      scrollToSlide(snapped);
    }
  }

  if (total === 0) return null;
  const currentSlide = slides[active] ?? slides[0]!;

  return (
    <section
      className={styles.section}
      aria-roledescription="carousel"
      aria-label="Featured Ajooba Footwear Collections"
      onMouseEnter={() => setInteracting(true)}
      onMouseLeave={() => setInteracting(false)}
      onFocusCapture={() => setInteracting(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setInteracting(false);
        }
      }}
    >
      <div className={styles.frame}>
        <div
          ref={trackRef}
          className={styles.track}
          tabIndex={0}
          onScroll={(event) => handleScroll(event.currentTarget)}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDragStart={(event) => event.preventDefault()}
        >
          {slides.map((slide, index) => (
            <div
              key={slide.id}
              className={styles.slide}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${total}: ${slide.ctaLabel}`}
            >
              <Link
                href={slide.href}
                className={styles.slideLink}
                tabIndex={index === active ? 0 : -1}
                onClick={(event) => {
                  if (dragState.current.moved) {
                    event.preventDefault();
                  }
                }}
              >
                <img
                  src={slide.imageUrl}
                  alt={slide.alt}
                  width={1024}
                  height={576}
                  fetchPriority={index === 0 ? 'high' : 'auto'}
                  loading={index === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  draggable={false}
                  className={styles.slideImage}
                />
              </Link>
            </div>
          ))}
        </div>

        {total > 1 ? (
          <>
            <button
              type="button"
              className={`${styles.navButton} ${styles.navPrev}`}
              aria-label="Previous campaign slide"
              onClick={() => scrollToSlide(active - 1)}
            >
              <ChevronLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={`${styles.navButton} ${styles.navNext}`}
              aria-label="Next campaign slide"
              onClick={() => scrollToSlide(active + 1)}
            >
              <ChevronRight className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </>
        ) : null}

        <div className={styles.bottomBar}>
          <div className={styles.controlsGroup}>
            <span className={styles.counter} aria-live="polite">
              {String(active + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
            </span>
            <div className={styles.dots} role="tablist" aria-label="Choose campaign banner">
              {slides.map((slide, index) => (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={index === active}
                  aria-current={index === active ? 'true' : undefined}
                  aria-label={`Slide ${index + 1}: ${slide.ctaLabel}`}
                  className={styles.dot}
                  onClick={() => scrollToSlide(index)}
                />
              ))}
            </div>
            {total > 1 ? (
              <button
                type="button"
                className={styles.pauseButton}
                aria-label={paused ? 'Resume banner rotation' : 'Pause banner rotation'}
                onClick={() => setPaused((value) => !value)}
              >
                {paused ? (
                  <Play className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Pause className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>

          <Link href={currentSlide.href} className={styles.ctaPill}>
            <span>{currentSlide.ctaLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
