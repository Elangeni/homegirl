/** The parts of Ravelry's API objects Homegirl reads. Everything is optional: never assume a field is there. */

/** A library item (Volume, list form). */
export type Volume = {
  id: number;
  title?: string | null;
  author_name?: string | null;
  created_at?: string | null;
  has_downloads?: boolean | null;
  pattern_id?: number | null;
  pattern_source_id?: number | null;
};

export type RavelryPhoto = {
  id?: number;
  sort_order?: number | null;
  user_id?: number | null;
  medium2_url?: string | null;
  medium_url?: string | null;
  small2_url?: string | null;
};

export type NeedleSize = { name?: string | null; hook?: string | null; crochet?: boolean | null; knitting?: boolean | null };

/** A pattern (Pattern, full form). */
export type RavelryPattern = {
  id: number;
  name?: string | null;
  permalink?: string | null;
  free?: boolean | null;
  craft?: { name?: string | null; permalink?: string | null } | null;
  pattern_author?: { name?: string | null; users?: { id?: number }[] | null } | null;
  pattern_categories?: { name?: string | null }[] | null;
  notes?: string | null;
  sizes_available?: string | null;
  yarn_weight?: { name?: string | null } | null;
  yarn_weight_description?: string | null;
  yardage?: number | null;
  yardage_max?: number | null;
  yardage_description?: string | null;
  gauge_description?: string | null;
  /** Documented as a string; in practice a list of sizes. Both are handled. */
  pattern_needle_sizes?: string | NeedleSize[] | null;
  photos?: RavelryPhoto[] | null;
};
