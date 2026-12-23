import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Formulir yang membawa berkas (lampiran pesan, dokumen kontrak, salinan bertanda tangan) dikirim lewat Server Action.
  // Batas bawaan 1 MB lebih kecil daripada batas berkas aplikasi (10 MB, FILE_MAX_BYTES); isi berkas tetap diperiksa di server.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Replika lokal: jangan diindeks mesin pencari bila suatu saat terpasang di server.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
};

export default nextConfig;
