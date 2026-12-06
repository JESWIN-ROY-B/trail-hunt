import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        forest: "#173F35",
        sage: "#A8B99A",
        cream: "#F5F1E6",
        moss: "#64765A",
        bark: "#76634F",
        clay: "#B87355",
      },
      fontFamily: {
        display: ["Georgia", "'Times New Roman'", "serif"],
        sans: ["Arial", "Helvetica", "sans-serif"],
      },
      boxShadow: { journal: "0 22px 60px rgba(23, 63, 53, .13)" },
    },
  },
  plugins: [],
};

export default config;
