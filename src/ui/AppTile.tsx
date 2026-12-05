import Link from "next/link";
import styles from "./AppTile.module.css";

type AppTileProps = {
  href: string;
  name: string;
  description: string;
  iconSrc: string;
};

/** An application in the launcher. */
export function AppTile({ href, name, description, iconSrc }: AppTileProps) {
  return (
    <Link href={href} className={styles.tile}>
      <span className={styles.icon} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={iconSrc} width={32} height={32} alt="" />
      </span>
      <span className={styles.text}>
        <span className={styles.name}>{name}</span>
        <span className={styles.description}>{description}</span>
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/arrow-action.svg" width={18} height={18} alt="" />
    </Link>
  );
}
