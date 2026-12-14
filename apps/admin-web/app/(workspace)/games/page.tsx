import { Suspense } from "react";
import { GameManagementScreen } from "../../shell/games";

export const metadata = { title: "Games · BrainArena Admin" };

export default function GamesPage() {
  return (
    <Suspense fallback={<p className="notice">Loading games.</p>}>
      <GameManagementScreen />
    </Suspense>
  );
}
