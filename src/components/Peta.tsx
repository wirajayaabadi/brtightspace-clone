"use client";
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

/** Peta lokasi SPBU. Situs asli memakai Google Maps; replika memakai Leaflet dengan peta dasar OpenStreetMap. */
export default function Peta({ lat, lng, tinggi = 300, label }: { lat: number; lng: number; tinggi?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let peta: import("leaflet").Map | undefined;
    let batal = false;
    void import("leaflet").then((L) => {
      if (batal || !ref.current) return;
      peta = L.map(ref.current, { scrollWheelZoom: false }).setView([lat, lng], 15);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(peta);
      L.marker([lat, lng], { icon: L.divIcon({ className: "", html: '<div class="penanda-spbu"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) })
        .addTo(peta)
        .bindTooltip(label);
    });
    return () => {
      batal = true;
      peta?.remove();
    };
  }, [lat, lng, label]);
  // `isolate z-0`: lapisan Leaflet (z-index sampai 1000) tidak boleh menimpa navbar dan menu.
  return <div ref={ref} role="img" aria-label={`Peta lokasi ${label}`} className="isolate z-0 w-full rounded-md bg-[#f0f0f0]" style={{ height: tinggi }} />;
}
