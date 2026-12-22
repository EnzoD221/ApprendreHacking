import type { NextConfig } from 'next';

/**
 * Le navigateur ne parle qu'au serveur Next (127.0.0.1:3000) ; /api/* est relayé
 * côté serveur vers l'API Fastify (127.0.0.1:4000 en local, http://api:4000 dans Docker).
 */
const apiUrl = process.env['MJH_API_URL'] ?? 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: 'standalone',
  transpilePackages: ['@mjh/shared'],
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default nextConfig;
