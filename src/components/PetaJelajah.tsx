"use client";
import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type * as Leaflet from "leaflet";
import { fotoUrl, rupiahTitik, urlLahan, urlSpbu } from "@/lib/format";
import { cx, tombol } from "@/lib/gaya";
import { KUNCI_SARING, modeSaring, radiusZoom, ZOOM_MIN_MUAT, type HasilPeta, type NilaiSaring, type SpbuPeta } from "@/lib/peta-bersama";
import Ikon from "./Ikon";
import { warnaTeksStatus } from "./Status";

type Props = {
  awal: HasilPeta; kota: { id: string; nama: string }[]; nilaiAwal: NilaiSaring;
  pusat: { lat: number; lng: number }; zoom: number; adaPusat: boolean;
};
type Kotak = [selatan: number, barat: number, utara: number, timur: number];

const PER_HALAMAN = 20;
/** Di zoom ini ke atas tiap SPBU digambar sendiri; di bawahnya SPBU yang berdekatan di layar digabung. */
const ZOOM_TANPA_GUGUS = 15;
const SEL_GUGUS = 96;
const ZOOM_PILIH = 16;
const PESAN_PERBESAR = "Mohon untuk memperbesar tampilan peta guna menampilkan lokasi lahan.";
const KOSONG = Object.fromEntries(KUNCI_SARING.map((k) => [k, ""])) as NilaiSaring;

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const adaTersedia = (s: SpbuPeta) => s.lahan.some((l) => l.status === "Tersedia");
/** Empat label status, empat warna: sama dengan kartu dan halaman detail. */
const kelasStatusPeta = (status: string): string => (status === "Tersedia" ? "pj-hijau" : status === "Tersewa" ? "pj-merah" : status === "Akan tersedia" ? "pj-biru" : "pj-jingga");

function rentangHarga(s: SpbuPeta): string {
  const harga = s.lahan.map((l) => l.harga).filter((h): h is number => h !== null && h > 0);
  if (harga.length === 0) return "";
  const min = Math.min(...harga);
  const maks = Math.max(...harga);
  return maks > min ? `${rupiahTitik(min)} - ${rupiahTitik(maks)}` : rupiahTitik(min);
}

/** Penanda satu SPBU: label nomor dan rentang harga di atas titik. Hijau bila masih ada lahan tersedia. */
function htmlPenanda(s: SpbuPeta, terpilih: boolean): string {
  const harga = rentangHarga(s);
  return `<div class="pj-penanda ${adaTersedia(s) ? "pj-tersedia" : "pj-tersewa"}${terpilih ? " pj-terpilih" : ""}">`
    + `<div class="pj-label"><b>SPBU ${esc(s.nomor)}</b>${harga ? `<span>${esc(harga)}</span>` : ""}</div><div class="pj-titik"></div></div>`;
}

/** Isi jendela penanda: daftar lahan di SPBU itu. Semua teks dari data di-escape karena dipasang sebagai HTML. */
function htmlPopup(s: SpbuPeta): string {
  const baris = s.lahan.map((l) => `<li>`
    + `<div class="pj-atas"><b>${esc(l.kode)}</b><span class="pj-status ${kelasStatusPeta(l.status)}">${esc(l.status)}</span></div>`
    + `<div class="pj-info">${l.luas !== null ? `<span>${esc(String(l.luas))} m²</span>` : ""}${l.posisi ? `<span>${esc(l.posisi)}</span>` : ""}${l.outlet ? `<span class="pj-potong">${esc(l.outlet)}</span>` : ""}</div>`
    + `<div class="pj-bawah"><span class="pj-harga">${l.harga ? `${rupiahTitik(l.harga)}<small> / ${esc(l.periode)}</small>` : "<small>Harga belum tercatat</small>"}</span>`
    + `<a href="${esc(urlLahan(s.id, l.id))}">Detail &rarr;</a></div></li>`).join("");
  return `<div class="pj-jendela"><div class="pj-kepala"><div class="pj-judul">Daftar Lahan</div>`
    + `<div class="pj-spbu"><span><small>No. SPBU</small> <b>${esc(s.nomor)}</b> <em>${s.lahan.length} Lahan</em></span><a href="${esc(urlSpbu(s.id))}">Detail SPBU &rarr;</a></div></div>`
    + `<ul>${baris}</ul></div>`;
}

