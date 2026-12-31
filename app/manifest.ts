import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ohana",
    short_name: "Ohana",
    lang: "de",
    start_url: "/",
    display: "standalone",
    background_color: "#f3e9d8",
    theme_color: "#0f4a48",
    icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }],
  };
}
