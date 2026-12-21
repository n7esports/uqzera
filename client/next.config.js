/** @type {import('next').NextConfig} */
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

module.exports = (phase) => ({
  ...(process.env.CAPACITOR_BUILD === '1' ? { output: 'export' } : {}),
  images: {
    unoptimized: true,
  },
  distDir:
    process.env.UQZERA_BUILD_OUTPUT ||
    (phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next'),
  webpack(config, { isServer, webpack }) {
    if (!isServer) {
      config.plugins.push(
        new webpack.DefinePlugin({
          "import.meta.url": "globalThis.location.href",
        }),
      );
    }
    return config;
  },
});
