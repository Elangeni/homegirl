import type { Metadata } from "next";
import { Placeholder } from "../_components/Placeholder";

export const metadata: Metadata = { title: "Review imports" };

export default function ReviewPage() {
  return (
    <Placeholder
      context={"SYSTEM  /  REVIEW"}
      eyebrow="02 / System"
      title="Review imports."
      arrives="Anything Homegirl isn’t sure about will wait here for whenever you feel like looking. It goes live with enrichment (milestone 3)."
    />
  );
}
