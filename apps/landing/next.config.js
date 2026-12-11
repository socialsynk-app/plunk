/** @type {import('next').NextConfig} */
module.exports = {
  transpilePackages: ['@plunk/ui'],
  output: 'standalone', // Optimized for Docker
  async redirects() {
    return [
      {source: '/aws-ses', destination: '/vs/amazon-ses', permanent: true},
      {source: '/discord', destination: 'https://discord.gg/sAPURyakc4', permanent: false},
    ];
  },
};
