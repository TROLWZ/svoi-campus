import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "СВОИ. — Твоё место. Твои люди.",
    short_name: "СВОИ.",
    lang: "ru",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#101012",
    theme_color: "#101012",
    icons: [192, 512].map((size) => ({
      src: "/icon-" + size + ".png",
      type: "image/png",
      sizes: size + "x" + size,
    })),
  };
}
