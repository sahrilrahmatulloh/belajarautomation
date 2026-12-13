// MeowBank (demo): bank digital tiruan untuk latihan testing, situs terpisah dari belajarautomation
// (PRD FR-17). Halaman ini hanya informasi dan tautan; tidak ada login atau data bersama.

export const MEOWBANK_URL = "https://meowbank.vercel.app";
export const MEOWBANK_API_DOCS_URL = `${MEOWBANK_URL}/api/docs`;
export const MEOWBANK_SCENARIOS_URL = `${MEOWBANK_URL}/latihan`;

export const MEOWBANK_ICON = "/meowbank/meowbank-icon.webp";
export const MEOWBANK_LOGO = "/meowbank/logo-meowbank.webp";

export const MEOWBANK_PASSWORD = "meow123";
export const MEOWBANK_OTP = "123456";

export interface MeowBankAccount {
  username: string;
  behavior: string;
}

// Akun demo di MeowBank; semuanya memakai MEOWBANK_PASSWORD.
export const MEOWBANK_ACCOUNTS: MeowBankAccount[] = [
  { username: "kimi", behavior: "Akun normal dengan saldo cukup, penerima favorit, dan riwayat mutasi" },
  { username: "oyen", behavior: "Saldo kecil, untuk menguji saldo tidak cukup" },
  { username: "mochi", behavior: `Wajib OTP setiap login (kode demo ${MEOWBANK_OTP})` },
  { username: "domino", behavior: "Akun terkunci, login selalu ditolak" },
  { username: "mendung", behavior: "Setiap aksi lambat sekitar 3 detik, untuk latihan wait" },
];

export interface MeowBankPractice {
  title: string;
  description: string;
}

export const MEOWBANK_PRACTICES: MeowBankPractice[] = [
  {
    title: "Test manual dan bug report",
    description: "Susun test case untuk login, transfer, dan mutasi, lalu laporkan temuanmu dengan rapi.",
  },
  {
    title: "Automation UI",
    description: "Latih locator, assertion, form, tabel, OTP, unduh file, dan tampilan mobile dengan Playwright.",
  },
  {
    title: "API testing",
    description: "Uji REST API lengkap dengan token, CRUD penerima, pagination, kode status, dan idempotensi.",
  },
  {
    title: "Mode Latihan",
    description: "Nyalakan mode bug, jaringan lambat, atau error acak untuk latihan eksploratif dan retry.",
  },
];

export const MEOWBANK_FEATURES = [
  "Login dengan OTP demo",
  "Saldo dan aktivitas terakhir",
  "Transfer ke sesama MeowBank dan ke FishBank",
  "Bukti transfer PDF",
  "Mutasi dengan filter dan unduh CSV",
  "Penerima favorit",
  "Reset data kapan saja",
];
