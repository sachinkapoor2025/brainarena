import { Suspense } from "react";
import { ContentStudioScreen } from "../../shell/content-studio";

export const metadata = { title: "Content studio · BrainArena Admin" };

export default function ContentPage() {
  return (
    <Suspense fallback={<p className="notice">Loading content.</p>}>
      <ContentStudioScreen />
    </Suspense>
  );
}
