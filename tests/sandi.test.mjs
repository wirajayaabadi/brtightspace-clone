// Uji bagian akun yang murni: password buatan sistem, hash, dan pemeriksaan email. Jalankan: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { buatGaram, buatSandi, DOMAIN_REPLIKA, emailDariNamaPengguna, emailSah, hashSandi, rapikanEmail, rapikanSandi } from "../src/lib/sandi.ts";

test("password buatan sistem: tiga kelompok empat karakter, tanpa karakter yang mudah tertukar", () => {
  const dibuat = new Set();
  for (let i = 0; i < 200; i++) {
    const s = buatSandi();
    assert.match(s, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    dibuat.add(s);
  }
  assert.equal(dibuat.size, 200);
});

test("huruf besar-kecil, spasi, dan tanda hubung tidak dibedakan saat masuk", () => {
  assert.equal(rapikanSandi("abcd-efgh-2345"), "ABCDEFGH2345");
  assert.equal(rapikanSandi(" ABCD efgh 2345 "), "ABCDEFGH2345");
  const garam = buatGaram();
  assert.equal(hashSandi("ABCD-EFGH-2345", garam), hashSandi("abcdefgh2345", garam));
});

test("hash bergantung pada garam dan pada password", () => {
  const a = buatGaram();
  const b = buatGaram();
  assert.notEqual(a, b);
  assert.notEqual(hashSandi("ABCD-EFGH-2345", a), hashSandi("ABCD-EFGH-2345", b));
  assert.notEqual(hashSandi("ABCD-EFGH-2345", a), hashSandi("ABCD-EFGH-2346", a));
  assert.equal(hashSandi("ABCD-EFGH-2345", a).length, 128);
});

test("email dirapikan lalu diperiksa bentuknya", () => {
  assert.equal(rapikanEmail("  Tenant01@Brightspace.TEST "), "tenant01@brightspace.test");
  for (const sah of ["tenant01@brightspace.test", "spbu.3113701@brightspace.test", "a+b@contoh.co.id"]) assert.ok(emailSah(sah), sah);
  for (const tidak of ["", "tenant01", "@brightspace.test", "tenant01@brightspace", "tenant 01@brightspace.test", "Tenant01@brightspace.test", `${"a".repeat(80)}@x.test`])
    assert.ok(!emailSah(tidak), tidak);
});

test("akun bawaan mendapat email dari nama penggunanya, di domain yang tidak bisa didaftarkan", () => {
  assert.equal(DOMAIN_REPLIKA, "brightspace.test");
  assert.equal(emailDariNamaPengguna("admin"), "admin@brightspace.test");
  assert.ok(emailSah(emailDariNamaPengguna("penilai.satu")));
});
