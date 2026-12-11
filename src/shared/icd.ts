/** One ICD-10 catalog row (seed or user override). */
export interface IcdCatalogEntry {
  code: string
  label: string
  /** User-added code (not in bundled seed). */
  custom?: boolean
  /** Seed label replaced by user edit. */
  overridden?: boolean
}

/** Persisted user overrides / custom codes in userData. */
export type IcdOverridesMap = Record<
  string,
  { label: string; custom?: boolean }
>
