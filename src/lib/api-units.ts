import type { Lahan } from "@/modules/inventory/index";

/**
 * A catalogue unit in the shape of the API contract. Identifiers are the canonical ones. A value
 * that is not on record is left out: the contract has no null and zero would be a wrong figure.
 */
export function publicUnit(l: Lahan, stationId: string) {
  const period = l.tarif?.period ?? null;
  return {
    id: l.uuid, station: stationId, code: l.kode, availability: l.label,
    ...(l.luas !== null ? { area: l.luas } : {}),
    ...(l.tarif?.amount !== null && l.tarif?.amount !== undefined ? { askingRent: Math.round(l.tarif.amount) } : {}),
    ...(period ? { period } : {}),
  };
}
