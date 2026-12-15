import { expect, test } from "../fixtures/auth";
import { MOCK_STUDENT, MockPublicUser, mockSupabase, signInWithMock } from "../fixtures/supabaseMock";
import { LeaderboardPage } from "../pages/LeaderboardPage";
import { PublicProfilePage } from "../pages/PublicProfilePage";

// Leaderboard akun sungguhan dan profil publik yang bisa dibuka dari barisnya (PRD FR-06, FR-13).

const OTHERS: MockPublicUser[] = [
  { id: "00000000-0000-4000-8000-0000000000a1", username: "sari_qa", name: "Sari Wulandari", bio: "Belajar Playwright tiap pagi.", avatarId: "oyen" },
  { id: "00000000-0000-4000-8000-0000000000a2", username: "budi_test", name: "Budi Santoso", avatarId: "mochi" },
];

test.describe("Leaderboard akun Supabase", () => {
  test("menampilkan akun sungguhan, termasuk diri sendiri", async ({ page }) => {
    await mockSupabase(page, { others: OTHERS });
    await signInWithMock(page, MOCK_STUDENT);
    const leaderboard = new LeaderboardPage(page);

    await leaderboard.goto();
    await leaderboard.globalTab.click();

    await expect(leaderboard.topList).toHaveCount(3);
    await expect(leaderboard.topList.filter({ hasText: "Sari Wulandari" })).toBeVisible();
    await expect(leaderboard.topList.filter({ hasText: "Budi Santoso" })).toBeVisible();
    await expect(leaderboard.topList.filter({ hasText: "Kamu" })).toContainText(MOCK_STUDENT.name);
  });

  test("mengklik baris membuka profil publik pengguna tersebut", async ({ page }) => {
    await mockSupabase(page, { others: OTHERS });
    await signInWithMock(page, MOCK_STUDENT);
    const leaderboard = new LeaderboardPage(page);
    await leaderboard.goto();
    await leaderboard.globalTab.click();

    await leaderboard.topList.getByRole("link", { name: /Sari Wulandari.*lihat profil$/ }).click();

    await expect(page).toHaveURL("/u/sari_qa");
    const profile = new PublicProfilePage(page, "sari_qa");
    await expect(profile.name).toHaveText("Sari Wulandari");
    await expect(profile.main).toContainText("@sari_qa");
    await expect(profile.main).toContainText("Belajar Playwright tiap pagi.");
    await expect(profile.main.getByRole("img", { name: "Avatar Oyen" })).toBeVisible();
  });

  test("posisi di luar 50 besar diambil dari snapshot server, lengkap dengan jumlah peserta", async ({ page }) => {
    // Server hanya mengirim 50 teratas; 60 peserta lain ber-XP di atas pengguna (PRD FR-06, 7.9).
    const crowd: MockPublicUser[] = Array.from({ length: 60 }, (_, index) => ({
      id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`,
      username: `peserta_${index}`,
      name: `Peserta ${index}`,
      totalXp: 100 + index,
    }));
    await mockSupabase(page, { others: crowd });
    await signInWithMock(page, MOCK_STUDENT);
    const leaderboard = new LeaderboardPage(page);
    await leaderboard.goto();

    for (const tab of [leaderboard.rankTab, leaderboard.globalTab]) {
      await tab.click();
      await expect(leaderboard.positionCard).toContainText("#61");
      await expect(leaderboard.jumpButton).toHaveCount(0);
      await expect(page.getByText(/dari 50 teratas · 61 peserta/)).toBeVisible();
      // 10 peringkat teratas di halaman 1, ditambah baris pengguna yang disematkan di bawahnya.
      await expect(leaderboard.topList).toHaveCount(11);
      await expect(leaderboard.topList.last()).toContainText(MOCK_STUDENT.name);
      await expect(leaderboard.topList.last()).toContainText("61");
      await expect(leaderboard.topList.first()).toContainText("Peserta 59");
    }
  });

  test("profil akun yang tidak ada menampilkan Profil tidak ditemukan", async ({ page }) => {
    await mockSupabase(page, { others: OTHERS });
    await signInWithMock(page, MOCK_STUDENT);

    await page.goto("/u/tidak_ada_orangnya");

    await expect(page.getByRole("heading", { level: 1, name: "Profil tidak ditemukan" })).toBeVisible();
  });
});

test.describe("Leaderboard akun demo", () => {
  test.use({ role: "user" });

  test("baris peserta dummy juga bisa diklik untuk membuka profilnya", async ({ page }) => {
    const leaderboard = new LeaderboardPage(page);
    await leaderboard.goto();

    const firstLink = leaderboard.topList.first().getByRole("link");
    const href = await firstLink.getAttribute("href");
    expect(href).toMatch(/^\/u\/.+/);
    await firstLink.click();

    await expect(page).toHaveURL(href!);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
