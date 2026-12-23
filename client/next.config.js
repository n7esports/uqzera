/** @type {import('next').NextConfig} */
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

module.exports = (phase) => ({
  reactStrictMode: true,
  poweredByHeader: false,
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://uqzera.vercel.app"),
  images: {
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion"],
  },
  distDir:
    process.env.UQZERA_BUILD_OUTPUT ||
    (phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next'),
  webpack(config, { isServer, webpack }) {
    if (!isServer) {
      config.resolve = config.resolve || {};
      config.resolve.fallback = {
        ...(config.resolve.fallback || {}),
        fs: false,
        path: false,
        crypto: false,
      };
      config.plugins.push(
        new webpack.DefinePlugin({
          "import.meta.url": "globalThis.location.href",
        }),
      );
    }
    return config;
  },
});
