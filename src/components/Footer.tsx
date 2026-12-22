import Link from "next/link";
import Ikon from "./Ikon";
import KelompokTautan from "./KelompokTautan";

const butir = "pb-2.5 text-sm";
const tautan = "text-white hover:underline";
const SOSIAL = ["facebook", "instagram", "tiktok", "twitter-x", "youtube"];

export default function Footer() {
  return (
    <footer className="bg-dongker pt-[60px] text-white">
      <div className="wadah">
        <div className="grid gap-x-12 gap-y-5 md:grid-cols-12 lg:gap-y-12">
          <div className="md:col-span-12 lg:col-span-4">
            <img alt="Pertamina" src="/assets/pertamina-white.svg" width={200} />
            <h5 className="mt-4 mb-2 text-xl font-semibold">Pertamina Brightspace</h5>
            <p className="mb-4">Platform pencarian lokasi usaha di SPBU Pertamina</p>
            <div className="flex gap-[15px]">
              {SOSIAL.map((s) => (
                <span key={s} className="text-xl" title="Tautan media sosial hanya ada di situs resmi"><Ikon nama={s} /></span>
              ))}
            </div>
          </div>
          <div className="md:col-span-4 lg:col-span-2">
            <KelompokTautan judul="Tautan">
              <li className={butir}><Link className={tautan} href="/">Home</Link></li>
              <li className={butir}><Link className={tautan} href="/explore">Explore</Link></li>
              <li className={butir}><Link className={tautan} href="/about">About</Link></li>
              <li className={butir}><button type="button" data-buka-login className={tautan}>Registrasi Tenant</button></li>
            </KelompokTautan>
          </div>
          <div className="md:col-span-4 lg:col-span-2">
            <KelompokTautan judul="Situs Terkait">
              <li className={butir}><a className={tautan} href="https://pertamina.com/" target="_blank" rel="noreferrer">Pertamina (persero)</a></li>
              <li className={butir}><a className={tautan} href="https://pertaminapatraniaga.com/" target="_blank" rel="noreferrer">Pertamina Patra Niaga</a></li>
              <li className={butir}><a className={tautan} href="https://mypertamina.id/" target="_blank" rel="noreferrer">My Pertamina</a></li>
              <li className={butir}><button type="button" data-buka-login className={tautan}>Kemitraan Patra Niaga</button></li>
            </KelompokTautan>
          </div>
          <div className="md:col-span-12 lg:col-span-4">
            <h6 className="mb-2 font-bold">Kontak</h6>
            <p className="mb-4">Gedung Wisma Tugu II Lt. 2 Jl. HR. Rasuna Said Kav. C7-9 Setiabudi, Kuningan, Jakarta Selatan</p>
            <p className="mb-4">Email : pcc135@pertamina.com</p>
            <a target="_blank" rel="noreferrer" title="Whistle Blowing System" href="https://pertaminaclean.tipoffs.info/"
              className="inline-flex items-center gap-2 rounded-full border border-abu py-1 pr-4 pl-1.5 text-white hover:bg-white/10">
              <svg width="30" height="30" viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <rect width="30" height="30" rx="15" fill="#99AF32"></rect>
                <path d="M16.6667 16.6667V10M16.6667 16.6667L21.7519 19.5725C22.0853 19.763 22.5 19.5223 22.5 19.1384V7.52827C22.5 7.14435 22.0853 6.90367 21.7519 7.09414L16.6667 10M16.6667 16.6667H10.8333C8.99238 16.6667 7.5 15.1743 7.5 13.3333C7.5 11.4924 8.99238 10 10.8333 10H16.6667" stroke="white" strokeWidth="1.66667"></path>
                <path d="M11.4643 21.0834L10.8333 16.6667H14.1667L14.731 20.6167C14.873 21.6107 14.1017 22.5 13.0976 22.5C12.2765 22.5 11.5804 21.8962 11.4643 21.0834Z" stroke="white" strokeWidth="1.66667"></path>
              </svg>
              <span className="leading-tight">
                <span className="block text-xs">Whistle Blowing System</span>
                <span className="block text-[8.3px]">https://pertaminaclean.tipoffs.info</span>
              </span>
            </a>
          </div>
        </div>
      </div>
      <div className="mt-5 bg-dongker-tua py-[30px] max-sm:text-center">
        <div className="wadah relative">
          <p>© 2025 Pertamina Patra Niaga. All Rights Reserved. Kebijakan Privasi</p>
          <img alt="Energizing You" src="/assets/energizing-white.webp" className="w-[200px] max-sm:mx-auto max-sm:mt-2.5 sm:absolute sm:-top-[5px] sm:right-3" />
        </div>
      </div>
    </footer>
  );
}
