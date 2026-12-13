"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Explanation } from "@/lib/explain";
import styles from "./FocusMode.module.css";

const storageKey = "nustverse:focus-mode";
const changed = "nustverse:focus-mode-changed";
const gap = 44;
const margin = 12;
// A finger that moves further than this is scrolling, not tapping.
const tapSlop = 10;
const usable = "a, button, input, select, textarea, summary, label, [role=button], [role=tab], [role=switch], [role=option]";
const typing = "input, textarea, select";

/** The first text on a phone. The one for a mouse is in lib/explain, under focus.toggle. */
const touchHelp: Explanation = {
  title: "Focus mode is on",
  body: "Tap anything to read what it does. Tap it a second time to use it. Scrolling works as usual.",
};

function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  return () => window.removeEventListener(changed, notify);
}

function isOn() {
  try {
    return sessionStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

function turn(on: boolean) {
  try {
    if (on) sessionStorage.setItem(storageKey, "1");
    else sessionStorage.removeItem(storageKey);
  } catch {
    return; // Storage is blocked, so the mode cannot be remembered.
  }
  window.dispatchEvent(new Event(changed));
}

/** The element to explain: the closest one with text of its own, so a plain value falls back to its card. */
function explained(node: EventTarget | null) {
  if (!(node instanceof Element)) return null;
  // A field's label explains the field.
  const control = node.closest("label")?.control;
  return (control?.closest("[data-explain]") ?? node.closest("[data-explain]")) as HTMLElement | null;
}

/** The element's box. A wrapper without a box of its own (display: contents) takes the box of what it holds. */
function boxOf(element: HTMLElement) {
  if (element.getClientRects().length) return element.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getClientRects().length ? range.getBoundingClientRect() : undefined;
}

type Point = { x: number; y: number };
type Target = { element: HTMLElement; point?: Point; hint?: boolean };

function inside(element: Element | null | undefined, { x, y }: Point) {
  const box = element?.getBoundingClientRect();
  return Boolean(box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
}

/** Top bar button for focus mode, and the bubble it draws while it is on. */
export function FocusMode() {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className={styles.toggle} data-explain={on ? "focus.toggle" : undefined}
        aria-pressed={on} aria-label="Focus mode" title={on ? undefined : "Focus mode: explains what you point at"}
        onClick={() => turn(!on)}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
      </button>
      {on ? <Overlay button={button} /> : null}
    </>
  );
}

function Overlay({ button }: { button: React.RefObject<HTMLButtonElement | null> }) {
  const [texts, setTexts] = useState<Record<string, Explanation>>();
  const [target, setTarget] = useState<Target>();
  const [touch, setTouch] = useState(() => matchMedia("(hover: none)").matches);
  const current = useRef<Target>(undefined);
  const panel = useRef<HTMLDivElement>(null);
  const off = useRef<HTMLButtonElement>(null);
  useEffect(() => { current.current = target; }, [target]);

  useEffect(() => {
    let live = true;
    void import("@/lib/explain").then((module) => {
      if (!live) return;
      setTexts(module.explanations);
      // Start with the button, so the first bubble says how the mode works.
      if (button.current?.getClientRects().length) setTarget({ element: button.current });
    });
    return () => { live = false; };
  }, [button]);

  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    let byTouch = matchMedia("(hover: none)").matches;
    let start: Point | undefined;
    const setInput = (isTouch: boolean) => { byTouch = isTouch; setTouch(isTouch); };
    function point(node: EventTarget | null, at?: Point) {
      const element = explained(node);
      clearTimeout(leaving);
      // A short wait, so crossing a gap between two cards does not flicker.
      if (!element) leaving = setTimeout(() => setTarget(undefined), 200);
      else setTarget((previous) => previous?.element === element ? previous : { element, point: at });
    }
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === "touch") return; // Handled as a tap below.
      setInput(false);
      point(event.target, { x: event.clientX, y: event.clientY });
    };
    const onFocus = (event: FocusEvent) => {
      if (!byTouch && event.target instanceof Element && event.target.matches(":focus-visible")) point(event.target);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") setInput(false);
      // An open panel takes Escape first.
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) turn(false);
    };
    // A finger cannot point without pressing, so the first tap explains and the second one uses the element.
    const onTouchStart = (event: TouchEvent) => {
      const [finger] = event.touches;
      start = event.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : undefined;
    };
    const onTouchMove = (event: TouchEvent) => {
      const [finger] = event.touches;
      if (start && Math.hypot(finger.clientX - start.x, finger.clientY - start.y) > tapSlop) start = undefined;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const at = start;
      start = undefined;
      const node = event.target;
      if (!at || !event.cancelable || !(node instanceof Element) || button.current?.contains(node)) return;
      setInput(true);
      const stop = () => { event.preventDefault(); event.stopPropagation(); };
      // Below an open dialog the panel gets no events of its own, so its place decides.
      if (current.current && inside(panel.current, at)) {
        stop();
        if (inside(off.current, at)) turn(false);
        else setTarget(undefined);
        return;
      }
      const element = explained(node);
      const again = element === current.current?.element;
      const field = document.activeElement?.matches(typing) && element?.contains(document.activeElement);
      // Without popovers the panel cannot be drawn above a dialog, so there the dialog just works.
      const covered = !HTMLElement.prototype.showPopover && node.closest("dialog[open]");
      if (!element || again || field || covered) { setTarget(undefined); return; }
      stop();
      setTarget({ element, point: at, hint: Boolean(node.closest(usable)) });
    };
    // With a mouse or a keyboard nothing here stops an event: links, buttons and forms keep working.
    document.addEventListener("pointerover", onPointer, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    document.addEventListener("touchmove", onTouchMove, { capture: true, passive: true });
    document.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(leaving);
      document.removeEventListener("pointerover", onPointer, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("touchstart", onTouchStart, true);
      document.removeEventListener("touchmove", onTouchMove, true);
      document.removeEventListener("touchend", onTouchEnd, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [button]);

  const key = target?.element.dataset.explain;
  const text = touch && target?.element === button.current ? touchHelp : key ? texts?.[key] : undefined;
  if (!target || !text) return null;
  return touch
    ? <Panel ref={panel} off={off} target={target} text={text} onGone={() => setTarget(undefined)} />
    : <Bubble target={target} text={text} onGone={() => setTarget(undefined)} />;
}

/** On a touch screen: the same ring, with the text in a panel at the edge of the screen that is further from the element. */
function Panel({ ref, off, target, text, onGone }: {
  ref: React.RefObject<HTMLDivElement | null>; off: React.RefObject<HTMLButtonElement | null>;
  target: Target; text: Explanation; onGone: () => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const gone = useRef(onGone);
  useEffect(() => { gone.current = onGone; }, [onGone]);

  useLayoutEffect(() => {
    const node = layer.current;
    const { element, point } = target;
    function place() {
      const box = element.isConnected ? boxOf(element) : undefined;
      // Scrolled away or removed: the text would explain something that is no longer there.
      if (!box || box.bottom < 0 || box.top > window.innerHeight) { gone.current(); return; }
      Object.assign(ring.current!.style, {
        left: `${box.left - 4}px`, top: `${box.top - 4}px`, width: `${box.width + 8}px`, height: `${box.height + 8}px`,
      });
    }
    node?.showPopover?.();
    const box = boxOf(element);
    const sheet = ref.current;
    if (sheet && box) {
      // Of a large card only the part under the finger matters.
      const from = point && box.height > window.innerHeight * 0.4 ? { top: point.y, bottom: point.y } : box;
      const coveredAt = (edge: "top" | "bottom") => {
        sheet.dataset.edge = edge;
        // Not getBoundingClientRect: the panel is still growing into place.
        const { offsetTop: top, offsetHeight: height } = sheet;
        return Math.min(from.bottom, top + height) - Math.max(from.top, top);
      };
      const above = coveredAt("top");
      const below = coveredAt("bottom");
      if (below > 0 && above < below) sheet.dataset.edge = "top";
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    const timer = setInterval(place, 250);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      clearInterval(timer);
      if (node?.isConnected) node.hidePopover?.();
    };
  }, [ref, target]);

  return (
    <div ref={layer} className={styles.layer} popover="manual">
      <div ref={ring} className={styles.ring} />
      <div ref={ref} className={styles.panel}>
        <div role="status">
          <p className={styles.title}>{text.title}</p>
          <p className={styles.body}>{text.body}</p>
        </div>
        <div className={styles.panelFoot}>
          <span>{target.hint ? "Tap it again to use it." : ""}</span>
          <button ref={off} type="button" className={styles.off} onClick={() => turn(false)}>Turn off</button>
        </div>
      </div>
    </div>
  );
}

/** With a mouse or a keyboard: highlight ring, a trail of dots and the bubble. None of it takes clicks. */
function Bubble({ target, text, onGone }: { target: Target; text: Explanation; onGone: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  const gone = useRef(onGone);
  useEffect(() => { gone.current = onGone; }, [onGone]);

  const place = useCallback(() => {
    const { element, point } = target;
    if (!ring.current || !bubble.current) return;
    const box = element.isConnected ? boxOf(element) : undefined;
    if (!box) { gone.current(); return; }
    Object.assign(ring.current.style, {
      left: `${box.left - 4}px`, top: `${box.top - 4}px`, width: `${box.width + 8}px`, height: `${box.height + 8}px`,
    });
    const width = bubble.current.offsetWidth;
    const height = bubble.current.offsetHeight;
    const right = document.documentElement.clientWidth - margin;
    const bottom = window.innerHeight - margin;
    // A large card would push the bubble far from the pointer, so there it starts at the pointer.
    const large = point && (box.height > 160 || box.width > innerWidth * 0.6);
    const from = large ? { left: point.x, right: point.x, top: point.y, bottom: point.y } : box;
    let left: number, top: number, start: Point, end: Point;
    const middle = { x: (from.left + from.right) / 2, y: (from.top + from.bottom) / 2 };
    const clampLeft = (value: number) => Math.max(margin, Math.min(value, right - width));
    const clampTop = (value: number) => Math.max(margin, Math.min(value, bottom - height));
    if (from.bottom + gap + height <= bottom || from.top - gap - height >= margin) {
      const below = from.bottom + gap + height <= bottom;
      left = clampLeft(middle.x - width * 0.3);
      top = below ? from.bottom + gap : from.top - gap - height;
      const x = Math.max(left + 24, Math.min(middle.x, left + width - 24));
      start = { x: middle.x, y: below ? from.bottom + 4 : from.top - 4 };
      end = { x, y: below ? top : top + height };
    } else {
      const after = from.right + gap + width <= right;
      left = after ? from.right + gap : clampLeft(from.left - gap - width);
      top = clampTop(middle.y - height / 2);
      start = { x: after ? from.right + 4 : from.left - 4, y: middle.y };
      end = { x: after ? left : left + width, y: Math.max(top + 20, Math.min(middle.y, top + height - 20)) };
    }
    Object.assign(bubble.current.style, { left: `${left}px`, top: `${top}px`, visibility: "visible" });
    dots.current.forEach((dot, index) => {
      const share = (index + 0.6) / 3;
      dot?.style.setProperty("left", `${start.x + (end.x - start.x) * share}px`);
      dot?.style.setProperty("top", `${start.y + (end.y - start.y) * share}px`);
    });
  }, [target]);

  useLayoutEffect(() => {
    // A popover is drawn above open panels. Opening it again puts it above one that opened later.
    const node = layer.current;
    node?.showPopover?.();
    place();
    return () => { if (node?.isConnected) node.hidePopover?.(); };
  }, [place]);

  useEffect(() => {
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    // Catches the element moving or leaving when the page changes under a still pointer.
    const timer = setInterval(place, 250);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      clearInterval(timer);
    };
  }, [place]);

  return (
    <div ref={layer} className={styles.layer} popover="manual">
      <div ref={ring} className={styles.ring} />
      {[0, 1, 2].map((index) => <span key={index} className={styles.dot} data-size={index}
        ref={(node) => { dots.current[index] = node; }} />)}
      <div ref={bubble} className={styles.bubble} role="status">
        <p className={styles.title}>{text.title}</p>
        <p className={styles.body}>{text.body}</p>
      </div>
    </div>
  );
}
