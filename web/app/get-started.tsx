import { CopyPromptButton, SETUP_PROMPT } from './copy-prompt-button';

const REPO_URL = 'https://github.com/jkinman/paperboy';

const GUIDE_URL = `${REPO_URL}/blob/main/docs/getting-started.md`;

const STEPS = [
  {
    title: 'Deploy the server',
    body: 'Fork the repo, add a Vercel project and a Turso database, and follow the setup guide. Your keys stay in your own accounts.',
  },
  {
    title: 'Show it on an iPad or build the device',
    body: 'Any device paperboy knows about opens full screen in a browser. Or print the case, order the parts and build the hardware.',
  },
  {
    title: 'Arrange your widgets',
    body: 'Pick layouts in the dashboard, then point the calendar, weather and AI gauges at your own accounts.',
  },
];

export function GetStarted({
  headingClassName,
}: {
  readonly headingClassName: string;
}) {
  return (
    <section className="pb-14 md:pb-18">
      <h2
        className={`${headingClassName} mb-8 text-[clamp(32px,4vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]`}
      >
        Get started
      </h2>

      <ol className="m-0 grid list-none grid-cols-1 gap-6 p-0 md:grid-cols-3 md:gap-10">
        {STEPS.map((step, index) => (
          <li key={step.title} className="border-t border-[#d6d6d0] pt-4">
            <span className="text-sm font-semibold text-[#5d5d58]">
              {index + 1}
            </span>
            <h3
              className={`${headingClassName} mt-1 mb-2 text-[20px] font-semibold`}
            >
              {step.title}
            </h3>
            <p className="m-0 text-[#5d5d58]">{step.body}</p>
          </li>
        ))}
      </ol>

      <div className="mt-10 flex flex-col gap-4 rounded-2xl bg-[#121212] p-[clamp(20px,3vw,32px)] text-[#f2f2ee]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-white/60">
            Paste this into your coding agent
          </span>
          <CopyPromptButton />
        </div>
        <code className="block font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-white/90">
          {SETUP_PROMPT}
        </code>
      </div>

      <p className="mt-4 text-sm text-[#5d5d58]">
        The full walkthrough is in{' '}
        <a href={GUIDE_URL} className="underline underline-offset-4">
          docs/getting-started.md
        </a>
        .
      </p>
    </section>
  );
}
