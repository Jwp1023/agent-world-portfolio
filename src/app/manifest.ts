import type { MetadataRoute } from "next";

/** Lets Agent World be added to the iPhone Home Screen and open like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Agent World",
    short_name: "Agent World",
    description: "Your personal command center of Claude agents.",
    start_url: "/",
    display: "standalone",
    background_color: "#040e1c",
    theme_color: "#040e1c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
