import type {BaseLayoutProps} from 'fumadocs-ui/layouts/shared';

export const REPO_URL = 'https://github.com/socialsynk-app/plunk';
export const WEBSITE_URL = 'https://emailmile.com';
export const DISCORD_URL = 'https://emailmile.com/discord';

export function baseOptions(): BaseLayoutProps {
  return {
    themeSwitch: {enabled: false},
    githubUrl: REPO_URL,
  };
}
