import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Base URL: "/" in locale; anche su GitHub Pages, ora servito da https://mengadeck.mengaapp.eu/.
const base = process.env.VITE_BASE || "/";

export default defineConfig({
  base,
  // Data della versione: finisce nei dettagli tecnici di "Segnala un problema".
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16)) },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.png", "apple-touch-icon.png"],
      manifest: {
        name: "Menga Deck – Più di un deck, una storia",
        short_name: "Menga Deck",
        description:
          "Collezione, mazzi e simulazione di partite per Magic: The Gathering.",
        lang: "it",
        theme_color: "#0f1116",
        background_color: "#0f1116",
        display: "standalone",
        orientation: "portrait",
        start_url: base,
        scope: base,
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,webp,svg,woff2}"],
        // I file dello scanner (circa 11 MB) non si scaricano all'installazione:
        // si salvano la prima volta che si usa lo scanner (vedi sotto).
        // Illustrazioni dei temi di gilda: solo admin, non nel precache di tutti.
        globIgnores: ["ocr/**", "assets/{azorius,dimir,rakdos,gruul,selesnya,orzhov,izzet,golgari,boros,simic}-*.webp"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes("/ocr/"),
            handler: "CacheFirst",
            options: {
              cacheName: "ocr",
              expiration: { maxEntries: 10 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Statistiche del meta (public/meta/<formato>.json): l'indirizzo
            // cambia quando cambiano i dati, quindi la copia salvata va bene
            // finché c'è (serve anche offline).
            urlPattern: ({ url }) => /\/meta\/[a-z]+\.json$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "meta-details",
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Immagini delle carte Scryfall: cache di lunga durata.
            urlPattern: /^https:\/\/cards\.scryfall\.io\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "scryfall-images",
              expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Dati carte Scryfall: rete prima, poi cache di riserva.
            urlPattern: /^https:\/\/api\.scryfall\.com\/.*/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "scryfall-api",
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    dedupe: ["react", "react-dom", "react-router-dom"],
  },
  worker: {
    format: "es",
  },
  build: {
    rollupOptions: {
      output: {
        // Librerie in file separati: cambiano di rado, quindi dopo un
        // aggiornamento dell'app il telefono riscarica solo il codice nostro.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return "vendor-react";
          if (/[\\/]node_modules[\\/](@supabase|iceberg-js|tslib)[\\/]/.test(id)) return "vendor-supabase";
          return undefined;
        },
      },
    },
  },
});
