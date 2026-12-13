import { expect, test } from "../fixtures/auth";
import { mockSupabase, signInWithMock, uniqueMockAccount } from "../fixtures/supabaseMock";
import { MembershipPage } from "../pages/MembershipPage";

// Halaman Membership menyesuaikan paket aktif akun sungguhan (PRD FR-10, FR-16 E): masa berlaku,
// paket di bawahnya sudah termasuk, dan dari Pro tersedia upgrade ke Premium.

test.describe("Membership sesuai paket aktif", () => {
  test("Premium berbatas waktu: menampilkan masa berlaku dan tanpa tombol beli", async ({ page }) => {
    const account = uniqueMockAccount({ membership: "premium", membershipEndsAt: "2027-01-09T15:58:54Z" });
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);
    const membership = new MembershipPage(page);
    await membership.goto();

    await expect(membership.activePlan).toHaveText("Paket aktif: Premium · berlaku sampai 9 Januari 2027");
    await expect(membership.plan("Premium")).toContainText("Paket kamu saat ini");
    for (const plan of ["Basic", "Pro"]) await expect(membership.plan(plan)).toContainText("Sudah termasuk di paketmu");
    await expect(page.getByRole("main").getByRole("button", { name: /^(Beli|Upgrade)/ })).toHaveCount(0);
  });

  test("Pro Lifetime: Premium ditawarkan sebagai upgrade", async ({ page }) => {
    const account = uniqueMockAccount({ membership: "pro" });
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);
    const membership = new MembershipPage(page);
    await membership.goto();

    await expect(membership.activePlan).toHaveText("Paket aktif: Pro · Lifetime");
    await expect(membership.plan("Basic")).toContainText("Sudah termasuk di paketmu");
    await expect(membership.plan("Pro")).toContainText("Paket kamu saat ini");
    await expect(page.getByRole("button", { name: "Beli Pro", exact: true })).toHaveCount(0);

    await membership.plan("Premium").getByRole("button", { name: "Upgrade ke Premium" }).click();
    await expect(page).toHaveURL("/checkout");
  });

  test("membership dari Admin langsung terlihat tanpa keluar-masuk", async ({ page }) => {
    const account = uniqueMockAccount();
    const supabase = await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);
    const membership = new MembershipPage(page);
    await membership.goto();
    await expect(membership.activePlan).toHaveText("Paket aktif: Basic");

    // Admin memberi Premium saat pengguna masih login.
    supabase.grantMembership(account.id, "premium", "2027-01-09T15:58:54Z");
    await page.goto("/");
    await membership.goto();

    await expect(membership.activePlan).toHaveText("Paket aktif: Premium · berlaku sampai 9 Januari 2027");
    await expect(membership.plan("Premium")).toContainText("Paket kamu saat ini");
  });
});
