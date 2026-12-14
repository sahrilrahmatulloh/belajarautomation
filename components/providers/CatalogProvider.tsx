"use client";

import { CatalogItemOverrides, CatalogOverrides, setCatalogItemOverrides, setCatalogOverrides } from "@/lib/catalog";

// Mengisi status katalog dari database (dibaca root layout di server) sebelum komponen lain
// dirender, agar getCourses(), getRoadmaps(), dan getChallenges() di browser sama dengan halaman
// server (PRD FR-16 G).
export default function CatalogProvider({ overrides, items, children }: { overrides: CatalogOverrides; items: CatalogItemOverrides; children: React.ReactNode }) {
  setCatalogOverrides(overrides);
  setCatalogItemOverrides(items);
  return children;
}
