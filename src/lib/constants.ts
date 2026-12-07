import type { IconName } from "@/components/ui/Icon";
import type { StatusKey, Tone } from "./types";

export const UI_STORE = "indexpilot.ui.v1";
export const DAY = 864e5;

/** Status key -> [label, colour] */
export const STATUS: Record<StatusKey, [string, Tone]> = {
  indexed: ["Indexed", "green"],
  notIndexed: ["Not Indexed", "orange"],
  crawled: ["Crawled – Currently Not Indexed", "orange"],
  discovered: ["Discovered – Currently Not Indexed", "blue"],
  excluded: ["Excluded", "orange"],
  error: ["Error", "red"],
  unknown: ["Not inspected yet", ""],
};
export const STATUS_KEYS = Object.keys(STATUS) as StatusKey[];

export const PLATFORMS = ["WordPress", "Next.js", "React", "Laravel", "Static HTML", "Other"];

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Main",
    items: [
      { href: "/overview", label: "Overview", icon: "layout-dashboard" },
      { href: "/websites", label: "Websites", icon: "globe" },
      { href: "/urls", label: "URL Explorer", icon: "link" },
    ],
  },
  {
    label: "Google Indexing Manager",
    items: [
      { href: "/indexing", label: "Overview", icon: "activity" },
      { href: "/indexing/import", label: "Bulk URL Import", icon: "upload" },
      { href: "/indexing/sitemaps", label: "Sitemap Manager", icon: "map" },
      { href: "/indexing/inspection", label: "URL Inspection", icon: "search-check" },
      { href: "/indexing/queue", label: "Processing Queue", icon: "layers" },
      { href: "/indexing/history", label: "Indexing History", icon: "history" },
      { href: "/indexing/issues", label: "SEO Issues", icon: "shield-check" },
    ],
  },
  {
    label: "Management",
    items: [
      { href: "/integrations", label: "Integrations", icon: "plug" },
      { href: "/settings", label: "Settings", icon: "settings" },
    ],
  },
];

export const SEVERITY_TONE: Record<string, Tone> = {
  critical: "red",
  warning: "orange",
  info: "blue",
};

export const SCAN_TYPES = ["Full scan", "URL inspection", "SEO audit", "Sitemap fetch"];
