import type { MiniAbout, MiniAboutResponse } from "#server/types/apis/mini";
import { siteConfig } from "~~/site.config";

export default defineEventHandler(() => {
  const profileName = siteConfig.pages.links.profile.siteName;
  const author = profileName.includes("/") ? profileName.slice(profileName.lastIndexOf("/") + 1).trim() : siteConfig.site.ownerName;

  const data: MiniAbout = {
    siteName: siteConfig.site.name,
    author: author || siteConfig.site.ownerName,
    siteUrl: siteConfig.site.url,
    email: siteConfig.pages.aboutLinks.email.replace(/^mailto:/i, ""),
    description: siteConfig.seo.description,
  };

  return { success: true, data } satisfies MiniAboutResponse;
});
