import Image from 'next/image';

const HEADING =
  'm-0 text-[clamp(32px,4vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]';

const BODY = 'mt-5 max-w-[52ch] text-[17px] leading-[1.6] text-[#5d5d58]';

const REPO = 'https://github.com/jkinman/paperboy/blob/main';

interface Part {
  readonly name: string;
  readonly detail: string;
  readonly price: string;
  readonly shop: string;
  readonly href: string;
}

export const PARTS: readonly Part[] = [
  {
    name: 'Seeed XIAO ePaper Display Board EE05',
    detail: 'ESP32-S3 with 8 MB PSRAM, USB-C charging, three buttons',
    price: '$9.90',
    shop: 'Seeed Studio',
    href: 'https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html',
  },
  {
    name: '7.5" monochrome ePaper panel',
    detail: '800 × 480, four grays, UC8179 controller',
    price: '$35.00',
    shop: 'Seeed Studio',
    href: 'https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html',
  },
  {
    name: 'LiPo pouch battery, 2500 mAh',
    detail: 'Protected 1S cell, JST-PH 2.0 plug, 7.3 mm thin',
    price: '$14.95',
    shop: 'Adafruit #328',
    href: 'https://www.adafruit.com/product/328',
  },
  {
    name: 'Printed case',
    detail: 'One piece, stand pre-hinged, no supports. PLA or PETG',
    price: 'filament',
    shop: 'Print files',
    href: `${REPO}/cad/SPEC.md`,
  },
  {
    name: 'Six 10 × 2 mm magnets, thin tape, a USB-C cable',
    detail: 'Magnets for the fridge, tape for the glass and battery',
    price: 'a few $',
    shop: 'Any shop',
    href: `${REPO}/hardware/bom.md`,
  },
];

export function PartsList({ headingClassName }: { headingClassName: string }) {
  return (
    <section className="mt-[120px] grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] md:gap-14">
      <div>
        <h2 className={`${headingClassName} ${HEADING}`}>
          What it&apos;s made with
        </h2>
        <p className={BODY}>
          Three off-the-shelf parts and a printed case, about $65 a unit before
          shipping. The panel&apos;s ribbon and the battery both plug straight
          into the board.
        </p>
        <figure className="m-0 mt-9 overflow-hidden rounded-2xl bg-[#f3f3ef]">
          <Image
            src="/home/paperboy-housing-v4-inside.png"
            alt="Inside the case: the EE05 board and the flat battery behind the e-ink panel"
            width={1200}
            height={800}
            sizes="(min-width: 768px) 40vw, 100vw"
            className="h-auto w-full"
          />
        </figure>
      </div>
      <div>
        <ul className="m-0 list-none border-t border-[#d6d6d0] p-0">
          {PARTS.map((part) => (
            <li
              key={part.name}
              className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-[#d6d6d0] py-5"
            >
              <div className="min-w-0 flex-1 basis-[260px]">
                <p
                  className={`${headingClassName} m-0 text-[19px] font-semibold leading-snug`}
                >
                  {part.name}
                </p>
                <p className="m-0 mt-1 text-[15px] leading-normal text-[#5d5d58]">
                  {part.detail}
                </p>
              </div>
              <div className="flex items-baseline gap-4">
                <span className="text-[15px] tabular-nums text-[#5d5d58]">
                  {part.price}
                </span>
                <a
                  href={part.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center rounded-full border border-[#121212] px-4 text-sm font-medium text-[#121212] no-underline transition-colors hover:bg-[#121212] hover:text-white motion-reduce:transition-none"
                >
                  {part.shop}
                  <span aria-hidden="true">&nbsp;↗</span>
                </a>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-[15px] text-[#5d5d58]">
          Prices from December 2026; check live stock before ordering. The{' '}
          <a
            href={`${REPO}/hardware/bom.md`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#121212] underline"
          >
            full parts list
          </a>{' '}
          has Canadian shops, wiring and battery notes.
        </p>
      </div>
    </section>
  );
}
