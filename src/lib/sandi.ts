/**
 * Bagian akun replika yang murni (hanya node:crypto), supaya dipakai bersama oleh aplikasi, skrip pembuat akun uji,
 * dan `npm test`. Password dibuat sistem, tidak dipilih pengguna, dan yang disimpan hanya hash scrypt-nya.
 */
import crypto from "node:crypto";

export const DOMAIN_REPLIKA = "brightspace.test";

/** Password acak tanpa huruf dan angka yang mudah tertukar: tiga kelompok empat karakter. */
export function buatSandi(): string {
  const abjad = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const huruf = [...crypto.randomBytes(12)].map((b) => abjad[b % abjad.length]).join("");
  return `${huruf.slice(0, 4)}-${huruf.slice(4, 8)}-${huruf.slice(8, 12)}`;
}

/** Huruf besar-kecil dan tanda hubung tidak dibedakan, supaya password mudah diketik ulang. */
export const rapikanSandi = (sandi: string): string => sandi.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const buatGaram = (): string => crypto.randomBytes(16).toString("hex");
export const hashSandi = (sandi: string, garam: string): string => crypto.scryptSync(rapikanSandi(sandi), garam, 64).toString("hex");

export const rapikanEmail = (email: string): string => email.trim().toLowerCase();
export const emailSah = (email: string): boolean => email.length <= 80 && /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email);

/** Email akun bawaan (admin pertama, akun uji): nama pengguna di domain replika, yang tidak bisa menerima surat. */
export const emailDariNamaPengguna = (username: string): string => `${username}@${DOMAIN_REPLIKA}`;
