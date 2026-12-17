"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Power, PowerOff } from "lucide-react";

import IconAction from "@/components/common/IconAction";
import SearchField from "@/components/filters/SearchField";
import { CHALLENGES } from "@/data/challenges";
import { ROADMAPS } from "@/data/roadmap";
import { updateCatalogItemAction, updateCourseCatalogAction } from "@/app/admin/katalog/actions";
import {
  applyCatalog,
  CatalogItemKind,
  catalogItemKey,
  CatalogItemOverrides,
  CatalogOverrides,
  getCatalogItemOverridesSnapshot,
  getCatalogOverridesSnapshot,
  inactiveChallengeSlugs,
  setCatalogItemOverrides,
  setCatalogOverrides,
} from "@/lib/catalog";
import { freeXpTotal, MASTER_XP } from "@/lib/content/catalogRules";
import { isDev } from "@/lib/env";
import { matchesKeyword } from "@/lib/filters";
import { formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";
import { useCatalogFilters } from "@/lib/useUrlFilters";
import { challengeDetailLabel } from "@/lib/challengeHref";
import { CourseCatalogState } from "@/types/AdminPlatform";
import { Course } from "@/types/Course";

import AdminList, { AdminColumn } from "../AdminList";
import ReasonDialog from "../ReasonDialog";

const FILTER_KEYS = ["q", "akses", "katalog"] as const;
const selectClass = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium dark:bg-card";
const fieldClass = "mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal dark:bg-card";

const AVAILABILITY_LABELS = { available: "Tersedia", "coming-soon": "Segera hadir" };
const CONTENT_LABELS = { ready: "Siap", draft: "Draf" };
const ACCESS_LABELS = { free: "Gratis", premium: "Premium" };

// canActivate: roadmap yang belum aktif di repository belum bisa diaktifkan.
type ItemRow = { kind: CatalogItemKind; id: string; title: string; detail: string; active: boolean; canActivate: boolean };

function ItemDialog({ item, onSaved, onClose }: { item: ItemRow; onSaved: (items: CatalogItemOverrides) => void; onClose: () => void }) {
  const [error, setError] = useState("");
  const next = !item.active;

  const save = async (reason: string) => {
    const result = await updateCatalogItemAction(item.kind, item.id, next, reason);
    if (!result.ok) return setError(result.message);
    onSaved(result.items);
  };

  const effect =
    item.kind === "roadmap"
      ? next
        ? "Roadmap kembali bisa dibuka di halaman Roadmap."
        : "Roadmap tampil Segera hadir dan halamannya tidak bisa dibuka."
      : next
        ? "Latihan kembali tampil di modul course-nya dan bisa dikerjakan."
        : `Latihan disembunyikan dari modul course-nya, halamannya tidak bisa dibuka, dan jawabannya tidak dinilai. XP yang sudah didapat tetap.${item.detail.startsWith("Kuis Modul") ? " Modulnya selesai dari lesson saja selama Kuis Modul nonaktif." : ""}`;

  return (
    <ReasonDialog
      title={`${next ? "Aktifkan" : "Nonaktifkan"} ${item.title}?`}
      description={`${effect} Perubahan tercatat di Log Aktivitas Admin.`}
      confirmLabel={next ? "Aktifkan" : "Nonaktifkan"}
      isDestructive={!next}
      error={error}
      onConfirm={(reason) => void save(reason)}
      onClose={onClose}
    />
  );
}

const stateOf = (course: Course): CourseCatalogState => ({ availability: course.availability, contentStatus: course.contentStatus, access: course.access });

function CourseDialog({ course, onSaved, onClose }: { course: Course; onSaved: (overrides: CatalogOverrides) => void; onClose: () => void }) {
  const [form, setForm] = useState(stateOf(course));
  const [error, setError] = useState("");

  const save = async (reason: string) => {
    const result = await updateCourseCatalogAction(course.slug, form, reason);
    if (!result.ok) return setError(result.message);
    onSaved(result.overrides);
  };

  return (
    <ReasonDialog
      title={`Ubah ${course.title}`}
      description="Perubahan langsung berlaku di halaman Belajar dan Roadmap, dan tercatat di Log Aktivitas Admin."
      confirmLabel="Simpan"
      error={error}
      onConfirm={(reason) => void save(reason)}
      onClose={onClose}
    >
      <label className="mt-3 block text-sm font-medium">
        Status katalog
        <select value={form.availability} onChange={(event) => setForm({ ...form, availability: event.target.value as CourseCatalogState["availability"] })} className={fieldClass}>
          <option value="available">Tersedia</option>
          <option value="coming-soon">Segera hadir</option>
        </select>
      </label>
      <label className="mt-3 block text-sm font-medium">
        Status konten
        <select value={form.contentStatus} onChange={(event) => setForm({ ...form, contentStatus: event.target.value as CourseCatalogState["contentStatus"] })} className={fieldClass}>
          <option value="ready">Siap</option>
          <option value="draft">Draf</option>
        </select>
      </label>
      <label className="mt-3 block text-sm font-medium">
        Tingkat akses
        <select value={form.access} onChange={(event) => setForm({ ...form, access: event.target.value as CourseCatalogState["access"] })} className={fieldClass}>
          <option value="free">Gratis</option>
          <option value="premium">Premium</option>
        </select>
      </label>
    </ReasonDialog>
  );
}

// Katalog Belajar untuk akun sungguhan (PRD FR-16 G). Status course, roadmap, dan latihan disimpan di database dan
// langsung dipakai seluruh situs; aturan perubahan ditegakkan di server dan database.
export default function RealCatalogPage() {
  const router = useRouter();
  const { values, search, setSearch, setFilters } = useCatalogFilters(FILTER_KEYS);
  const [overrides, setOverrides] = useState<CatalogOverrides>(() => getCatalogOverridesSnapshot());
  const [items, setItems] = useState<CatalogItemOverrides>(() => getCatalogItemOverridesSnapshot());
  const [editing, setEditing] = useState<Course | null>(null);
  const [editingItem, setEditingItem] = useState<ItemRow | null>(null);

  const allCourses = applyCatalog(overrides);
  const ruleOverrides = Object.fromEntries(allCourses.map((course) => [course.slug, stateOf(course)]));
  const freeXp = freeXpTotal(ruleOverrides, inactiveChallengeSlugs(items));
  const isEnough = freeXp >= MASTER_XP;

  const courses = allCourses.filter(
    (course) =>
      (!values.akses || course.access === values.akses) &&
      (!values.katalog || course.availability === values.katalog) &&
      matchesKeyword(values.q, course.title, course.slug)
  );

  const saved = (next: CatalogOverrides) => {
    const course = editing;
    setOverrides(next);
    setCatalogOverrides(next);
    setEditing(null);
    if (course) notify.success(`Katalog ${course.title} diperbarui.`);
    // Memuat ulang data server (termasuk status katalog di root layout).
    router.refresh();
  };

  const itemSaved = (next: CatalogItemOverrides) => {
    const item = editingItem;
    setItems(next);
    setCatalogItemOverrides(next);
    setEditingItem(null);
    if (item) notify.success(`${item.title} ${item.active ? "dinonaktifkan" : "diaktifkan"}.`);
    router.refresh();
  };

  const itemRows: ItemRow[] = [
    ...ROADMAPS.map((roadmap) => ({
      kind: "roadmap" as const,
      id: roadmap.id,
      title: roadmap.title,
      detail: "Roadmap",
      active: roadmap.status === "active" && items[catalogItemKey("roadmap", roadmap.id)] !== false,
      canActivate: roadmap.status === "active",
    })),
    ...CHALLENGES.map((challenge) => ({
      kind: "latihan" as const,
      id: challenge.slug,
      title: challenge.title,
      detail: challengeDetailLabel(challenge),
      active: items[catalogItemKey("latihan", challenge.slug)] !== false,
      canActivate: true,
    })),
  ];

  const courseColumns: AdminColumn<Course>[] = [
    { header: "Course", cell: (course) => course.title },
    { header: "Status katalog", cell: (course) => AVAILABILITY_LABELS[course.availability] },
    { header: "Status konten", cell: (course) => CONTENT_LABELS[course.contentStatus] },
    { header: "Akses", cell: (course) => ACCESS_LABELS[course.access] },
    {
      header: "Aksi",
      cell: (course) => <IconAction label={`Ubah ${course.title}`} tooltip="Ubah" icon={Pencil} onClick={() => setEditing(course)} />,
    },
  ];

  const itemColumns: AdminColumn<ItemRow>[] = [
    { header: "Nama", cell: (item) => item.title },
    { header: "Jenis", cell: (item) => item.detail },
    { header: "Status", cell: (item) => (item.active ? "Aktif" : item.kind === "roadmap" ? "Nonaktif (Segera hadir)" : "Nonaktif") },
    {
      header: "Aksi",
      cell: (item) =>
        item.active || item.canActivate ? (
          <IconAction
            label={`${item.active ? "Nonaktifkan" : "Aktifkan"} ${item.title}`}
            tooltip={item.active ? "Nonaktifkan" : "Aktifkan"}
            icon={item.active ? PowerOff : Power}
            tone={item.active ? "destructive" : "default"}
            onClick={() => setEditingItem(item)}
          />
        ) : (
          <span className="text-xs text-muted-foreground">Belum siap di repository</span>
        ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Katalog Belajar</h1>
        <p className="mt-1 text-muted-foreground">Status katalog, status konten, dan tingkat akses course, serta status roadmap dan latihan.</p>
      </header>

      <section aria-labelledby="xp-gratis" className="rounded-2xl border border-border bg-card p-5">
        <h2 id="xp-gratis" className="font-bold">XP dari materi gratis</h2>
        <p className="mt-1 text-2xl font-bold">
          {formatNumber(freeXp)} / {formatNumber(MASTER_XP)}
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (freeXp / MASTER_XP) * 100)}%` }} />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {isEnough ? "Rank Master bisa dicapai dari materi gratis." : "Masih di bawah batas rank Master, jadi course gratis tidak bisa dijadikan premium."} Dihitung dari modul course (XP per modul dan bonus course, PRD FR-05) dan latihan yang aktif.
        </p>
      </section>

      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Course hanya bisa dijadikan Tersedia bila sudah punya daftar lesson{isDev ? "." : " dan kontennya Siap."}</li>
        <li>Course fondasi wajib gratis, dan course gratis tidak bisa dijadikan premium setelah ada pengguna yang mempelajarinya.</li>
      </ul>

      <div className="grid gap-3 sm:grid-cols-3">
        <SearchField label="Cari course" value={search} placeholder="Cari judul course..." onChange={setSearch} />
        <select aria-label="Filter akses" value={values.akses} onChange={(event) => setFilters({ akses: event.target.value })} className={selectClass}>
          <option value="">Semua akses</option>
          <option value="free">Gratis</option>
          <option value="premium">Premium</option>
        </select>
        <select aria-label="Filter status katalog" value={values.katalog} onChange={(event) => setFilters({ katalog: event.target.value })} className={selectClass}>
          <option value="">Semua status katalog</option>
          <option value="available">Tersedia</option>
          <option value="coming-soon">Segera hadir</option>
        </select>
      </div>

      {courses.length > 0 ? (
        <AdminList label="course" rows={courses} columns={courseColumns} rowKey={(course) => course.slug} />
      ) : (
        <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">Tidak ada course yang cocok.</p>
      )}

      <section aria-labelledby="roadmap-latihan" className="space-y-3">
        <div>
          <h2 id="roadmap-latihan" className="text-lg font-bold">Roadmap dan Latihan</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Roadmap nonaktif tampil Segera hadir dan tidak bisa dibuka. Latihan nonaktif disembunyikan dari modul course-nya dan tidak dinilai; Kuis Modul tidak bisa dinonaktifkan bila XP materi gratis yang sudah mencapai batas rank Master menjadi kurang dari batas itu, atau selama course-nya Tersedia dan Siap. XP materi gratis dihitung dari modul, Kuis Modul, dan bonus course; side quest tidak dihitung.
          </p>
        </div>
        <AdminList label="roadmap dan latihan" rows={itemRows} columns={itemColumns} rowKey={(item) => catalogItemKey(item.kind, item.id)} />
      </section>

      {editing && <CourseDialog course={editing} onSaved={saved} onClose={() => setEditing(null)} />}
      {editingItem && <ItemDialog item={editingItem} onSaved={itemSaved} onClose={() => setEditingItem(null)} />}
    </div>
  );
}
