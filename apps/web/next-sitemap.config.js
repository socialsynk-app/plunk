/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: process.env.NEXT_PUBLIC_DASHBOARD_URI || 'https://emailmile.com',
  generateRobotsTxt: true,
};
