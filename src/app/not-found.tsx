import KerangkaSitus from "./(situs)/layout";
import TidakDitemukan from "./(situs)/not-found";

/** Untuk alamat yang tidak cocok dengan rute mana pun: berada di luar grup (situs), jadi kerangkanya dipasang di sini. */
export default function AlamatTidakDikenal() {
  return <KerangkaSitus><TidakDitemukan /></KerangkaSitus>;
}
