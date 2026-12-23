import fs from "node:fs/promises";
import path from "node:path";
import { photoFromR2 } from "@/shared/photo-store";

/** Folder hasil brightspace_gambar.py. Bisa dipindah lewat variabel lingkungan GAMBAR_DIR. */
const GAMBAR_DIR = process.env.GAMBAR_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "..", "out", "gambar");
const ABADI = "public, max-age=31536000, immutable";

/**
 * Foto SPBU, foto lahan, dan logo outlet. `?k=1` meminta versi kecil (lebar 480).
 * Urutan sumber: salinan lokal (mesin pengembang), lalu bucket Cloudflare R2 (deployment tanpa folder foto,
 * lihat src/shared/photo-store.ts), lalu gambar pengganti. Nama berkas adalah hash isinya, jadi boleh disimpan setahun.
 */
export async function GET(req: Request, ctx: { params: Promise<{ sha: string }> }) {
  const { sha } = await ctx.params;
  if (!/^[0-9a-f]{64}$/.test(sha)) return new Response("Tidak ditemukan", { status: 404 });
  const kecil = new URL(req.url).searchParams.get("k") === "1";
  const urutan = kecil ? [true, false] : [false, true];

  const dasar = path.join(/* turbopackIgnore: true */ GAMBAR_DIR, "berkas", sha.slice(0, 2), sha);
  for (const k of urutan) {
    try {
      const isi = await fs.readFile(`${dasar}${k ? "-480" : ""}.webp`);
      return new Response(new Uint8Array(isi), { headers: { "Content-Type": "image/webp", "Cache-Control": ABADI } });
    } catch {
      // coba sumber berikutnya
    }
  }

  for (const k of urutan) {
    const asal = await photoFromR2(sha, k);
    if (!asal) continue;
    const header = new Headers({ "Content-Type": "image/webp", "Cache-Control": ABADI });
    const panjang = asal.headers.get("content-length");
    if (panjang) header.set("Content-Length", panjang);
    return new Response(asal.body, { headers: header });
  }

  // Berkas di public/ tidak ikut ke fungsi server pada deployment, jadi pengganti diarahkan, bukan dibaca.
  return new Response(null, { status: 307, headers: { Location: "/assets/placeholder.webp", "Cache-Control": "no-store" } });
}
