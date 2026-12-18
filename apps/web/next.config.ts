import type { NextConfig } from 'next';

const config: NextConfig = {
  allowedDevOrigins: ['192.168.1.8'],
  transpilePackages: ['@voxelia/world'],
};

export default config;
