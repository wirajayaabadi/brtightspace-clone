// Menjalankan aplikasi pada database uji lokal (brightspace_test) apa adanya, di port 3223, untuk melihat
// hasil pekerjaan yang belum dipasang pada database cloud. Tidak mengosongkan database dan tidak menyentuh
// server dev di port 3220 maupun database cloud.
// Pakai: npm run start:lokal   (perlu build yang ada: `npm run build`, atau jalankan uji peramban lebih dulu)
// Isi database adalah keadaan yang ditinggalkan uji terakhir. Akun: akun sintetis pada var/akun-sintetis.txt.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { databaseUrl } from "./db/db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT_UJI ?? 3223);
const url = databaseUrl(true);
// Pengaman: skrip ini hanya untuk database uji lokal.
const target = new URL(url);
if (!/\/brightspace_test$/.test(target.pathname) || !["127.0.0.1", "localhost"].includes(target.hostname)) throw new Error("DATABASE_URL_TEST harus menunjuk database brightspace_test pada mesin ini.");
if (!fs.existsSync(path.join(ROOT, ".next/BUILD_ID"))) throw new Error("Belum ada build. Jalankan `npm run build` lebih dulu.");

const env = { ...process.env, DATABASE_URL: url, APP_BASE_URL: `http://localhost:${PORT}`, FILE_STORAGE: "disk", FILE_STORAGE_DIR: path.join(ROOT, "var/files-test") };
console.log(`Aplikasi pada database uji lokal: http://localhost:${PORT}  (Ctrl+C untuk berhenti)`);
const server = spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(PORT)], { cwd: ROOT, env, stdio: "inherit" });
for (const sinyal of ["SIGINT", "SIGTERM"]) process.once(sinyal, () => server.kill());
server.on("exit", (kode) => process.exit(kode ?? 0));
