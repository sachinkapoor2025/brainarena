import { Suspense } from "react";
import { ModerationScreen } from "../../shell/moderation";

export const metadata = { title: "Moderation · BrainArena Admin" };

export default function ModerationPage() {
  return (
    <Suspense fallback={<p className="notice">Loading moderation.</p>}>
      <ModerationScreen />
    </Suspense>
  );
}
