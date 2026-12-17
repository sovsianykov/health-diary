import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // URL возврата Google содержит одноразовый код и состояние OAuth.
  logging: { incomingRequests: { ignore: [/\/api\/auth\/callback\//] } },
  // В мобильных тестах значок Dev Tools может перекрывать нижнюю навигацию.
  ...(process.env.HEALTH_DIARY_E2E === "1" ? { devIndicators: false as const } : {}),
  async headers() {
    return [{
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-store" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Content-Security-Policy", value: "default-src 'self'" },
      ],
    }];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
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
