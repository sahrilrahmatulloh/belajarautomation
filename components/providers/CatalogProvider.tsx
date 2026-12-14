"use client";

import { CatalogOverrides, setCatalogOverrides } from "@/lib/catalog";

// Mengisi status katalog dari database (dibaca root layout di server) sebelum komponen lain
// dirender, agar getCourses() di browser sama dengan halaman server (PRD FR-16 G).
export default function CatalogProvider({ overrides, children }: { overrides: CatalogOverrides; children: React.ReactNode }) {
  setCatalogOverrides(overrides);
  return children;
}
