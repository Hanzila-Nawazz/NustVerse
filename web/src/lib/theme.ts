export type Theme = "dark" | "light";
export const themeKey = "nustverse.theme";

/**
 * Runs in <head> before first paint: marks JS as available, applies the
 * stored theme (or the system preference on a first visit, dark otherwise)
 * and sends signed-in visitors from the landing page to their dashboard.
 */
export const themeBootScript = `(function(){try{var d=document.documentElement;d.classList.add("js");var t=localStorage.getItem("${themeKey}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}d.setAttribute("data-theme",t);if(location.pathname==="/"&&localStorage.getItem("nustverse.refresh"))location.replace("/dashboard")}catch(e){}})();`;

export function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate) root.classList.add("themeSwitching");
  root.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(themeKey, theme);
  } catch {
    // Storage unavailable: the choice lasts for this page only.
  }
  if (animate) window.setTimeout(() => root.classList.remove("themeSwitching"), 360);
}
