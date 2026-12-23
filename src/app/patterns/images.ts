import type { ImageMode } from "@/lib/library/browse";
import { garmentArtFor, GENERIC_ART } from "@/lib/library/garment-art";
import type { ImageCandidate } from "@/ui/PatternImage";

type Pictured = { name: string; category: string | null; coverId: string | null; lineDrawingId: string | null };

/** What to show for a pattern, best first: its own images, then generic illustrations. */
export function patternImages(p: Pictured, mode: ImageMode = "cover"): { verified: ImageCandidate[]; fallbacks: ImageCandidate[] } {
  const cover = p.coverId ? { src: `/images/${p.coverId}`, alt: `Cover of ${p.name}` } : null;
  const drawing = p.lineDrawingId ? { src: `/images/${p.lineDrawingId}`, alt: `Line drawing of ${p.name}` } : null;
  const art = garmentArtFor(p.category);
  // The name sits right beside the image, so illustrations carry an empty alt.
  const fallbacks = [{ src: art.src, alt: "" }, ...(art.key === "generic" ? [] : [{ src: GENERIC_ART.src, alt: "" }])];
  const verified = (mode === "drawing" ? [drawing] : [cover, drawing]).filter((c): c is ImageCandidate => Boolean(c));
  return { verified, fallbacks };
}
