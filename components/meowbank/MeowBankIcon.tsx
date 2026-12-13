import Image from "next/image";

import { MEOWBANK_ICON } from "@/data/meowbank";

// Logo MeowBank sebagai ikon menu, dengan ukuran sama seperti ikon lucide di sidebar.
export default function MeowBankIcon({ size = 18, className = "" }: { size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }) {
  return <Image src={MEOWBANK_ICON} alt="" aria-hidden="true" width={size} height={size} className={`shrink-0 object-contain ${className}`} />;
}
