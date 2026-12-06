import Link from "next/link";
import styles from "./AppIcon.module.css";

export type AppIconProps = { href: string; name: string; iconSrc: string };

/** A home-screen app: a rounded square icon with its name underneath, all one link. */
export function AppIcon({ href, name, iconSrc }: AppIconProps) {
  return (
    <Link href={href} className={styles.app}>
      {/* The name is visible underneath, so the icon itself is decorative. */}
      <span className={styles.tile}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={iconSrc} alt="" className={styles.icon} width={97} height={97} />
      </span>
      <span className={styles.name}>{name}</span>
    </Link>
  );
}

/** Left-aligned grid of apps that grows as apps are added; it never stretches to fill. */
export function AppGrid({ apps, label = "Apps" }: { apps: AppIconProps[]; label?: string }) {
  return (
    <nav aria-label={label}>
      <ul className={styles.grid}>
        {apps.map((app) => (
          <li key={app.href}>
            <AppIcon {...app} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
