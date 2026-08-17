/**
 * The app is entirely client-side — no server routes, no database — so it
 * exports to plain static files and can be hosted anywhere, GitHub Pages
 * included.
 *
 * Pages serves a project repo from a subpath (/revision), which would break
 * every asset URL. basePath fixes that, but only in the Pages build: locally
 * `npm run dev` stays on http://localhost:3000 with no prefix.
 */
const isPages = process.env.GITHUB_PAGES === "true";
const repo = "/revision";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  basePath: isPages ? repo : "",
  assetPrefix: isPages ? `${repo}/` : "",
  // Pages has no image optimizer behind it.
  images: { unoptimized: true },
  // Emits each route as a folder with index.html, which is what static hosts
  // resolve correctly on a hard refresh.
  trailingSlash: true,
  reactStrictMode: true,
};

export default nextConfig;
