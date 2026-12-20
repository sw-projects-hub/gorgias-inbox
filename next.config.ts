import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  serverExternalPackages: ["postgres"],
  // Default bottom-left covers the settings icon in the app rail.
  devIndicators: { position: "bottom-right" },
};

export default nextConfig;
