"use client";

import { useEffect } from "react";

/**
 * Adds .isVisible to every [data-reveal] element as it scrolls into view.
 * Children of a [data-reveal-group] get a stagger index. Elements added
 * later (client data, route changes) are picked up by a MutationObserver.
 */
export function ScrollReveal() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new WeakSet<Element>();
    const show = (element: Element) => element.classList.add("isVisible");
    const io = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        show(entry.target);
        io?.unobserve(entry.target);
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }) : null;

    function scan(root: ParentNode) {
      root.querySelectorAll("[data-reveal]").forEach((element) => {
        if (seen.has(element)) return;
        seen.add(element);
        const group = element.parentElement?.closest("[data-reveal-group]");
        if (group && element.parentElement === group) {
          const index = [...group.children].filter((child) => child.hasAttribute("data-reveal")).indexOf(element);
          (element as HTMLElement).style.setProperty("--reveal-i", String(Math.min(index, 8)));
        }
        if (reduced || !io) show(element);
        else io.observe(element);
      });
    }

    scan(document);
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.hasAttribute("data-reveal")) scan(node.parentElement ?? document);
          else scan(node);
        });
      }
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    return () => {
      mutations.disconnect();
      io?.disconnect();
    };
  }, []);
  return null;
}
