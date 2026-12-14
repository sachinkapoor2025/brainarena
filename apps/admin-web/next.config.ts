import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  transpilePackages: [
    "@brainarena/shared-types",
    "@brainarena/shared-validation",
    "@brainarena/ui-tokens",
  ],
};

export default nextConfig;
