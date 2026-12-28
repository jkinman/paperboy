import type { Metadata } from 'next';
import Image from 'next/image';
import { Hanken_Grotesk, Inter_Tight } from 'next/font/google';

import { AiBudget } from '@/components/home/ai-budget';
import { MakeItYours } from '@/components/home/make-it-yours';
import { PartsList } from '@/components/home/parts-list';
import { GetStarted } from './get-started';

export const dynamic = 'force-static';

const bodyFont = Hanken_Grotesk({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
});

const headingFont = Inter_Tight({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
});

const REPO_URL = 'https://github.com/jkinman/paperboy';

const DESCRIPTION =
  'paperboy is a 7.5" e-ink display that shows your day and how much AI you have left this week. No glow, no notifications, weeks on a charge. Open source, runs on your own Vercel account.';

const HERO_ALT =
  'paperboy on its fold-out stand on a desk, showing today\u2019s calendar, weekly AI usage and the weather';

export const metadata: Metadata = {
  title: 'paperboy \u2014 track your agent usage across all your accounts',
  description: DESCRIPTION,
  openGraph: {
    title: 'paperboy \u2014 track your agent usage across all your accounts',
    description: DESCRIPTION,
    type: 'website',
    images: [
      {
        url: '/home/paperboy-desk.jpg',
        width: 3840,
        height: 2143,
        alt: HERO_ALT,
      },
    ],
  },
};

const LEDE_POINTS = [
  { lead: 'Your day.', rest: ' Calendar, weather, to-dos.' },
  { lead: 'Your AI budget.', rest: ' Claude, Grok and OpenRouter, paced against the week.' },
  { lead: 'Yours.', rest: ' Open source, runs on your own Vercel account.' },
];

type Spec = { label: string; value: string };

type BuildSection = {
  title: string;
  summary: string;
  image: { src: string; alt: string; width: number; height: number };
  specs: Spec[];
};

const BUILD_SECTIONS: BuildSection[] = [
  {
    title: 'Hardware',
    summary: 'ESP32-S3, 7.5" e-ink, about $65 in parts',
    image: {
      src: '/home/paperboy-housing-v4-inside.png',
      alt: 'The inside of the case, showing the board, panel and battery',
      width: 1200,
      height: 800,
    },
    specs: [
      { label: 'Board', value: 'Seeed EE05 (ESP32-S3)' },
      { label: 'Panel', value: '7.5", 800\u00d7480 grayscale' },
      { label: 'Battery', value: '2500 mAh flat LiPo' },
      { label: 'Charging', value: 'USB-C' },
      { label: 'Parts', value: '\u2248 $65 a unit' },
    ],
  },
  {
    title: 'Case',
    summary: 'One print, hinged stand, no supports',
    image: {
      src: '/home/paperboy-housing-v4-print.png',
      alt: 'The case as it comes off the printer, with the stand folded out',
      width: 1200,
      height: 800,
    },
    specs: [
      { label: 'Size', value: '180 \u00d7 121 \u00d7 18 mm' },
      { label: 'Front', value: 'Glass flush in a flat face' },
      { label: 'Back', value: 'Fold-out stand, keyholes, magnets' },
      { label: 'Printing', value: 'One piece, stand pre-hinged' },
      { label: 'Status', value: 'Designed, not printed yet' },
    ],
  },
  {
    title: 'Firmware',
    summary: 'Wake, fetch what changed, sleep',
    image: {
      src: '/home/gauge-week-marker.png',
      alt: 'A weekly gauge with the arrow that marks how much of the week is left',
      width: 800,
      height: 480,
    },
    specs: [
      { label: 'Language', value: 'C++ on ESP-IDF' },
      { label: 'Cycle', value: 'Wake \u2192 check \u2192 draw \u2192 deep sleep' },
      { label: 'Updates', value: 'Downloads only changed frames' },
      { label: 'Target', value: 'Weeks per charge' },
      { label: 'Status', value: 'In progress' },
    ],
  },
  {
    title: 'Software',
    summary: 'Next.js on your own Vercel',
    image: {
      src: '/home/openrouter-models-busy.png',
      alt: 'Spend by model on OpenRouter, with a trend line for each',
      width: 800,
      height: 480,
    },
    specs: [
      { label: 'Server', value: 'Next.js on Vercel' },
      { label: 'Rendering', value: 'Every screen drawn server-side' },
      { label: 'Dashboard', value: 'Arrange widgets, layouts, devices' },
      { label: 'No hardware?', value: 'Any iPad works as a display' },
      { label: 'Status', value: 'Running' },
    ],
  },
  {
    title: 'Widgets',
    summary: 'AI usage, calendar, weather, documents',
    image: {
      src: '/home/showcase-document.png',
      alt: 'A document summary listing what still needs doing, grouped and tagged',
      width: 800,
      height: 480,
    },
    specs: [
      { label: 'AI usage', value: 'Claude, Grok, OpenRouter' },
      { label: 'Spend by model', value: 'OpenRouter, with trends' },
      { label: 'Calendar', value: 'Many calendars, one timeline' },
      { label: 'Weather', value: 'Now, high/low, 24h rain' },
      { label: 'Docs', value: 'Open items from a Doc or Sheet' },
    ],
  },
];

