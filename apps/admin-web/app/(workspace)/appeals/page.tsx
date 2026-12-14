import { Suspense } from "react";
import { AppealsScreen } from "../../shell/appeals";

export const metadata = { title: "Appeals · BrainArena Admin" };

export default function AppealsPage() {
  return (
    <Suspense fallback={<p className="notice">Loading appeals.</p>}>
      <AppealsScreen />
    </Suspense>
  );
}
