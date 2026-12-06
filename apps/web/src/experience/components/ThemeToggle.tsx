import { Moon, Sun } from "lucide-react";
import { useColorMode } from "../../lib/theme";

export function ThemeToggle() {
  const [mode, setMode] = useColorMode();
  const next = mode === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      data-testid="theme-toggle"
      onClick={() => setMode(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
    >
      {mode === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
    </button>
  );
}
