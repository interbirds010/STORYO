import tailwindcss from "@tailwindcss/vite";
export default defineNuxtConfig({
  compatibilityDate: "2026-10-16",
  devtools: { enabled: false },
  css: ["~/assets/css/main.css"],
  vite: { plugins: [tailwindcss()] },
  app: {
    head: {
      title: "STORYO · 이야기 작업실",
      htmlAttrs: { lang: "ko" },
      meta: [
        { name: "viewport", content: "width=device-width, initial-scale=1" },
      ],
    },
  },
  nitro: {
    preset: "node-server",
    externals: { external: ["mariadb", "sharp"] },
  },
  typescript: { strict: false },
  telemetry: false,
});
