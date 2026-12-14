import { Suspense } from "react";
import { PlayerAdministrationScreen } from "../../shell/players";

export const metadata = { title: "Players · BrainArena Admin" };

export default function PlayersPage() {
  return (
    <Suspense fallback={<p className="notice">Loading players.</p>}>
      <PlayerAdministrationScreen />
    </Suspense>
  );
}
