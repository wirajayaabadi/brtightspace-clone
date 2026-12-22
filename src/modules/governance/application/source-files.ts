/**
 * Reads a source from disk into a bundle the pipeline can stage. Nothing is written here.
 *
 * Two kinds of source:
 *   snapshot   a directory with spbu.json and lahan.json (plus optional sekitar, kota, merek, meta): becomes canonical data
 *   reference  a directory with spbu.csv and lahan.csv, of which ONLY the identifier columns are read: used to reconcile
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseCsv } from "../domain/standardize.ts";

export type StagedRow = { objectType: "station" | "unit" | "surrounding" | "city" | "brand_logo" | "partner"; externalKey: string | null; parentKey: string | null; raw: unknown };
export type SourceFile = { name: string; sha256: string; bytes: number; rows: number };

export type SourceBundle = {
  source: string;
  versionLabel: string;
  role: "primary" | "reference" | "partner";
  isSynthetic: boolean;
  /** The date the source describes. Every reported value takes it as its effective date. */
  effectiveDate: string;
  contentHash: string;
  manifest: Record<string, unknown>;
  rows: StagedRow[];
};

const sha256 = (data: Buffer | string): string => crypto.createHash("sha256").update(data).digest("hex");
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : typeof v === "number" ? String(v) : null);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** One hash for the whole bundle, independent of file order. */
export const bundleHash = (files: SourceFile[]): string => sha256(files.map((f) => `${f.name}:${f.sha256}`).sort().join("\n"));

export type SnapshotOptions = { source?: string; versionLabel?: string; isSynthetic?: boolean; lineage?: string; usage?: string };

export function readSnapshotDirectory(dir: string, options: SnapshotOptions = {}): SourceBundle {
  const files: SourceFile[] = [];
  const read = <T,>(name: string, required: boolean): T | null => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      if (required) throw new Error(`Source file is missing: ${name}`);
      return null;
    }
    const buffer = fs.readFileSync(file);
    const parsed = JSON.parse(buffer.toString("utf-8")) as T;
    const rows = Array.isArray(parsed) ? parsed.length : parsed && typeof parsed === "object" ? Object.keys(parsed).length : 0;
    files.push({ name, sha256: sha256(buffer), bytes: buffer.length, rows });
    return parsed;
  };
  const stations = read<unknown[]>("spbu.json", true)!;
  const units = read<unknown[]>("lahan.json", true)!;
  const surroundings = read<Record<string, unknown[]>>("sekitar.json", false) ?? {};
  const cities = read<unknown[]>("kota.json", false) ?? [];
  const logos = read<unknown[]>("merek.json", false) ?? [];
  const meta = read<Record<string, unknown>>("meta.json", false) ?? {};
  if (!Array.isArray(stations) || !Array.isArray(units)) throw new Error("spbu.json and lahan.json must each hold a list.");

  const versionLabel = options.versionLabel ?? (isDate(meta.tanggal) ? meta.tanggal : null);
  if (!versionLabel) throw new Error("The source states no date (meta.json: tanggal). Pass a version label.");
  const rows: StagedRow[] = [];
  const key = (o: unknown, field: string): string | null => (o && typeof o === "object" ? str((o as Record<string, unknown>)[field]) : null);
  for (const s of stations) rows.push({ objectType: "station", externalKey: key(s, "id"), parentKey: null, raw: s });
  for (const u of units) rows.push({ objectType: "unit", externalKey: key(u, "id"), parentKey: key(u, "spbuId"), raw: u });
  for (const [stationKey, list] of Object.entries(surroundings)) {
    (Array.isArray(list) ? list : []).forEach((raw, i) => rows.push({ objectType: "surrounding", externalKey: `${stationKey}#${i + 1}`, parentKey: stationKey, raw }));
  }
  for (const c of cities) rows.push({ objectType: "city", externalKey: key(c, "id"), parentKey: null, raw: c });
  logos.forEach((b) => rows.push({ objectType: "brand_logo", externalKey: key(b, "nama"), parentKey: null, raw: b }));

  return {
    source: options.source ?? "brightspace-snapshot", versionLabel, role: "primary", isSynthetic: options.isSynthetic ?? false,
    effectiveDate: isDate(meta.tanggal) ? meta.tanggal : isDate(versionLabel) ? versionLabel : new Date().toISOString().slice(0, 10),
    contentHash: bundleHash(files),
    manifest: {
      files, description: str(meta.sumber), snapshotDate: isDate(meta.tanggal) ? meta.tanggal : null,
      lineage: options.lineage ?? "Prepared from the page copy by scripts/siapkan_data.py. Not an official Pertamina record.",
      usage: options.usage ?? "Local development copy. Every value is Reported and Unverified until a person with authority confirms it.",
    },
    rows,
  };
}

/** Identifier columns of the reference export. No other column is read from these files. */
export const REFERENCE_COLUMNS = { station: ["id", "nomor"], unit: ["lahan_id", "spbu_id", "kode"] } as const;

export type ReferenceOptions = { source: string; versionLabel: string; reconcileAgainst: string; isSynthetic?: boolean };

export function readReferenceDirectory(dir: string, options: ReferenceOptions): SourceBundle {
  const files: SourceFile[] = [];
  const rows: StagedRow[] = [];
  const read = (name: string, columns: readonly string[]): Record<string, string>[] => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) throw new Error(`Reference file is missing: ${name}`);
    const buffer = fs.readFileSync(file);
    const parsed = parseCsv(buffer.toString("utf-8"), columns);
    files.push({ name, sha256: sha256(buffer), bytes: buffer.length, rows: parsed.length });
    return parsed;
  };
  for (const r of read("spbu.csv", REFERENCE_COLUMNS.station)) rows.push({ objectType: "station", externalKey: str(r.id), parentKey: null, raw: { id: r.id ?? null, nomor: r.nomor ?? null } });
  for (const r of read("lahan.csv", REFERENCE_COLUMNS.unit)) rows.push({ objectType: "unit", externalKey: str(r.lahan_id), parentKey: str(r.spbu_id), raw: { id: r.lahan_id ?? null, spbuId: r.spbu_id ?? null, kode: r.kode ?? null } });
  return {
    source: options.source, versionLabel: options.versionLabel, role: "reference", isSynthetic: options.isSynthetic ?? false,
    effectiveDate: isDate(options.versionLabel) ? options.versionLabel : new Date().toISOString().slice(0, 10),
    contentHash: bundleHash(files),
    manifest: {
      files, reconcileAgainst: options.reconcileAgainst, columnsRead: REFERENCE_COLUMNS,
      usage: "Identifier columns only. Used to reconcile populations; no value from this source becomes canonical data.",
    },
    rows,
  };
}
