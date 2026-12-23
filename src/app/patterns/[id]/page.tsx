import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { fieldsFor } from "@/lib/library/fields";
import { garmentArtFor } from "@/lib/library/garment-art";
import { getPattern, listEditChoices, type PatternDetail } from "@/lib/library/pattern";
import { patternUsage } from "@/lib/projects/patterns";
import { Eyebrow } from "@/ui/Eyebrow";
import { LocalDate } from "@/ui/LocalDate";
import { PageContent } from "@/ui/PageContent";
import { PageHeader } from "@/ui/PageHeader";
import { SystemBar } from "@/ui/SystemBar";
import { DeletePattern } from "./DeletePattern";
import { FieldEditor } from "./FieldEditor";
import { ImageEditor } from "./ImageEditor";
import { ReviewSection } from "./ReviewSection";
import { StartProject } from "./StartProject";
import styles from "./detail.module.css";

export const metadata: Metadata = { title: "Pattern" };

const FORMAT_LABEL: Record<string, string> = { pdf: "PDF", paper: "Paper" };
const METHOD_LABEL: Record<string, string> = { purchase: "Bought", membership: "Membership", free: "Free", gift: "Gift" };
const CHOICE_LABEL: Record<string, string> = { adult: "Adult", kids: "Kids", sewing: "Sewing", knitting: "Knitting", crochet: "Crochet" };
const RESOURCE_GROUPS: [string, string[]][] = [
  ["Pattern files", ["pattern_pdf", "revised_pdf"]],
  ["Installments", ["installment"]],
  ["Errata and updates", ["errata"]],
  ["Links", ["instruction_link", "video"]],
];

function display(field: string, value: string | null): ReactNode {
  if (!value) return null;
  if (field === "product_url") {
    return (
      <a href={value} target="_blank" rel="noreferrer" className={styles.link}>
        {URL.canParse(value) ? new URL(value).host.replace(/^www\./, "") : value}
      </a>
    );
  }
  if (field === "description") return <span className={styles.longText}>{value}</span>;
  return CHOICE_LABEL[value] && (field === "audience" || field === "craft") ? CHOICE_LABEL[value] : value;
}

