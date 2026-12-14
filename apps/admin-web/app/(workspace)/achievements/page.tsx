import { Suspense } from "react";
import { AchievementManagementScreen } from "../../shell/achievements";

export const metadata = { title: "Achievements · BrainArena Admin" };

export default function AchievementsPage() {
  return (
    <Suspense fallback={<p className="notice">Loading achievements.</p>}>
      <AchievementManagementScreen />
    </Suspense>
  );
}