const WRAP = 'mx-auto max-w-[1240px] px-[clamp(16px,4vw,48px)]';

export default function HomePage() {
  return (
    <main
      className={`${bodyFont.className} min-h-dvh overflow-x-clip bg-white text-[#121212]`}
    >
      <section className="relative h-[min(92vh,860px)] max-h-[150vw] min-h-[520px] overflow-hidden bg-[#e7e3da]">
        <Image
          src="/home/paperboy-desk.jpg"
          alt={HERO_ALT}
          width={3840}
          height={2143}
          priority
          sizes="100vw"
          className="absolute inset-0 h-full w-full object-cover object-[50%_70%] sm:object-[35%_70%]"
        />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,.35),transparent_30%,transparent_55%,rgba(0,0,0,.6))]" />
        <nav className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-[clamp(16px,4vw,48px)] py-6 text-white">
          <span
            className={`${headingFont.className} text-lg font-semibold tracking-tight`}
          >
            paperboy
          </span>
          <a
            href={REPO_URL}
            className="rounded-full border border-white/50 px-4 py-2 text-sm font-medium transition-colors hover:bg-white/10 motion-reduce:transition-none"
          >
            GitHub
          </a>
        </nav>
        <h1
          className={`${headingFont.className} absolute left-[clamp(16px,4vw,48px)] top-[clamp(96px,26vw,150px)] z-10 m-0 max-w-[13ch] text-[clamp(34px,4.2vw,64px)] sm:max-w-[10ch] font-bold leading-[0.98] tracking-[-0.03em] text-white sm:top-auto sm:bottom-[clamp(20px,3vw,40px)]`}
        >
          Track your agent usage across all your accounts.
          <span className="mt-[0.5em] block text-[clamp(18px,2vw,26px)] font-medium leading-[1.3] tracking-[-0.01em] text-white/85">
            Or anything else you want.
          </span>
        </h1>
      </section>

      <div className={WRAP}>
        <section className="grid gap-7 pt-14 pb-14 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-12 md:pt-24 md:pb-18">
          <p
            className={`${headingFont.className} m-0 text-[clamp(22px,2.6vw,32px)] font-medium leading-[1.3] tracking-[-0.01em]`}
          >
            paperboy is a 7.5&quot; e-ink display that shows your day and how much
            AI you have left this week. No glow, no notifications, weeks on a
            charge.
          </p>
          <ul className="m-0 list-none p-0 text-[#5d5d58]">
            {LEDE_POINTS.map((point) => (
              <li
                key={point.lead}
                className="border-t border-[#d6d6d0] py-2.5"
              >
                <b className="font-semibold text-[#121212]">{point.lead}</b>
                {point.rest}
              </li>
            ))}
          </ul>
        </section>

        <GetStarted headingClassName={headingFont.className} />

        <section className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <figure className="relative m-0 overflow-hidden rounded-2xl bg-[#f3f3ef] md:row-span-2">
            <Image
              src="/home/paperboy-fridge.jpg"
              alt="paperboy held to a fridge by its magnets, showing a shopping list in portrait"
              width={1198}
              height={1500}
              sizes="(min-width: 768px) 40vw, 100vw"
              className="h-full w-full object-cover"
            />
            <figcaption className="absolute inset-x-3 bottom-3 rounded-xl bg-white/85 px-4 py-3 text-sm leading-snug text-[#121212] backdrop-blur">
              Magnets in the back hold it to a fridge. Portrait screens such as the shopping list are on the roadmap.
            </figcaption>
          </figure>
          <figure className="m-0 overflow-hidden rounded-2xl bg-[#f3f3ef] p-[clamp(20px,4vw,56px)]">
            <Image
              src="/home/showcase-desk.png"
              alt="A paperboy screen showing today's calendar, AI usage and the weather"
              width={800}
              height={480}
              sizes="(min-width: 768px) 55vw, 100vw"
              className="h-auto w-full rounded-[6px] border-[10px] border-[#1c1c1c] shadow-[0_20px_50px_rgba(0,0,0,.12)]"
            />
          </figure>
          <figure className="m-0 overflow-hidden rounded-2xl bg-[#f3f3ef]">
            <Image
              src="/home/paperboy-housing-v4-back.png"
              alt="The back of the case, with the fold-out stand, keyholes and magnet pockets"
              width={1200}
              height={800}
              sizes="(min-width: 768px) 55vw, 100vw"
              className="h-auto w-full"
            />
          </figure>
        </section>

        <PartsList headingClassName={headingFont.className} />
        <AiBudget headingClassName={headingFont.className} />
        <MakeItYours headingClassName={headingFont.className} />

        <h2
          className={`${headingFont.className} mt-[120px] mb-8 text-[clamp(32px,4vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]`}
        >
          How it&apos;s made
        </h2>

        <div>
          {BUILD_SECTIONS.map((section) => (
            <details
              key={section.title}
              className="group border-t border-[#d6d6d0] last:border-b"
            >
              <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-4 py-[22px] [&::-webkit-details-marker]:hidden">
                <span
                  className={`${headingFont.className} text-[20px] font-semibold md:text-[22px]`}
                >
                  {section.title}
                </span>
                <small className="order-3 basis-full text-base font-normal text-[#5d5d58] md:order-none md:basis-auto md:flex-1">
                  {section.summary}
                </small>
                <span
                  aria-hidden
                  className="text-[28px] leading-none font-normal transition-transform duration-[250ms] group-open:rotate-45 motion-reduce:transition-none"
                >
                  +
                </span>
              </summary>
              <div className="grid grid-cols-1 items-start gap-7 pb-7 md:grid-cols-2">
                <dl className="m-0">
                  {section.specs.map((row) => (
                    <div
                      key={row.label}
                      className="flex justify-between gap-4 border-b border-[#d6d6d0] py-2"
                    >
                      <dt className="font-medium">{row.label}</dt>
                      <dd className="m-0 text-right text-[#5d5d58]">
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <Image
                  src={section.image.src}
                  alt={section.image.alt}
                  width={section.image.width}
                  height={section.image.height}
                  sizes="(min-width: 768px) 560px, 100vw"
                  className="h-auto w-full rounded-[10px]"
                />
              </div>
            </details>
          ))}
        </div>

        <footer className="mt-[120px] flex flex-wrap justify-between gap-3 border-t border-[#d6d6d0] py-12 text-[15px] text-[#5d5d58]">
          <span>paperboy &middot; MIT licensed &middot; built in the open</span>
          <a href={REPO_URL} className="underline-offset-4 hover:underline">
            github.com/jkinman/paperboy
          </a>
        </footer>
      </div>
    </main>
  );
}
