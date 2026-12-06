import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import lightTheme from "./light-theme.js";

export default {
  // The light theme runs last so Tailwind's generated utilities get a light
  // counterpart too.
  plugins: [tailwindcss(), autoprefixer(), lightTheme()],
};
