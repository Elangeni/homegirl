import type { Reward } from "@/lib/projects/rewards";
import styles from "./shop.module.css";

/**
 * A reward's picture: the uploaded image, else the image link, else a plain tile with
 * the title. Never a stock or generated picture.
 */
export function RewardImage({ reward }: { reward: Reward }) {
  const src = reward.imagePath
    ? `/projects/shop/image/${reward.id}?v=${encodeURIComponent(reward.imagePath.split("/").pop() ?? "")}`
    : reward.imageUrl;
  if (!src) {
    return (
      <div className={styles.placeholder} aria-hidden="true">
        <span>{reward.title}</span>
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={styles.image} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />;
}