function Acquisitions({ items }: { items: PatternDetail["acquisitions"] }) {
  if (!items.length) return <p className={styles.blank}>No purchase on record.</p>;
  return (
    <ul className={styles.plainList}>
      {items.map((a) => (
        <li key={a.id} className={styles.plainItem}>
          <p className={styles.itemTitle}>{a.title}</p>
          <p className={styles.itemMeta}>
            {[
              METHOD_LABEL[a.method] ?? a.method,
              a.collection,
              a.acquiredOn,
              a.formats.map((f) => FORMAT_LABEL[f] ?? f).join(" + "),
            ]
              .filter(Boolean)
              .join(" · ")}
            {a.receiptUrl ? (
              <>
                {" · "}
                <a href={a.receiptUrl} target="_blank" rel="noreferrer" className={styles.link}>
                  Receipt
                </a>
              </>
            ) : null}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Resources({ items }: { items: PatternDetail["resources"] }) {
  const groups = RESOURCE_GROUPS.map(([label, kinds]) => [label, items.filter((r) => kinds.includes(r.kind))] as const).filter(
    ([, list]) => list.length,
  );
  if (!groups.length) return <p className={styles.blank}>No files or links yet.</p>;
  return (
    <>
      {groups.map(([label, list]) => (
        <div key={label} className={styles.resourceGroup}>
          <p className={styles.itemTitle}>{label}</p>
          <ul className={styles.plainList}>
            {list.map((r) => (
              <li key={r.id} className={styles.itemMeta}>
                {r.location && /^https?:\/\//.test(r.location) ? (
                  <a href={r.location} target="_blank" rel="noreferrer" className={styles.link}>
                    {r.title ?? r.location}
                  </a>
                ) : (
                  (r.title ?? r.location)
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** Every project made from this pattern. Its notes are that project's own, not the pattern's. */
function Usage({ pattern, name }: { pattern: PatternDetail; name: string }) {
  const { made, groups } = patternUsage(pattern.projects);
  return (
    <>
      <p className={styles.value}>
        {!pattern.projects.length ? "Nothing made from this yet." : made ? `Made ${made === 1 ? "once" : made === 2 ? "twice" : `${made} times`}.` : "Not finished one yet."}
      </p>
      {groups.map((g) => (
        <div key={g.label} className={styles.resourceGroup}>
          <h3 className={styles.itemTitle}>
            {g.label} ({g.projects.length})
          </h3>
          <ul className={styles.plainList}>
            {g.projects.map((p) => (
              <li key={p.id} className={styles.make}>
                {p.imagePath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    className={styles.makePhoto}
                    src={`/projects/image/${p.id}?v=${encodeURIComponent(p.imagePath.split("/").pop() ?? "")}`}
                    alt={`Photo of ${p.name}`}
                    loading="lazy"
                  />
                ) : null}
                <div className={styles.makeText}>
                  <Link href={`/projects/${p.id}`} className={styles.makeName}>
                    {p.name}
                  </Link>
                  {p.completedAt || p.archived ? (
                    <p className={styles.itemMeta}>
                      {p.completedAt ? (
                        <>
                          Finished <LocalDate iso={p.completedAt} />
                        </>
                      ) : null}
                      {p.completedAt && p.archived ? " · " : ""}
                      {p.archived ? "Archived" : ""}
                    </p>
                  ) : null}
                  {p.alterations ? (
                    <p className={styles.makeNote}>
                      <strong>Alterations:</strong> {p.alterations}
                    </p>
                  ) : null}
                  {p.notes ? (
                    <p className={styles.makeNote}>
                      <strong>Notes:</strong> {p.notes}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className={styles.editActions}>
        <StartProject pattern={{ id: pattern.id, name, craft: pattern.craft }} again={pattern.projects.length > 0} />
      </div>
    </>
  );
}

async function Detail({ params }: { params: PageProps<"/patterns/[id]">["params"] }) {
  const { id } = await params;
  const [pattern, choices] = await Promise.all([getPattern(id), listEditChoices()]);
  if (!pattern) notFound();
  const name = pattern.values.name ?? "";

  return (
    <>
      <PageHeader eyebrow={pattern.values.designer ?? "Pattern"} title={name} />
      {pattern.openReviewItems ? (
        <p className={styles.reviewNote}>
          {pattern.openReviewItems} {pattern.openReviewItems === 1 ? "suggestion" : "suggestions"} for this pattern in{" "}
          <Link href="/review" className={styles.link}>
            Review imports
          </Link>
          .
        </p>
      ) : null}
      <div className={styles.layout}>
        <div className={styles.images}>
          <ImageEditor
            patternId={pattern.id}
            role="cover"
            imageId={pattern.coverId}
            origin={pattern.origins.cover ?? null}
            name={name}
            fallbackSrc={garmentArtFor(pattern.values.category).src}
          />
          <ImageEditor
            patternId={pattern.id}
            role="line_drawing"
            imageId={pattern.lineDrawingId}
            origin={pattern.origins.line_drawing ?? null}
            name={name}
            fallbackSrc={garmentArtFor(pattern.values.category).src}
          />
        </div>
        <div className={styles.main}>
          <section aria-labelledby="rating-heading" className={styles.section}>
            <Eyebrow as="h2" tone="action">
              <span id="rating-heading">Your rating</span>
            </Eyebrow>
            <ReviewSection patternId={pattern.id} review={pattern.review} />
          </section>
          <section aria-labelledby="projects-heading" className={styles.section}>
            <Eyebrow as="h2" tone="action">
              <span id="projects-heading">Your projects</span>
            </Eyebrow>
            <Usage pattern={pattern} name={name} />
          </section>
          <section aria-labelledby="details-heading">
            <Eyebrow as="h2" tone="action">
              <span id="details-heading">Details</span>
            </Eyebrow>
            <dl className={styles.fields}>
              {fieldsFor(pattern.craft).map((spec) => (
                <FieldEditor
                  key={spec.field}
                  patternId={pattern.id}
                  spec={spec}
                  value={pattern.values[spec.field]}
                  origin={pattern.origins[spec.field] ?? null}
                  display={display(spec.field, pattern.values[spec.field])}
                  suggestions={spec.field === "designer" ? "designer-names" : spec.field === "category" ? "category-names" : undefined}
                />
              ))}
            </dl>
            <datalist id="designer-names">
              {choices.designers.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <datalist id="category-names">
              {choices.categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </section>
          <section aria-labelledby="acquisitions-heading" className={styles.section}>
            <Eyebrow as="h2" tone="action">
              <span id="acquisitions-heading">How you got it</span>
            </Eyebrow>
            <Acquisitions items={pattern.acquisitions} />
          </section>
          <section aria-labelledby="resources-heading" className={styles.section}>
            <Eyebrow as="h2" tone="action">
              <span id="resources-heading">Files and links</span>
            </Eyebrow>
            <Resources items={pattern.resources} />
          </section>
          <DeletePattern patternId={pattern.id} name={name} projects={pattern.projects.length} />
        </div>
      </div>
    </>
  );
}

export default function PatternPage(props: PageProps<"/patterns/[id]">) {
  return (
    <>
      <SystemBar />
      <PageContent>
        <Link href="/patterns" className={styles.back}>
          ← All patterns
        </Link>
        <Suspense fallback={<p className={styles.blank}>Loading…</p>}>
          <Detail params={props.params} />
        </Suspense>
      </PageContent>
    </>
  );
}
