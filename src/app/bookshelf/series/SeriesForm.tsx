"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import type { Series } from "@/lib/bookshelf/data";
import type { SeriesCandidate } from "@/lib/bookshelf/providers";
import { PUBLICATIONS, SERIES_STATUSES } from "@/lib/bookshelf/series";
import type { Suggestion } from "@/lib/bookshelf/suggestions";
import { Button } from "@/ui/Button";
import { shrinkUpload } from "@/ui/shrinkUpload";
import { TextField } from "@/ui/TextField";
import { acceptInstallments, deleteSeries, lookUpInstallments, lookUpSeries, removeCover, saveSeries, uploadCover } from "../actions";
import { Confirm } from "../_ui/Confirm";
import { Check, Field, FormError, Select, Tags, TextArea } from "../_ui/fields";
import forms from "../_ui/forms.module.css";
import { Sheet } from "../_ui/Sheet";
import { useAct } from "../_ui/useAct";
import styles from "./series.module.css";

export function SeriesButton({ series, children }: { series?: Series; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={series ? "quiet" : "primary"} onClick={() => setOpen(true)}>
        {children}
      </Button>
      {open ? <SeriesForm series={series} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SeriesForm({ series, onClose }: { series?: Series; onClose: () => void }) {
  const router = useRouter();
  const [id] = useState(() => series?.id ?? crypto.randomUUID());
  const [v, setV] = useState({
    name: series?.name ?? "",
    authors: series?.authors ?? [],
    description: series?.description ?? "",
    publication: series?.publication ?? "unknown",
    statusChoice: series?.statusChoice ?? "",
    notes: series?.notes ?? "",
  });
  const set = (part: Partial<typeof v>) => setV((now) => ({ ...now, ...part }));
  const file = useRef<HTMLInputElement>(null);
  const coverId = useId();
  const [noCover, setNoCover] = useState(false);
  const { busy, error, run } = useAct();
  const save = () =>
    run(
      async () => {
        const saved = await saveSeries(id, v);
        const chosen = file.current?.files?.[0];
        if (!saved.ok) return saved;
        if (chosen) {
          const form = new FormData();
          form.set("cover", chosen);
          const image = await uploadCover("series", id, await shrinkUpload(form, "cover"));
          if (!image.ok) return image;
        } else if (noCover) {
          const image = await removeCover("series", id);
          if (!image.ok) return image;
        }
        return saved;
      },
      () => {
        onClose();
        if (!series) router.push(`/bookshelf/series/${id}`);
      },
    );
  return (
    <Sheet title={series ? "Edit series" : "Add a series"} onClose={onClose}>
      <form
        className={forms.form}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TextField label="Name" value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <Tags label="Authors" value={v.authors} onChange={(authors) => set({ authors })} />
        <Select label="Is it finished being published?" options={PUBLICATIONS} value={v.publication} onChange={(x) => set({ publication: x as "unknown" })} />
        <Select label="Where you are with it" blank="Work it out from what I’ve read" options={SERIES_STATUSES} value={v.statusChoice} onChange={(x) => set({ statusChoice: x as "on_hold" })} />
        <TextArea label="Description" value={v.description} onChange={(e) => set({ description: e.target.value })} />
        <TextArea label="Your notes" value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
        <Field label="Cover" hint="optional; otherwise its books are shown" htmlFor={coverId}>
          <input ref={file} id={coverId} type="file" accept="image/jpeg,image/png,image/webp,image/gif" />
        </Field>
        {series?.cover ? <Check label="Remove the cover it has now" checked={noCover} onChange={setNoCover} /> : null}
        <FormError>{error}</FormError>
        <div className={forms.actions}>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          {series ? (
            <Confirm label="Delete series" busy={busy} question="Delete this series and its reading order? The books stay in your library." onYes={() => run(() => deleteSeries(id), () => router.replace("/bookshelf/series"))} />
          ) : null}
        </div>
      </form>
    </Sheet>
  );
}

/** Installments and release dates from Wikidata, each one ticked by the owner before it's added. */
export function FindInstallments({ seriesId, name }: { seriesId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(name);
  const [found, setFound] = useState<SeriesCandidate[] | null>(null);
  const [offers, setOffers] = useState<Suggestion[] | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const { busy, error, run } = useAct();
  const search = () => {
    setOffers(null);
    run(() => lookUpSeries(query), setFound);
  };
  return (
    <>
      <Button
        variant="quiet"
        onClick={() => {
          setOpen(true);
          search();
        }}
      >
        Look for installments
      </Button>
      {open ? (
        <Sheet title="Look for installments" onClose={() => setOpen(false)}>
          <div className={forms.form}>
            {offers ? (
              offers.length ? (
                <>
                  <p className={forms.about}>From Wikidata, which can be incomplete. Tick what looks right.</p>
                  <div>
                    {offers.map((o, i) => (
                      <Check
                        key={`${o.entryId}${o.title}${o.number}`}
                        label={o.title}
                        hint={o.change}
                        checked={ticked.has(i)}
                        onChange={(on) =>
                          setTicked((now) => {
                            const next = new Set(now);
                            if (on) next.add(i);
                            else next.delete(i);
                            return next;
                          })
                        }
                      />
                    ))}
                  </div>
                </>
              ) : (
                <p>Nothing new there. Your list already has everything it knows about.</p>
              )
            ) : (
              <>
                <form
                  className={styles.search}
                  onSubmit={(e) => {
                    e.preventDefault();
                    search();
                  }}
                >
                  <TextField label="Series name" value={query} onChange={(e) => setQuery(e.target.value)} />
                  <Button type="submit" variant="quiet" disabled={busy}>
                    Search
                  </Button>
                </form>
                <div aria-live="polite">
                  {busy ? <p className={styles.quiet}>Looking…</p> : null}
                  {!busy && found && !found.length ? <p>No series by that name. You can list the installments by hand.</p> : null}
                  {!busy && found?.length ? (
                    <ul className={styles.candidates}>
                      {found.map((c) => (
                        <li key={c.id}>
                          <span>
                            <strong>{c.name}</strong>
                            <br />
                            <span className={styles.quiet}>{c.about}</span>
                          </span>
                          <Button
                            variant="quiet"
                            aria-label={`Use ${c.name}`}
                            onClick={() =>
                              run(
                                () => lookUpInstallments(seriesId, c.id),
                                (list) => {
                                  setOffers(list);
                                  setTicked(new Set());
                                },
                              )
                            }
                          >
                            This one
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </>
            )}
            <FormError>{error}</FormError>
            <div className={forms.actions}>
              {offers?.length ? (
                <Button disabled={busy || !ticked.size} onClick={() => run(() => acceptInstallments(seriesId, offers.filter((_, i) => ticked.has(i))), () => setOpen(false))}>
                  {ticked.size ? `Save ${ticked.size}` : "Save"}
                </Button>
              ) : null}
              {offers ? (
                <Button variant="quiet" onClick={() => setOffers(null)}>
                  Back
                </Button>
              ) : null}
            </div>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
