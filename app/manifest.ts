import type { MetadataRoute } from "next";
import { appName, appShortName } from "../lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: appName(),
    short_name: appShortName(),
    lang: "de",
    start_url: "/",
    display: "standalone",
    background_color: "#f3e9d8",
    theme_color: "#0f4a48",
    icons: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }],
  };
}
