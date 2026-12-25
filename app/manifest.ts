import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Krikbuzz Live",
    short_name: "Krikbuzz",
    description: "Live T20 scores and the last scorecard offline",
    start_url: "/?panel=scorecard",
    id: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f0f5f3",
    theme_color: "#074540",
    icons: [
      { src: "/ball-192.png", sizes: "192x192", type: "image/png" },
      { src: "/ball-512.png", sizes: "512x512", type: "image/png" },
      { src: "/ball-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
