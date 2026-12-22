import fs from "node:fs/promises";
import path from "node:path";

/** Folder hasil brightspace_gambar.py. Bisa dipindah lewat variabel lingkungan GAMBAR_DIR. */
const GAMBAR_DIR = process.env.GAMBAR_DIR ?? path.join(process.cwd(), "..", "out", "gambar");
const PENGGANTI = path.join(process.cwd(), "public", "assets", "placeholder.webp");

/** Foto SPBU, foto lahan, dan logo outlet dari salinan lokal. `?k=1` meminta versi kecil (lebar 480). */
export async function GET(req: Request, ctx: { params: Promise<{ sha: string }> }) {
  const { sha } = await ctx.params;
  if (!/^[0-9a-f]{64}$/.test(sha)) return new Response("Tidak ditemukan", { status: 404 });
  const kecil = new URL(req.url).searchParams.get("k") === "1";
  const dasar = path.join(GAMBAR_DIR, "berkas", sha.slice(0, 2), sha);
  for (const berkas of kecil ? [`${dasar}-480.webp`, `${dasar}.webp`] : [`${dasar}.webp`, `${dasar}-480.webp`]) {
    try {
      const isi = await fs.readFile(berkas);
      return new Response(new Uint8Array(isi), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" } });
    } catch {
      // coba berkas berikutnya
    }
  }
  const isi = await fs.readFile(PENGGANTI);
  return new Response(new Uint8Array(isi), { headers: { "Content-Type": "image/webp", "Cache-Control": "no-store" } });
}
