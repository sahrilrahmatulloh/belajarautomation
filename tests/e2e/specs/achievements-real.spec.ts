import { expect, test } from "../fixtures/auth";
import { mockSupabase, signInWithMock, SUPABASE_TEST_URL, uniqueMockAccount } from "../fixtures/supabaseMock";
import { CHALLENGE_KEYS } from "../fixtures/testData";
import { seedModuleLessons } from "../fixtures/moduleQuiz";
import { ChallengePage } from "../pages/ChallengePage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { ProfilePage } from "../pages/ProfilePage";

// Achievement akun sungguhan dihitung dari riwayat lesson, percobaan latihan, dan XP
// (PRD FR-14 v2.56): 42 achievement, tidak memberi XP, dan memberi notifikasi.

const { quiz } = CHALLENGE_KEYS;
const TOTAL = 42;

test.describe("Achievement akun sungguhan", () => {
  test("akun baru belum memperoleh achievement apa pun", async ({ page }) => {
    const account = uniqueMockAccount();
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const profile = new ProfilePage(page);
    await profile.gotoTab("pencapaian");
    await expect(profile.achievementTotal).toContainText(`0 / ${TOTAL}`);
    await expect(profile.achievementSection("Diperoleh")).toHaveCount(0);
    await expect(profile.achievementProgress("Rajin Belajar")).toHaveAttribute("aria-valuenow", "0");
  });

  test("lulus kuis dengan skor penuh memberi achievement kuis dan notifikasinya", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await seedModuleLessons(request, account.id, quiz.slug);
    await mockSupabase(page, { accounts: [account] });
    await signInWithMock(page, account);

    const challenge = new ChallengePage(page, quiz.slug);
    await challenge.goto();
    await challenge.answerQuiz(quiz.answers);
    await challenge.submitAnswerButton.click();
    await expect(challenge.result.getByRole("heading", { name: "Lulus" })).toBeVisible();

    const profile = new ProfilePage(page);
    await profile.gotoTab("pencapaian");
    const earned = profile.achievementSection("Diperoleh");
    for (const name of ["Quiz Rookie", "Quiz Master", "Perfect Score", "First Try"]) {
      await expect(earned).toContainText(name);
    }
    // Kuis tidak dihitung sebagai challenge.
    await expect(earned).not.toContainText("Challenge Starter");
    await expect(profile.achievementProgress("All Rounder")).toHaveAttribute("aria-valuenow", "1");

    const notifications = new NotificationsPage(page);
    await notifications.goto();
    const item = notifications.item("Kamu memperoleh achievement Quiz Rookie.");
    await expect(item).toContainText("Achievement diperoleh");
    await item.click();
    await expect(page).toHaveURL("/profile?tab=pencapaian");
  });

  test("hari dan jam belajar (WIB) memberi achievement konsistensi", async ({ page, request }) => {
    const account = uniqueMockAccount();
    await mockSupabase(page, { accounts: [account] });
    // Sabtu 7 November 2026 pagi lima materi, Minggu malam, dan Senin larut malam.
    const lesson = (n: number, at: string) => ({ course: "uji-konsistensi", lesson: `materi-${n}`, at });
    await request.post(`${SUPABASE_TEST_URL}/__test/history`, {
      data: {
        user: account.id,
        lessons: [
          lesson(1, "2026-11-07T05:30:00+07:00"),
          lesson(2, "2026-11-07T10:00:00+07:00"),
          lesson(3, "2026-11-07T10:10:00+07:00"),
          lesson(4, "2026-11-07T10:20:00+07:00"),
          lesson(5, "2026-11-07T10:30:00+07:00"),
          lesson(6, "2026-11-08T20:00:00+07:00"),
          lesson(7, "2026-11-09T23:00:00+07:00"),
        ],
      },
    });
    await signInWithMock(page, account);

    const profile = new ProfilePage(page);
    await profile.gotoTab("pencapaian");
    await expect(profile.achievementTotal).toContainText(`6 / ${TOTAL}`);
    const earned = profile.achievementSection("Diperoleh");
    for (const name of ["First Steps", "On Fire", "Marathon", "Early Bird", "Night Owl", "Weekend Warrior"]) {
      await expect(earned).toContainText(name);
    }
    await expect(profile.achievementProgress("Warming Up")).toHaveAttribute("aria-valuenow", "7");
    await expect(profile.achievementProgress("Consistent Learner")).toHaveAttribute("aria-valuenow", "3");

    // Kartu Ringkasan mengikuti data yang sama.
    await profile.gotoTab("ringkasan");
    await expect(profile.achievementCard).toContainText("Tercapai6");
  });
});
