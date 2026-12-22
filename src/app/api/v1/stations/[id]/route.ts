import { endpoint } from "@/lib/api";
import { fotoUrl } from "@/lib/format";
import { catalog } from "@/modules/inventory/index";
import { AppError } from "@/shared/errors";

/** GET /stations/{id}. Public projection of one station: the same one the marketplace pages show. */
export const GET = endpoint<{ id: string }>({}, async ({ params }) => {
  const s = (await catalog()).spbu.find((x) => x.uuid === params.id);
  if (!s) throw new AppError("not_found");
  return {
    station: { id: s.uuid, number: s.nomor || "-", name: s.nama, ...(s.lat !== null && s.lng !== null ? { lat: s.lat, lng: s.lng } : {}) },
    facilities: s.fasilitas, photos: s.foto.map((f) => fotoUrl(f)),
  };
});
