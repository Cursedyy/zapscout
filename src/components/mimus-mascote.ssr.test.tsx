import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MimusMascote } from "./mimus-mascote";

describe("SSR do mascote Mimus", () => {
  it("usa marcação determinística e invisível antes da medição no cliente", () => {
    const html = renderToString(<MimusMascote chatAberto={false} />);
    expect(html).toContain("opacity-0");
    expect(html).toContain("translate3d(0px, 0px, 0)");
    expect(html).toContain('aria-label="Abrir conversa com o Mimus"');
  });
});
