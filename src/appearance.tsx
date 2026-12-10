import { useEffect, useState } from "react";

type Appearance = "system" | "light" | "dark";
const KEY = "lawyours.appearance";
function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch { return "system"; }
}
function applyAppearance(value: Appearance) {
  const dark = value === "dark" || (value === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}
export function initializeAppearance() {
  applyAppearance(readAppearance());
}
export function AppearanceControl() {
  const [value, setValue] = useState<Appearance>(readAppearance);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const refresh = () => applyAppearance(value);
    refresh();
    media.addEventListener("change", refresh);
    return () => media.removeEventListener("change", refresh);
  }, [value]);
  return (
    <label className="appearance-control" title="Application appearance">
      <span>Appearance</span>
      <select aria-label="Appearance" value={value} onChange={(event) => {
        const next = event.target.value as Appearance;
        try { localStorage.setItem(KEY, next); } catch { /* preference still applies for this session */ }
        applyAppearance(next);
        setValue(next);
      }}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
