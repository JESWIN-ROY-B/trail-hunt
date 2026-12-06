import type { Config } from "tailwindcss";
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: { extend: { colors: { forest: "#173F35", sage: "#A8B99A", cream: "#F5F1E6", moss: "#667C66", bark: "#604A38", clay: "#A96342", muted: "#68756C" }, boxShadow: { journal: "0 20px 60px rgba(22, 51, 40, .12)" }, fontFamily: { display: ["Georgia", "serif"] } } },
  plugins: [],
} satisfies Config;
