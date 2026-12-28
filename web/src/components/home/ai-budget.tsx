import Image from 'next/image';

const HEADING =
  'm-0 text-[clamp(32px,4vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]';

const BODY = 'mt-5 max-w-[52ch] text-[17px] leading-[1.6] text-[#5d5d58]';

export function AiBudget({ headingClassName }: { headingClassName: string }) {
  return (
    <section className="mt-[120px]">
      <div>
        <h2 className={`${headingClassName} ${HEADING}`}>Know your AI budget</h2>
        <p className={BODY}>
          Claude&apos;s weekly and 5-hour limits, Grok&apos;s week, and
          OpenRouter spend and balance, all on one screen.
        </p>
        <p className={BODY}>
          The arrow marks how much of the week is left. If the black bar reaches
          past the arrow, you have budget to spare. If it stops short, you&apos;re
          using it too fast, and you&apos;ll know days before you hit the limit.
        </p>
      </div>
      <figure className="m-0 mt-9 overflow-hidden rounded-2xl bg-[#f3f3ef] p-[clamp(20px,4vw,56px)]">
        <Image
          src="/home/ai-usage-full.png"
          alt="The AI usage screen: Claude's weekly and 5-hour limits with a week arrow on each bar, OpenRouter spend today, this week and this month with a balance, and Grok's weekly limit"
          width={800}
          height={480}
          sizes="(min-width: 1240px) 1030px, 100vw"
          className="h-auto w-full rounded-[6px] border-[10px] border-[#1c1c1c] shadow-[0_20px_50px_rgba(0,0,0,.12)]"
        />
      </figure>
    </section>
  );
}
