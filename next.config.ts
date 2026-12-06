import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  transpilePackages: ["motion"],
  devIndicators: false,
  allowedDevOrigins: ["*.run.app", "*.asia-southeast1.run.app", "127.0.0.1", "localhost"],
};

export default nextConfig;
