import type { NextConfig } from 'next'
export default { output: 'export', images: { unoptimized: true }, devIndicators: false, reactStrictMode: false, agentRules: false, experimental: { agentUpgrade: false }, allowedDevOrigins: ['localhost:4000', 'localhost'] } satisfies NextConfig
