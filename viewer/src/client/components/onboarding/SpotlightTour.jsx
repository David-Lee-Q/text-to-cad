import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./spotlight-tour.css";

const EST_TIP_H = 170;

function getStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function markSeen(key) {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // Ignore storage failures; the in-memory flag still prevents repeats this session.
  }
}

function isVisible(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function findVisibleTarget(selector) {
  if (!selector) {
    return null;
  }
  const elements = document.querySelectorAll(selector);
  for (const el of elements) {
    if (isVisible(el)) {
      return el;
    }
  }
  return null;
}

export default function SpotlightTour({ storageKey, steps, labels = {}, enabled = true, waitFor = "" }) {
  const ariaLabel = labels.aria || "Onboarding guide";
  const skipLabel = labels.skip || "Skip";
  const nextLabel = labels.next || "Next";
  const doneLabel = labels.done || "Get started";

  const [active, setActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [settling, setSettling] = useState(false);
  const [tipHeight, setTipHeight] = useState(EST_TIP_H);
  const markedRef = useRef(false);
  const stepIndexRef = useRef(0);
  const stepsRef = useRef(steps);
  const tipRef = useRef(null);
  stepsRef.current = steps;

  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!el) {
      return;
    }
    const height = el.offsetHeight;
    if (height > 0 && Math.abs(height - tipHeight) > 4) {
      setTipHeight(height);
    }
  }, [active, stepIndex, tipHeight]);

  const finish = useCallback(() => {
    if (!markedRef.current) {
      markedRef.current = true;
      markSeen(storageKey);
    }
    setActive(false);
    setRect(null);
  }, [storageKey]);

  const measure = useCallback((index) => {
    const el = findVisibleTarget(stepsRef.current[index]?.target ?? "");
    if (el) {
      const targetRect = el.getBoundingClientRect();
      setRect({
        top: targetRect.top,
        left: targetRect.left,
        width: targetRect.width,
        height: targetRect.height
      });
      return true;
    }
    return false;
  }, []);

  const advance = useCallback((nextIndex) => {
    if (nextIndex >= stepsRef.current.length) {
      finish();
      return;
    }
    if (!measure(nextIndex)) {
      stepIndexRef.current = nextIndex;
      setStepIndex(nextIndex);
      window.setTimeout(() => advance(nextIndex + 1), 120);
      return;
    }
    stepIndexRef.current = nextIndex;
    setStepIndex(nextIndex);
    document.querySelector(stepsRef.current[nextIndex]?.target ?? "")?.scrollIntoView({ block: "center", behavior: "smooth" });
    setSettling(true);
    window.setTimeout(() => {
      measure(nextIndex);
      setSettling(false);
    }, 420);
  }, [finish, measure]);

  useEffect(() => {
    if (!enabled || getStored(storageKey) === "1") {
      return undefined;
    }
    let cancelled = false;
    let retry = 0;
    const tryStart = () => {
      if (cancelled) {
        return;
      }
      const ready = waitFor
        ? Boolean(findVisibleTarget(waitFor))
        : stepsRef.current.some((step) => findVisibleTarget(step.target));
      if (ready) {
        setActive(true);
        advance(0);
        return;
      }
      if (retry++ < 30) {
        window.setTimeout(tryStart, 400);
      }
    };
    const timer = window.setTimeout(tryStart, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [storageKey, advance, enabled, waitFor]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    let raf = 0;
    const onMove = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => measure(stepIndexRef.current));
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [active, measure]);

  if (!enabled || !active || !rect) {
    return null;
  }

  const step = steps[stepIndex];
  if (!step) {
    return null;
  }
  const isLast = stepIndex === steps.length - 1;
  const pad = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const tooltipWidth = Math.min(340, vw - 24);
  const margin = 12;
  const gap = 10;
  const tooltipHeight = tipHeight;
  const targetBox = {
    top: rect.top - pad,
    left: rect.left - pad,
    bottom: rect.top + rect.height + pad,
    right: rect.left + rect.width + pad
  };
  const clampX = (x) => Math.min(Math.max(margin, x), Math.max(margin, vw - tooltipWidth - margin));
  const clampY = (y) => Math.min(Math.max(margin, y), Math.max(margin, vh - tooltipHeight - margin));
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const candidates = [
    { top: rect.top + rect.height + pad + gap, left: clampX(centerX - tooltipWidth / 2) },
    { top: rect.top - pad - gap - tooltipHeight, left: clampX(centerX - tooltipWidth / 2) },
    { top: clampY(centerY - tooltipHeight / 2), left: targetBox.right + gap },
    { top: clampY(centerY - tooltipHeight / 2), left: targetBox.left - gap - tooltipWidth }
  ];
  const fits = (position) =>
    position.top >= margin
    && position.left >= margin
    && position.top + tooltipHeight <= vh - margin
    && position.left + tooltipWidth <= vw - margin;
  const overlapsTarget = (position) =>
    position.left < targetBox.right
    && position.left + tooltipWidth > targetBox.left
    && position.top < targetBox.bottom
    && position.top + tooltipHeight > targetBox.top;
  const first = candidates[0] ?? { top: rect.top + rect.height + pad + gap, left: margin };
  const position = candidates.find((candidate) => fits(candidate) && !overlapsTarget(candidate)) ?? {
    top: clampY(first.top),
    left: clampX(first.left)
  };

  return (
    <div
      className="tour-root"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={() => advance(stepIndex + 1)}
    >
      <div
        className="tour-spotlight"
        style={{
          top: rect.top - pad,
          left: rect.left - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2
        }}
      />
      <div
        ref={tipRef}
        className={`tour-tooltip ${settling ? "tour-tooltip-dim" : ""}`}
        style={{ top: position.top, left: position.left, width: tooltipWidth }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="tour-counter">
          {stepIndex + 1} / {steps.length}
        </div>
        <p className="tour-title">{step.title}</p>
        <p className="tour-desc">{step.description}</p>
        <div className="tour-actions">
          <button type="button" className="tour-btn tour-btn-ghost" onClick={finish}>
            {skipLabel}
          </button>
          <button type="button" className="tour-btn tour-btn-primary" onClick={() => advance(stepIndex + 1)}>
            {isLast ? doneLabel : nextLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
