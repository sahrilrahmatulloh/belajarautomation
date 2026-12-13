import { ComponentType } from "react";
import { LucideIcon } from "lucide-react";

// Ikon menu: ikon lucide, atau komponen gambar dengan props yang sama (mis. logo MeowBank).
export type NavIcon = LucideIcon | ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

export interface NavItem {
  label: string;
  icon: NavIcon;
  // Kosong untuk menu yang belum tersedia.
  href?: string;
  comingSoon?: boolean;
  // Judul kelompok; item pertama sebuah kelompok menampilkannya di atas menu.
  group?: string;
}
