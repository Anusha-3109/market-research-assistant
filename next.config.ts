import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The Evaluation page reads the saved results on the server; ship them with the build.
  outputFileTracingIncludes: {
    "/evaluation": ["./eval/results/*.json", "./eval/cases/*.json", "./eval/human-ratings.json"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
