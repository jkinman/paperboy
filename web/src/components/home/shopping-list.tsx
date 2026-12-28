import Image from 'next/image';

const HEADING =
  'm-0 text-[clamp(32px,4vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]';

const BODY = 'mt-5 max-w-[46ch] text-[17px] leading-[1.6] text-[#5d5d58]';

export function ShoppingList({ headingClassName }: { headingClassName: string }) {
  return (
    <section className="mt-[120px] grid items-center gap-7 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] md:gap-12">
      <figure className="m-0 overflow-hidden rounded-2xl bg-[#f3f3ef]">
        <Image
          src="/home/paperboy-fridge.jpg"
          alt="paperboy held to a fridge by its magnets, showing a shopping list in portrait"
          width={1198}
          height={1500}
          sizes="(min-width: 768px) 45vw, 100vw"
          className="h-auto w-full"
        />
        <figcaption className="px-5 py-4 text-[14px] leading-[1.5] text-[#5d5d58]">
          Magnets in the back hold it to a fridge. Portrait screens such as the
          shopping list are on the roadmap.
        </figcaption>
      </figure>
      <div>
        <h2 className={`${headingClassName} ${HEADING}`}>Shopping list</h2>
        <p className={BODY}>
          paperboy stands on a desk, hangs on a wall, or sticks to the fridge.
          The screens it draws today are all landscape.
        </p>
        <p className={BODY}>
          A portrait screen, and the shopping list to go with it, is on the
          roadmap. It is not there yet.
        </p>
      </div>
    </section>
  );
}
