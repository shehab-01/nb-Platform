import "./story.css";
import { StoryLogo } from "@/templates/story/logo";
import type { ClosedProps } from "@/templates/types";

/** Nothing on sale: the header and a line, in the page's own colours. */
export function Closed({ store }: ClosedProps) {
  return (
    <div className="nb-st">
      <header>
        <nav>
          <StoryLogo src={store.content.logo} alt={store.name} />
        </nav>
      </header>
      <main>
        <section className="st-closed">
          <h2>এই মুহূর্তে কোনো পণ্য বিক্রির জন্য নেই</h2>
          <p>আমরা শিগগিরই ফিরছি। একটু পরে আবার দেখুন।</p>
        </section>
      </main>
    </div>
  );
}
