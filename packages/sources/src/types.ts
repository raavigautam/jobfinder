/** Normalised posting every source produces (BRD §5.2 step 2). Filled in M2. */
export interface SourcePosting {
  company: string;
  title: string;
  locations: string[];
  remote: boolean | null;
  postedAt: Date | null;
  compMin: number | null;
  compMax: number | null;
  jdText: string | null;
  applyUrl: string;
  source: "ats" | "gmail" | "search" | "manual";
  raw: unknown;
}

export interface Source {
  readonly name: string;
  fetch(): Promise<SourcePosting[]>;
}