function paramAlamat(nilai: NilaiSaring, lat: number, lng: number, zoom: number): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of KUNCI_SARING) if (nilai[k]) p.set(k, nilai[k]);
  p.set("Lat", lat.toFixed(5));
  p.set("Long", lng.toFixed(5));
  p.set("Radius", String(radiusZoom(zoom)));
  p.set("Zoom", String(zoom));
  return p;
}

const jarakMeter = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};

const isianKecil = "isian px-2.5 py-1.5 text-[13px]";
/** Panah pilihan dirapatkan ke tepi supaya labelnya muat di tiga kolom sempit. */
const pilihKecil = "isian isian-pilih truncate py-1.5 pr-6 pl-2 text-[13px] [background-position:right_0.4rem_center]";

/**
 * Peta jelajah lahan (/map/lahan): daftar di kiri, peta di kanan. Situs asli memakai Google Maps;
 * replika memakai Leaflet dengan peta dasar OpenStreetMap. Peta dikendalikan secara imperatif lewat `r`,
 * jadi fungsi-fungsi di bawah hanya membaca `r.current` dan tidak bergantung pada nilai state saat dibuat.
 */
export default function PetaJelajah({ awal, kota, nilaiAwal, pusat, zoom: zoomAwal, adaPusat }: Props) {
  const wadahPeta = useRef<HTMLDivElement>(null);
  const wadahDaftar = useRef<HTMLDivElement>(null);
  const r = useRef({
    L: undefined as typeof Leaflet | undefined, peta: undefined as Leaflet.Map | undefined, lapisan: undefined as Leaflet.LayerGroup | undefined,
    penanda: new Map<string, Leaflet.Marker>(), lokasi: undefined as Leaflet.CircleMarker | undefined,
    hasil: awal, nilai: nilaiAwal, terpilih: null as string | null, bukaNanti: null as string | null,
    muatTerakhir: { ...pusat, zoom: zoomAwal }, zoomGambar: null as number | null,
    /** Sampai waktu ini, perpindahan peta dianggap perintah program (bukan geseran pengguna) dan tidak memuat ulang. */
    diamSampai: 0, jendelaBuka: false, pembatal: undefined as AbortController | undefined, tunda: 0,
  });

  const [hasil, setHasil] = useState(awal);
  const [nilai, setNilai] = useState(nilaiAwal);
  const [versiForm, setVersiForm] = useState(0);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState("");
  const [terpilih, setTerpilih] = useState<string | null>(null);
  const [tampil, setTampil] = useState(PER_HALAMAN);
  const [zoom, setZoom] = useState(zoomAwal);
  const [kotak, setKotak] = useState<Kotak | null>(null);
  const [bukaDaftar, setBukaDaftar] = useState(false);
  const [lipat, setLipat] = useState(false);
  const [ponsel, setPonsel] = useState(false);
  const [pesanLokasi, setPesanLokasi] = useState("");

  const ikonSpbu = (s: SpbuPeta) => r.current.L!.divIcon({ className: "", html: htmlPenanda(s, s.id === r.current.terpilih), iconSize: [0, 0] });

  const segarkanIkon = (id: string | null) => {
    const c = r.current;
    const s = id ? c.hasil.spbu.find((x) => x.id === id) : undefined;
    const m = id ? c.penanda.get(id) : undefined;
    if (!s || !m) return;
    m.setIcon(ikonSpbu(s));
    m.setZIndexOffset(id === c.terpilih ? 1000 : 0);
  };

  /** Menandai satu SPBU sebagai terpilih. `terbang`: peta ikut pindah ke SPBU itu dan jendelanya dibuka. */
  const pilihSpbu = (id: string, terbang: boolean) => {
    const c = r.current;
    const lama = c.terpilih;
    c.terpilih = id;
    setTerpilih(id);
    segarkanIkon(lama);
    segarkanIkon(id);
    if (!terbang || !c.peta) return;
    const s = c.hasil.spbu.find((x) => x.id === id);
    if (!s) return;
    setBukaDaftar(false);
    const z = Math.max(c.peta.getZoom(), ZOOM_PILIH);
    if (z === c.peta.getZoom() && jarakMeter(c.peta.getCenter(), s) < 1) {
      c.penanda.get(id)?.openPopup();
      return;
    }
    c.bukaNanti = id;
    c.diamSampai = Date.now() + 1200;
    c.peta.setView([s.lat, s.lng], z);
  };

  /** Menggambar ulang penanda dari data terakhir. Bergantung pada data dan zoom saja, tidak pada geseran. */
  const gambar = () => {
    const c = r.current;
    const { L, peta, lapisan } = c;
    if (!L || !peta || !lapisan) return;
    lapisan.clearLayers();
    c.penanda.clear();
    const z = peta.getZoom();
    c.zoomGambar = z;
    const gugus = new Map<string, SpbuPeta[]>();
    for (const s of c.hasil.spbu) {
      const titik = peta.project([s.lat, s.lng], z);
      const kunci = z >= ZOOM_TANPA_GUGUS ? s.id : `${Math.floor(titik.x / SEL_GUGUS)}:${Math.floor(titik.y / SEL_GUGUS)}`;
      const isi = gugus.get(kunci);
      if (isi) isi.push(s);
      else gugus.set(kunci, [s]);
    }
    for (const isi of gugus.values()) {
      if (isi.length === 1) {
        const s = isi[0];
        const m = L.marker([s.lat, s.lng], { icon: ikonSpbu(s), title: `SPBU ${s.nomor}`, alt: `SPBU ${s.nomor}`, zIndexOffset: s.id === c.terpilih ? 1000 : 0 });
        m.bindPopup(() => htmlPopup(s), { maxWidth: 340, minWidth: 250, offset: [0, -44], className: "pj-popup" });
        m.on("click", () => pilihSpbu(s.id, false));
        m.addTo(lapisan);
        c.penanda.set(s.id, m);
      } else {
        const lat = isi.reduce((n, s) => n + s.lat, 0) / isi.length;
        const lng = isi.reduce((n, s) => n + s.lng, 0) / isi.length;
        const m = L.marker([lat, lng], { icon: L.divIcon({ className: "", html: `<div class="pj-gugus">${isi.length}</div>`, iconSize: [0, 0] }), title: `${isi.length} SPBU, klik untuk memperbesar` });
        m.on("click", () => peta.fitBounds(L.latLngBounds(isi.map((s) => [s.lat, s.lng] as [number, number])), { padding: [80, 80], maxZoom: ZOOM_PILIH }));
        m.addTo(lapisan);
      }
    }
  };

  const paskanKeHasil = () => {
    const c = r.current;
    if (!c.L || !c.peta || c.hasil.spbu.length === 0) return;
    c.diamSampai = Date.now() + 1200;
    c.peta.fitBounds(c.L.latLngBounds(c.hasil.spbu.map((s) => [s.lat, s.lng] as [number, number])), { padding: [60, 60], maxZoom: ZOOM_PILIH });
  };

  const tulisAlamat = () => {
    const peta = r.current.peta;
    if (!peta) return;
    const p = peta.getCenter();
    window.history.replaceState(null, "", `/map/lahan?${paramAlamat(r.current.nilai, p.lat, p.lng, peta.getZoom())}`);
  };

  /** Memuat lahan untuk letak peta dan saringan sekarang. `paskan`: peta digeser supaya semua hasil terlihat. */
  const muat = async (paskan: boolean) => {
    const c = r.current;
    const peta = c.peta;
    if (!peta) return;
    c.pembatal?.abort();
    const pembatal = (c.pembatal = new AbortController());
    const p = peta.getCenter();
    const z = peta.getZoom();
    setMemuat(true);
    setGalat("");
    try {
      const jawab = await fetch(`/map/lahan/items?${paramAlamat(c.nilai, p.lat, p.lng, z)}`, { signal: pembatal.signal });
      if (!jawab.ok) throw new Error(`HTTP ${jawab.status}`);
      const h = (await jawab.json()) as HasilPeta;
      c.hasil = h;
      c.muatTerakhir = { lat: p.lat, lng: p.lng, zoom: z };
      if (c.terpilih && !h.spbu.some((s) => s.id === c.terpilih)) {
        c.terpilih = null;
        setTerpilih(null);
      }
      setHasil(h);
      setTampil(PER_HALAMAN);
      gambar();
      if (paskan) paskanKeHasil();
    } catch (e) {
      if ((e as Error).name !== "AbortError") setGalat("Data lahan gagal dimuat. Geser peta sedikit atau tekan Apply Filters untuk mencoba lagi.");
    } finally {
      if (c.pembatal === pembatal) setMemuat(false);
    }
  };

  const saatPetaPindah = () => {
    const c = r.current;
    const peta = c.peta;
    if (!peta) return;
    const z = peta.getZoom();
    const p = peta.getCenter();
    const b = peta.getBounds();
    setZoom(z);
    setKotak([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]);
    tulisAlamat();
    if (c.zoomGambar !== z) gambar();
    if (c.bukaNanti) {
      c.penanda.get(c.bukaNanti)?.openPopup();
      c.bukaNanti = null;
    }
    if (Date.now() < c.diamSampai || c.jendelaBuka || modeSaring(c.nilai) || z < ZOOM_MIN_MUAT) return;
    // Muat ulang hanya bila zoom berganti atau pusat sudah bergeser cukup jauh dari muatan terakhir.
    if (c.muatTerakhir.zoom === z && jarakMeter(c.muatTerakhir, p) < radiusZoom(z) * 0.35) return;
    window.clearTimeout(c.tunda);
    c.tunda = window.setTimeout(() => void muat(false), 450);
  };

  useEffect(() => {
    let batal = false;
    const c = r.current;
    void import("leaflet").then((L) => {
      if (batal || !wadahPeta.current) return;
      const peta = L.map(wadahPeta.current, { zoomControl: false, minZoom: 4, maxZoom: 19 }).setView([pusat.lat, pusat.lng], zoomAwal);
      L.control.zoom({ position: "topright" }).addTo(peta);
      peta.attributionControl.setPosition("bottomleft");
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(peta);
      c.L = L;
      c.peta = peta;
      c.lapisan = L.layerGroup().addTo(peta);
      peta.on("moveend", saatPetaPindah);
      peta.on("popupopen", () => { c.jendelaBuka = true; });
      peta.on("popupclose", () => { c.jendelaBuka = false; });
      // Geseran pengguna menutup jendela penanda, supaya lahan di area baru bisa dimuat.
      peta.on("dragstart", () => peta.closePopup());
      gambar();
      const b = peta.getBounds();
      setKotak([b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]);
      if (c.hasil.mode === "saring" && !adaPusat) paskanKeHasil();
    });
    return () => {
      batal = true;
      window.clearTimeout(c.tunda);
      c.pembatal?.abort();
      c.peta?.remove();
      c.peta = undefined;
      c.lapisan = undefined;
      c.lokasi = undefined;
      c.penanda.clear();
    };
    // Peta dibuat sekali; letak awal dan data awal hanya dipakai saat itu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lebar layar: di bawah 992px daftar menjadi laci yang menutupi peta.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 991.98px)");
    const perbarui = () => { setPonsel(mq.matches); if (!mq.matches) setBukaDaftar(false); };
    perbarui();
    mq.addEventListener("change", perbarui);
    return () => mq.removeEventListener("change", perbarui);
  }, []);

  useEffect(() => {
    if (!bukaDaftar) return;
    const tutup = (e: KeyboardEvent) => { if (e.key === "Escape") setBukaDaftar(false); };
    document.addEventListener("keydown", tutup);
    return () => document.removeEventListener("keydown", tutup);
  }, [bukaDaftar]);

  // Ukuran wadah peta berubah saat daftar dilipat; Leaflet perlu diberi tahu setelah transisi selesai.
  useEffect(() => {
    const t = window.setTimeout(() => r.current.peta?.invalidateSize(), 320);
    return () => window.clearTimeout(t);
  }, [lipat]);

  const semua = useMemo(() => hasil.spbu.flatMap((s) => s.lahan.map((l) => ({ s, l }))), [hasil]);

  // SPBU yang dipilih lewat penanda: kartunya dimunculkan (bila belum) lalu digulir ke tampilan.
  useEffect(() => {
    if (!terpilih) return;
    const urutan = semua.findIndex((x) => x.s.id === terpilih);
    if (urutan >= tampil) { setTampil(urutan + PER_HALAMAN); return; }
    wadahDaftar.current?.querySelector(`[data-spbu="${CSS.escape(terpilih)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [terpilih, tampil, semua]);

  const tampak = useMemo(() => {
    if (!kotak) return hasil.lahan;
    const [sel, bar, uta, tim] = kotak;
    return hasil.spbu.filter((s) => s.lat >= sel && s.lat <= uta && s.lng >= bar && s.lng <= tim).reduce((n, s) => n + s.lahan.length, 0);
  }, [hasil, kotak]);

  const terapkan = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const isi = new FormData(e.currentTarget);
    const baru = Object.fromEntries(KUNCI_SARING.map((k) => [k, String(isi.get(k) ?? "").trim()])) as NilaiSaring;
    r.current.nilai = baru;
    setNilai(baru);
    tulisAlamat();
    void muat(modeSaring(baru));
  };

  const reset = () => {
    r.current.nilai = KOSONG;
    setNilai(KOSONG);
    setVersiForm((v) => v + 1);
    tulisAlamat();
    void muat(false);
  };

  const keLokasiSaya = () => {
    if (!navigator.geolocation) return setPesanLokasi("Peramban ini tidak mendukung lokasi.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const c = r.current;
        if (!c.L || !c.peta) return;
        const titik: [number, number] = [p.coords.latitude, p.coords.longitude];
        c.lokasi?.remove();
        c.lokasi = c.L.circleMarker(titik, { radius: 7, color: "#fff", weight: 2, fillColor: "#0d6efd", fillOpacity: 1 }).addTo(c.peta).bindTooltip("Lokasi Anda");
        c.peta.setView(titik, Math.max(c.peta.getZoom(), 15));
        setPesanLokasi("");
        setBukaDaftar(false);
      },
      () => setPesanLokasi("Lokasi tidak diizinkan. Izinkan akses lokasi di peramban, lalu coba lagi."),
    );
  };

  const saring = hasil.mode === "saring";
  const adaSaringan = KUNCI_SARING.some((k) => nilai[k] !== "");
  const perluPerbesar = !saring && zoom < ZOOM_MIN_MUAT;
  const kembali = new URLSearchParams(KUNCI_SARING.filter((k) => nilai[k] !== "").map((k) => [k, nilai[k]]));
  const lahan = hasil.lahan.toLocaleString("id-ID");
  let ringkasan: string;
  if (perluPerbesar) ringkasan = PESAN_PERBESAR;
  else if (hasil.lahan === 0) ringkasan = saring || adaSaringan ? "Tidak ada lahan yang sesuai filter" : "Tidak ada lahan di area ini";
  else if (saring) ringkasan = `${lahan} lahan sesuai pencarian`;
  else if (tampak === 0) ringkasan = `${lahan} lahan dimuat, tidak ada di area yang terlihat`;
  else if (tampak < hasil.lahan) ringkasan = `${tampak.toLocaleString("id-ID")} dari ${lahan} lahan di area ini`;
  else ringkasan = `${lahan} lahan di area ini`;
  const daftarTersembunyi = ponsel ? !bukaDaftar : lipat;

  return (
    <div className="relative flex h-full overflow-hidden bg-white">
      {ponsel && bukaDaftar && <div className="fixed inset-0 z-[1005] bg-black/40" onClick={() => setBukaDaftar(false)} aria-hidden="true" />}
      <aside
        id="daftar-peta" aria-label="Pencarian dan daftar lahan" inert={daftarTersembunyi}
        className={cx(
          "flex flex-col bg-white transition-[transform,width,margin] duration-300",
          "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-[1010] max-lg:w-[min(420px,100vw)] max-lg:shadow-melayang",
          "lg:w-[420px] lg:shrink-0 lg:border-r lg:border-garis",
          bukaDaftar ? "max-lg:translate-x-0" : "max-lg:-translate-x-full",
          lipat && "lg:-ml-[420px]",
        )}>
        <div className="flex items-center gap-3 border-b border-garis px-4 py-3">
          <Link href={`/list/lahan${kembali.size > 0 ? `?${kembali}` : ""}`} title="Kembali ke daftar" aria-label="Kembali ke daftar lahan"
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-laut text-white hover:bg-biru-tua">
            <Ikon nama="arrow-left" />
          </Link>
          <img src="/assets/BrightSpace.webp" alt="Brightspace" className="h-9 w-auto" />
          <button type="button" className="ml-auto flex size-10 items-center justify-center rounded-full text-xl text-abu hover:bg-black/5 lg:hidden" aria-label="Tutup daftar" onClick={() => setBukaDaftar(false)}>
            <Ikon nama="x-lg" />
          </button>
        </div>

        <form className="border-b border-garis px-4 py-3" onSubmit={terapkan} key={versiForm}>
          <h1 className="mb-3 text-[15px] font-bold">Pencarian Lahan</h1>
          <div className="mb-2 grid grid-cols-5 gap-2">
            <input type="text" name="NoSPBU" defaultValue={nilai.NoSPBU} className={cx(isianKecil, "col-span-3")} placeholder="Nama atau No.SPBU / Kode Lahan" aria-label="Nama atau nomor SPBU, atau kode lahan" />
            <select name="IdKota" defaultValue={nilai.IdKota} className={cx(pilihKecil, "col-span-2")} aria-label="Wilayah">
              <option value="">Pilih Wilayah</option>
              {kota.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
            </select>
          </div>
          <div className="mb-2 grid grid-cols-[1fr_1.3fr_1.15fr] gap-2">
            <select name="TypePeriod" defaultValue={nilai.TypePeriod} className={pilihKecil} aria-label="Periode">
              <option value="">Periode</option><option value="2">Bulanan</option><option value="1">Tahunan</option>
            </select>
            <select name="IdPosisiLahan" defaultValue={nilai.IdPosisiLahan} className={pilihKecil} aria-label="Tipe bangunan">
              <option value="">Tipe Bangunan</option><option value="IN">Ruangan / Bangunan</option><option value="OU">Tanah Kosong</option>
            </select>
            <select name="IdTersewa" defaultValue={nilai.IdTersewa} className={pilihKecil} aria-label="Status lahan">
              <option value="">Status Lahan</option><option value="1">Semua Lahan</option><option value="2">Hanya Tersedia</option><option value="3">Akan Tersedia</option><option value="4">Perlu Konfirmasi</option>
            </select>
          </div>
          <div className="mb-2 grid grid-cols-[1fr_88px_88px] items-center gap-2 text-sm">
            <span>Luas Lahan (m²)</span>
            <input type="text" inputMode="decimal" name="MinLuas" defaultValue={nilai.MinLuas} className={isianKecil} placeholder="Min" aria-label="Luas lahan minimum" />
            <input type="text" inputMode="decimal" name="MaxLuas" defaultValue={nilai.MaxLuas} className={isianKecil} placeholder="Max" aria-label="Luas lahan maksimum" />
          </div>
          <div className="mb-3 grid grid-cols-[1fr_88px_88px] items-center gap-2 text-sm">
            <span>Harga Sewa (Rp)</span>
            <input type="text" inputMode="numeric" name="MinHarga" defaultValue={nilai.MinHarga} className={isianKecil} placeholder="Min" aria-label="Harga sewa minimum" />
            <input type="text" inputMode="numeric" name="MaxHarga" defaultValue={nilai.MaxHarga} className={isianKecil} placeholder="Max" aria-label="Harga sewa maksimum" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={cx(tombol.biru, "px-3 py-1.5 text-sm")} onClick={keLokasiSaya}><Ikon nama="geo-alt-fill" /> Ke Lokasi Saya</button>
            {adaSaringan && <button type="button" className={cx(tombol.garis, "px-3 py-1.5 text-sm")} onClick={reset}>Reset</button>}
            <button type="submit" className={cx(tombol.biru, "ml-auto px-5 py-1.5 text-sm font-bold")}>Apply Filters</button>
          </div>
          {pesanLokasi && <p className="mt-2 text-xs text-bahaya" role="alert">{pesanLokasi}</p>}
        </form>

        <div className="border-b border-garis px-4 py-2.5 text-[13px] text-[#475569]">
          <p className="text-[13px]" id="ringkasan-peta" aria-live="polite">{ringkasan}</p>
          {hasil.terpotong && !perluPerbesar && <p className="mt-0.5 text-xs text-abu">Hanya {hasil.spbu.length} SPBU terdekat dari pusat peta yang dimuat. Perbesar peta atau persempit pencarian untuk melihat yang lain.</p>}
          {galat && <p className="mt-1 text-xs text-bahaya" role="alert">{galat}</p>}
        </div>

        <div ref={wadahDaftar} className="min-h-0 flex-1 overflow-y-auto" aria-busy={memuat}>
          {semua.slice(0, tampil).map(({ s, l }) => {
            const aktif = s.id === terpilih;
            return (
              <article key={l.id} data-spbu={s.id} className={cx("flex gap-3 border-b border-garis p-3 transition-colors", aktif ? "bg-[#e8f2fb]" : "hover:bg-[#f6f9fc]")}>
                <div className="relative h-[92px] w-[104px] shrink-0 overflow-hidden rounded-md bg-[#f0f0f0]">
                  <img src={fotoUrl(l.foto, true)} alt="" loading="lazy" className="size-full object-cover" />
                  <span className={cx("absolute bottom-1 left-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white", warnaTeksStatus(l.status))}>{l.status}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-bold">
                    <button type="button" className="max-w-full truncate text-left hover:text-biru" onClick={() => pilihSpbu(s.id, true)} title="Lihat di peta">
                      <Ikon nama="building" className="mr-1" />{s.nomor}<span className="sr-only">, lahan {l.kode}: lihat di peta</span>
                    </button>
                  </h2>
                  <p className="truncate text-xs"><span className="text-abu">Kode Lahan</span> {l.kode}</p>
                  <p className="truncate text-xs text-abu">{s.alamat}</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-[#495057]">
                    <span><Ikon nama="rulers" /> {l.luas ?? "-"} m²</span>
                    <span><Ikon nama="lightning" /> {l.daya ?? "-"} w</span>
                    {l.periode && <span><Ikon nama="clock" /> {l.periode}</span>}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-bold text-laut"><Ikon nama="cash-coin" className="mr-1" />{l.harga ? rupiahTitik(l.harga) : <span className="font-normal text-abu">Harga belum tercatat</span>}</p>
                    <div className="flex shrink-0 gap-1.5">
                      <Link href={urlSpbu(s.id)} className={cx(tombol.garis, "px-2 py-1 text-xs")} title="Detail SPBU" aria-label={`Detail SPBU ${s.nomor}`}><Ikon nama="building-fill" /></Link>
                      <Link href={urlLahan(s.id, l.id)} className={cx(tombol.biru, "px-3 py-1 text-xs")} aria-label={`Detail lahan ${l.kode}`}>Detail</Link>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
          {semua.length > tampil && (
            <div className="p-3 text-center">
              <button type="button" className={cx(tombol.garis, "px-4 py-1.5 text-sm")} onClick={() => setTampil((t) => t + PER_HALAMAN)}>
                Tampilkan {Math.min(PER_HALAMAN, semua.length - tampil)} lahan berikutnya
              </button>
            </div>
          )}
          {semua.length === 0 && !memuat && (
            <p className="px-6 py-10 text-center text-sm text-abu">
              {perluPerbesar ? "Perbesar peta untuk melihat lahan." : saring || adaSaringan ? "Longgarkan filter, atau tekan Reset." : "Geser peta ke area lain atau perkecil tampilan."}
            </p>
          )}
        </div>
      </aside>

      <section className="relative isolate z-0 min-w-0 flex-1" aria-label="Peta lahan">
        <div ref={wadahPeta} className="size-full bg-[#e5e3df]" />
        <button type="button" onClick={() => setLipat((v) => !v)} aria-expanded={!lipat} aria-controls="daftar-peta"
          title={lipat ? "Tampilkan daftar" : "Sembunyikan daftar"} aria-label={lipat ? "Tampilkan daftar" : "Sembunyikan daftar"}
          className="absolute top-1/2 left-0 z-[1001] hidden h-16 w-5 -translate-y-1/2 items-center justify-center rounded-r-md bg-laut text-white hover:bg-biru-tua lg:flex">
          <Ikon nama={lipat ? "chevron-right" : "chevron-left"} className="text-xs" />
        </button>
        {(memuat || perluPerbesar) && (
          <div className="pointer-events-none absolute top-3 left-1/2 z-[1001] max-w-[calc(100%-110px)] -translate-x-1/2 rounded-full bg-malam/90 px-4 py-1.5 text-center text-xs text-white shadow-kartu" role="status">
            {perluPerbesar ? PESAN_PERBESAR : "Memuat data lahan…"}
          </div>
        )}
        <button type="button" onClick={() => setBukaDaftar(true)} aria-expanded={bukaDaftar} aria-controls="daftar-peta"
          className={cx(tombol.biru, "absolute bottom-16 left-1/2 z-[1001] -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-bold shadow-melayang lg:hidden")}>
          <Ikon nama="list-ul" /> Lihat Daftar
        </button>
      </section>
    </div>
  );
}
