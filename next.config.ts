import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server (.next/standalone) for the Docker image, with only the packages it uses.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // The Evaluation page and the model choice on the start screen read the saved results on the server; ship them with the build.
  outputFileTracingIncludes: {
    "/evaluation": ["./eval/results/*.json", "./eval/cases/*.json", "./eval/human-ratings.json"],
    "/settings": ["./eval/results/*.json", "./eval/cases/*.json", "./eval/human-ratings.json"],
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
