import { Keyboard } from "lucide-react";

import FeatureBanner from "@/components/common/FeatureBanner";

// Semua keterangan fitur berada di popup (i), bukan kotak terpisah di halaman (PRD FR-12).
export default function MeowTypeBanner() {
  return (
    <FeatureBanner
      icon={<Keyboard />}
      title="MeowType"
      description={[
        "Game mengetik kode QA Automation. Asah kecepatan dan ketepatan mengetik kode; nilai terbaikmu setiap hari menjadi XP, maksimal 30 XP per minggu.",
        "Typo, huruf yang terlewat, dan teks yang belum selesai saat waktu habis mengurangi nilai. Spasi di awal baris diisi otomatis.",
      ]}
    />
  );
}
