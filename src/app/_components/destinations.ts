// The shell's map: the apps and the system destinations every module shares.

export const apps = [
  {
    href: "/patterns",
    name: "Pattern Library",
    description: "Sewing, knitting & crochet patterns",
    iconSrc: "/icons/app-pattern-library.svg",
  },
  {
    href: "/projects",
    name: "Project Studio",
    description: "What you're making, and what's next",
    iconSrc: "/icons/app-project-studio.svg",
  },
];

export const systemDestinations = [
  { href: "/review", label: "Review imports", iconSrc: "/icons/review.svg" },
  { href: "/sources", label: "Sources", iconSrc: "/icons/sources.svg" },
  { href: "/export", label: "Data export", iconSrc: "/icons/export.svg" },
  { href: "/settings", label: "Settings & account", iconSrc: "/icons/account.svg" },
];
