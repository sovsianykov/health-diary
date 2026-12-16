import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Health Diary",
    short_name: "Health Diary",
    description: "Личный дневник самочувствия и наблюдений",
    lang: "ru",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f3f7f6",
    theme_color: "#00695c",
    icons: [
      { src: "/diary-192.png", sizes: "192x192", type: "image/png" },
      { src: "/diary-512.png", sizes: "512x512", type: "image/png" },
      { src: "/diary-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
