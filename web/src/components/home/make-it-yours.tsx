const REPO_URL = 'https://github.com/jkinman/paperboy';

const WIDGET_GUIDE_URL = `${REPO_URL}/blob/main/docs/widgets.md`;

const HEADING =
  'm-0 text-[clamp(32px,4vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]';

const BODY = 'mt-5 max-w-[46ch] text-[17px] leading-[1.6] text-[#5d5d58]';

const HELLO_EXCERPT = `import type { Widget } from '../types';
import { DARK, DISPLAY, Panel } from './kit';

export const helloWidget: Widget = (_data, size) => {
  …
  return (
    <Panel label="Paperboy" meta={narrow ? null : 'online'} size={size}>
      <div style={{ fontFamily: DISPLAY, fontSize: big, fontWeight: 900, lineHeight: 1, letterSpacing: -2 }}>
        hello
      </div>
      <div style={{ fontSize: narrow ? 13 : 18, fontWeight: 600, color: DARK }}>
        {narrow ? 'rendering frames' : 'paperboy is rendering frames'}
      </div>
    </Panel>
  );
};`;

export function MakeItYours({ headingClassName }: { headingClassName: string }) {
  return (
    <section className="mt-[120px] grid items-center gap-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-12">
      <div>
        <h2 className={`${headingClassName} ${HEADING}`}>Make it yours</h2>
        <p className={BODY}>
          paperboy is open source under the MIT license. The server is Next.js
          on your own Vercel account, and every screen is drawn from plain TSX
          on the server.
        </p>
        <p className={BODY}>
          A widget is just a function of its data and its size. Write one file,
          register it, and it shows up in the dashboard beside the built-in
          ones.
        </p>
        <a
          href={WIDGET_GUIDE_URL}
          className="mt-7 inline-flex items-center gap-2 rounded-full border border-[#121212] px-5 py-2.5 text-sm font-medium transition-colors hover:bg-[#121212] hover:text-white motion-reduce:transition-none"
        >
          Read the widget guide
          <span aria-hidden>&rarr;</span>
        </a>
      </div>
      <figure className="m-0 overflow-hidden rounded-2xl bg-[#121212]">
        <figcaption className="border-b border-white/10 px-5 py-3 font-mono text-[12px] tracking-wide text-white/60">
          web/src/rendering/widgets/hello.tsx
        </figcaption>
        <pre className="m-0 overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.65] text-[#f3f3ef]">
          <code>{HELLO_EXCERPT}</code>
        </pre>
      </figure>
    </section>
  );
}
