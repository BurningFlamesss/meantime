import { useCallback, useEffect, useState } from "react";

/**
 * Colour mode for the web app.
 *
 * The light palette is generated at build time (light-theme.js) and switched by
 * `data-color-mode` on <html>. `data-theme` is not used because the ad pill
 * already carries its own `data-theme`.
 *
 * With no stored choice the page follows the system setting, including live
 * changes to it.
 */
export type ColorMode = "light" | "dark";

const STORAGE_KEY = "mt_color_mode";
/** Fired on window whenever the mode changes, by choice or by the system. */
export const COLOR_MODE_CHANGED_EVENT = "mt:color-mode";

/**
 * Inlined in <head> so the attribute is set before first paint. Without it a
 * light-mode visitor would see a dark flash on every full page load.
 */
export const COLOR_MODE_SCRIPT = `(function(){var d=document.documentElement,m;try{m=localStorage.getItem("${STORAGE_KEY}")}catch(e){}if(m!=="light"&&m!=="dark")m=window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";d.setAttribute("data-color-mode",m);d.style.colorScheme=m})();`;

function systemMode(): ColorMode {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function storedMode(): ColorMode | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

function currentMode(): ColorMode {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.getAttribute("data-color-mode") === "light" ? "light" : "dark";
}

function apply(mode: ColorMode) {
  const root = document.documentElement;
  root.setAttribute("data-color-mode", mode);
  root.style.colorScheme = mode;
  window.dispatchEvent(new Event(COLOR_MODE_CHANGED_EVENT));
}

/** The active colour mode and a setter that remembers the choice. */
export function useColorMode(): [ColorMode, (mode: ColorMode) => void] {
  // The server always renders dark; the real mode is read after mount.
  const [mode, setMode] = useState<ColorMode>("dark");

  useEffect(() => {
    setMode(currentMode());
    const sync = () => setMode(currentMode());
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    const followSystem = () => {
      if (!storedMode()) apply(systemMode());
    };
    window.addEventListener(COLOR_MODE_CHANGED_EVENT, sync);
    media?.addEventListener("change", followSystem);
    return () => {
      window.removeEventListener(COLOR_MODE_CHANGED_EVENT, sync);
      media?.removeEventListener("change", followSystem);
    };
  }, []);

  const choose = useCallback((next: ColorMode) => {
    try {
      // Picking the system's own mode clears the override, so the page keeps
      // following the system from then on.
      if (next === systemMode()) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage can be blocked; the choice still applies to this page.
    }
    apply(next);
  }, []);

  return [mode, choose];
}
