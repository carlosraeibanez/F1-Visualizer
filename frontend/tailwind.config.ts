import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        pit: {
          bg: "#090B10",
          surface: "#11151E",
          elevated: "#181E2B",
          border: "#232B3B",
          red: "#E10600",
          redHover: "#FF1E17",
          muted: "#8B95A7",
        },
      },
    },
  },
  plugins: [],
};

export default config;
