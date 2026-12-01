import {
  ArrowUpRight,
  BookOpen,
  Bug,
  DownloadSimple,
  EnvelopeSimple,
  Heart,
  Question,
} from "@phosphor-icons/react/ssr";
import type { ComponentType } from "react";
import { LOCALE_INFO, localePath, translatedLocales } from "@/lib/i18n";
import { ALTERNATIVETO_URL, AWAITO_FOOTER_URL, ISSUES_URL, RELEASES_URL, REPO_URL } from "@/lib/site";
import { closingCta, type PageCopy } from "@/lib/copy";
import { GitHubLogo } from "./os-logos";
import { Logo, buttonClass } from "./ui";
import { ThemeToggle } from "./theme-toggle";
import { CtaRow } from "./cta-row";
import { TrackedLink } from "./tracked-link";

export function ClosingCta({ copy, stars = null }: { copy: PageCopy; stars?: number | null }) {
  const primary = closingCta(copy);
  return (
    <section aria-labelledby="cta-title">
      <div className="relative isolate overflow-hidden px-6 py-20 text-center sm:px-12 sm:py-28">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 -bottom-40 -z-10 mx-auto h-80 max-w-3xl rounded-full blur-3xl"
          style={{ background: "radial-gradient(closest-side, var(--glow), transparent)" }}
        />
        <div className="mx-auto w-fit">
          <Logo size={56} className="rounded-[14px] shadow-soft" />
        </div>
        <h2
          id="cta-title"
          className="mx-auto mt-7 max-w-[20ch] font-headline text-[clamp(2rem,4.4vw,3.25rem)] leading-[1.05] font-semibold tracking-[-0.02em] text-fg"
        >
          {copy.closingTitle}
        </h2>
        <p className="mx-auto mt-4 max-w-[48ch] text-[15px] leading-relaxed text-muted sm:text-[17px]">
          {copy.closingBody}
        </p>
        <div className="mt-8 flex justify-center">
          <CtaRow
            placement="closing"
            ctas={[primary, { label: "View source", href: REPO_URL, kind: "outline", external: true }]}
            stars={stars}
            className="flex w-full max-w-sm flex-col gap-3 sm:max-w-none sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center"
          />
        </div>
      </div>
    </section>
  );
}

export type FooterGroup = {
  title: string;
  links: { href: string; label: string; icon: ComponentType<{ className?: string }>; external: boolean }[];
};

/**
 * One definition for both footers, capped at five links a column so no column becomes a wall.
 * Every hub and both pillars are here, which is what keeps all 78 pages two clicks from home now
 * that the home page has no index band. The doc shell imports this rather than keeping its own.
 */
export const FOOTER_GROUPS: FooterGroup[] = [
  {
    title: "Project",
    links: [
      { href: REPO_URL, label: "Source", icon: GitHubLogo, external: true },
      { href: RELEASES_URL, label: "Releases", icon: DownloadSimple, external: true },
      { href: ISSUES_URL, label: "Report an issue", icon: Bug, external: true },
      { href: "/changelog", label: "Changelog", icon: BookOpen, external: false },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/muse-code-gui", label: "Muse Code GUI", icon: BookOpen, external: false },
      { href: "/muse-code-desktop-app", label: "Desktop app", icon: DownloadSimple, external: false },
      { href: "/features", label: "Features", icon: BookOpen, external: false },
      { href: "/compare", label: "Compare", icon: BookOpen, external: false },
      { href: "/guides", label: "Guides", icon: BookOpen, external: false },
    ],
  },
  {
    title: "More",
    links: [
      { href: "/install", label: "Install", icon: DownloadSimple, external: false },
      { href: "/use-cases", label: "Use cases", icon: BookOpen, external: false },
      { href: "/glossary", label: "Glossary", icon: BookOpen, external: false },
      { href: "/pricing", label: "Pricing", icon: BookOpen, external: false },
      { href: "/faq", label: "FAQ", icon: Question, external: false },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About", icon: BookOpen, external: false },
      { href: "/contact", label: "Contact", icon: EnvelopeSimple, external: false },
      { href: "/legal", label: "Legal", icon: BookOpen, external: false },
      { href: "/developers", label: "Developers", icon: BookOpen, external: false },
      { href: "/privacy", label: "Privacy", icon: BookOpen, external: false },
      { href: "/code-signing", label: "Code signing policy", icon: BookOpen, external: false },
    ],
  },
];

const FEATURED_BADGES = [
  {
    name: "Product Hunt",
    href: "https://www.producthunt.com/products/helicon?utm_source=badge-featured&utm_medium=badge",
    // Served from here: the hotlinked copy sets a third-party Cloudflare cookie.
    src: "/badges/producthunt-featured-light.svg",
    alt: "Helicon - Featured on Product Hunt",
    width: 250,
    height: 54,
  },
  {
    name: "Dang.ai",
    href: "https://dang.ai",
    src: "https://assets.dang.ai/badges/dang-verified-dark.png",
    alt: "Verified on DANG!",
    width: 260,
    height: 94,
  },
  {
    name: "Startup Fame",
    href: "https://startupfa.me/s/helicon?utm_source=helicon.sh",
    src: "https://startupfa.me/badge?t=classic&theme=default",
    alt: "Helicon - Featured on Startup Fame",
    width: 171,
    height: 54,
  },
  {
    name: "DevHunt",
    href: "https://devhunt.org/tool/helicon",
    src: "https://devhunt.org/badge/helicon.svg",
    alt: "helicon - Featured on DevHunt",
    width: 220,
    height: 54,
  },
  {
    name: "Twelve Tools",
    href: "https://twelve.tools",
    src: "https://twelve.tools/badge0-light.svg",
    alt: "Featured on Twelve Tools",
    width: 200,
    height: 54,
  },
  {
    name: "LaunchIgniter",
    href: "https://launchigniter.com/product/helicon?ref=badge-helicon",
    src: "https://launchigniter.com/api/badge/helicon?theme=light",
    alt: "Featured on LaunchIgniter",
    width: 212,
    height: 55,
  },
  {
    name: "AI Agents Directory",
    href: "https://aiagentsdirectory.com/agent/helicon",
    src: "https://aiagentsdirectory.com/featured-badge.svg?v=2024",
    alt: "Helicon - Featured on AI Agents Directory",
    width: 200,
    height: 50,
  },
  {
    name: "AI Agents Listing",
    href: "https://aiagentslisting.com/helicon",
    src: "https://aiagentslisting.com/helicon/badge.svg?theme=light",
    alt: "Helicon badge",
    width: 200,
    height: 50,
  },
  {
    name: "Fazier",
    href: "https://fazier.com/launches/helicon.sh",
    src: "https://fazier.com/api/v1//public/badges/launch_badges.svg?badge_type=launched&theme=light",
    alt: "Fazier badge",
    width: 103,
    height: 44,
  },
  {
    name: "LaunchBuff",
    href: "https://launchbuff.com/products/helicon-0ihdyh",
    src: "https://launchbuff.com/badge-featured-light.svg",
    alt: "Featured on LaunchBuff",
    width: 256,
    height: 80,
  },
  {
    name: "StartupBase",
    href: "https://startupbase.io/products/helicon?utm_source=startupbase&utm_medium=badge&utm_campaign=launch-badge-light",
    src: "https://statics.startupbase.io/site/badges/launched-on-sb.svg",
    alt: "Launched on StartupBase",
    width: 300,
    height: 80,
  },
  {
    name: "PeerPush",
    href: "https://peerpush.com/p/helicon",
    src: "https://peerpush.com/p/helicon/badge.png",
    alt: "Helicon on PeerPush",
    width: 460,
    height: 130,
  },
  {
    name: "NxGn Tools",
    href: "https://www.nxgntools.com/tools/helicon?utm_source=helicon",
    src: "https://www.nxgntools.com/api/embed/helicon?type=LAUNCHING_SOON_ON",
    alt: "Launching soon on NxGn Tools",
    width: 260,
    height: 48,
  },
];

/**
 * The maintainer's other products, one line each. Plain followed links that keep the referrer, so
 * each site can see the visit came from here. No prices or offers: Helicon itself stays free.
 */
const MAKER_PRODUCTS = [
  {
    name: "Awaito",
    href: AWAITO_FOOTER_URL,
    blurb: "One place to run all your AI agents, whichever company makes\u00a0them.",
  },
  {
    name: "FixedLaunch",
    href: "https://fixedlaunch.com",
    blurb: "A video of the bug and a written fix plan for a broken AI-built\u00a0app.",
  },
  {
    name: "Swoopcut",
    href: "https://swoopcut.com",
    blurb: "Send a URL, get a launch-ready demo clip of your web\u00a0app.",
  },
  {
    name: "Brio UI",
    href: "https://brioui.com",
    blurb: "Interaction-first React components, one file each, for the parts every site\u00a0needs.",
  },
  {
    name: "Launchday",
    href: "https://getlaunchday.com",
    blurb: "Framer templates for SaaS, AI and dev-tool launches, ready to make your\u00a0own.",
  },
];

function MakerProducts() {
  return (
    <nav aria-label="More from the maker" className="px-5 pb-12 sm:px-8 lg:px-12" data-reveal>
      <h2 className="text-[13px] font-semibold text-fg">More from the maker</h2>
      <ul className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
        {MAKER_PRODUCTS.map((p) => (
          <li key={p.name}>
            <TrackedLink
              href={p.href}
              placement="footer-maker"
              eventLabel={p.name}
              target="_blank"
              rel="noopener"
              className="group/maker block py-1"
            >
              <span className="inline-flex items-center gap-1 text-[14px] font-medium text-fg">
                {p.name}
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3 text-subtle transition-transform duration-200 ease-out [@media(hover:hover)]:group-hover/maker:translate-x-0.5 [@media(hover:hover)]:group-hover/maker:-translate-y-0.5"
                />
              </span>
              <span className="mt-0.5 block max-w-[34ch] text-[14px] leading-relaxed text-pretty text-subtle transition-colors [@media(hover:hover)]:group-hover/maker:text-muted">
                {p.blurb}
              </span>
            </TrackedLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const BADGE_LINK =
  "flex shrink-0 items-center justify-center rounded-[6px] opacity-80 transition-opacity duration-200 ease-out [@media(hover:hover)]:hover:opacity-100";
/** One height for every badge, width from its own aspect ratio. */
const BADGE_IMG = "block h-5 w-auto max-w-full object-contain sm:h-[22px]";

/**
 * The directory badges as plain list items. Each is the price of a free listing: the directory
 * checks this page for a crawlable link back (and some for their own image), so the hrefs, rels and
 * image URLs stay exactly as each directory issued them and the links carry no nofollow. Lazy, so
 * they cost nothing above the fold. Embed codes are kept in marketing/badges/README.md.
 */
function BadgeItems({ itemClass }: { itemClass: string }) {
  return (
    <>
      <li className={itemClass}>
        {/*
          AlternativeTo ships one badge per theme; both are self-hosted so this badge makes no
          third-party request. 244x83 is the SVG's own size, so the space is reserved before paint.
        */}
        <TrackedLink
          href={ALTERNATIVETO_URL}
          placement="footer"
          eventLabel="AlternativeTo"
          target="_blank"
          rel="noopener noreferrer"
          className={BADGE_LINK}
        >
          <img
            src="/badges/alternativeto-light.svg"
            alt="Helicon on AlternativeTo"
            width={244}
            height={83}
            className={`theme-light-only ${BADGE_IMG}`}
          />
          <img
            src="/badges/alternativeto-dark.svg"
            alt="Helicon on AlternativeTo"
            width={244}
            height={83}
            className={`theme-dark-only ${BADGE_IMG}`}
          />
        </TrackedLink>
      </li>
      {FEATURED_BADGES.map((b) => (
        <li key={b.name} className={itemClass}>
          <a href={b.href} target="_blank" rel="noopener" className={BADGE_LINK}>
            <img src={b.src} alt={b.alt} width={b.width} height={b.height} loading="lazy" className={BADGE_IMG} />
          </a>
        </li>
      ))}
    </>
  );
}

export function SiteFooter({ nav = FOOTER_GROUPS }: { nav?: FooterGroup[] }) {
  return (
    <footer>
      <div className="grid gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[1fr_auto] lg:px-12">
        <div>
          <div className="flex items-center gap-2.5">
            <Logo size={26} />
            <span className="font-headline text-[15px] font-semibold text-fg sm:text-[17px]">Helicon</span>
          </div>
          {/*
            The long form of this notice lives in the FAQ ("Is this official?") and in the README.
            Two lines here: unaffiliated, licensed, and whose trademark the name is.
          */}
          <p className="mt-4 max-w-[40ch] text-[14px] leading-relaxed text-subtle">
            Unofficial, MIT licensed, not affiliated with Meta. &ldquo;Muse Code&rdquo; is Meta&apos;s trademark.
          </p>
          <p className="mt-3 max-w-[40ch] text-[14px] leading-relaxed text-subtle">
            Made with{" "}
            <Heart aria-label="care" weight="fill" className="inline size-3.5 align-[-2px] text-del-fg" /> by{" "}
            <a
              href="https://harjotrana.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg hover:decoration-current"
            >
              Harjot Singh Rana
            </a>{" "}
            and contributors.
          </p>
          {/* Plain links, so the translated home pages are reachable by crawl and not only by hreflang. */}
          <nav aria-label="Languages" className="mt-1.5">
            <ul className="flex flex-wrap gap-x-4 text-[14px]">
              {translatedLocales("/").map((locale) => (
                <li key={locale}>
                  <a
                    href={localePath(locale, "/")}
                    hrefLang={LOCALE_INFO[locale].hreflang}
                    lang={LOCALE_INFO[locale].hreflang}
                    className="inline-block py-1.5 text-subtle underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg hover:decoration-current"
                  >
                    {LOCALE_INFO[locale].name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {/*
            Directory badges, tucked into the brand column so they add no height on wide screens. One
            shared height, each badge at its own aspect ratio, flowing left to right and wrapping
            wherever the column runs out.
          */}
          <ul aria-label="Featured on" className="mt-5 flex max-w-[440px] flex-wrap items-center gap-1.5 sm:gap-2">
            <BadgeItems itemClass="flex" />
          </ul>
          <div className="mt-6 flex items-center gap-3 sm:hidden">
            <span className="text-[13px] font-semibold text-fg">Theme</span>
            <ThemeToggle />
          </div>
        </div>

        <div className="flex flex-wrap gap-12">
          {nav.map((g) => (
            <nav key={g.title} aria-label={g.title} data-reveal>
              <h2 className="text-[13px] font-semibold text-fg">{g.title}</h2>
              <ul className="mt-3 space-y-1">
                {g.links.map(({ href, label, icon: Icon, external }) => (
                  <li key={label}>
                    <TrackedLink
                      href={href}
                      placement="footer"
                      eventLabel={label}
                      target={external ? "_blank" : undefined}
                      rel={external ? "noopener noreferrer" : undefined}
                      className={buttonClass("ghost", "sm", "-ml-3 h-10 gap-2 font-normal sm:h-8")}
                    >
                      <Icon aria-hidden="true" className="text-subtle" />
                      {label}
                      {external ? (
                        <ArrowUpRight
                          aria-hidden="true"
                          className="!size-3 text-subtle transition-transform duration-200 ease-out [@media(hover:hover)]:group-hover/btn:translate-x-0.5 [@media(hover:hover)]:group-hover/btn:-translate-y-0.5"
                        />
                      ) : null}
                    </TrackedLink>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>

      <MakerProducts />

      {/*
        Oversized wordmark: sized to the frame width with container units, cut through the middle
        by the footer edge, and faded from transparent at the top to solid at the cut.
      */}
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <filter id="wordmark-outline" colorInterpolationFilters="sRGB">
          {/* Grow the letters by 1px, keep only the new edge: a clean outline outside each glyph. */}
          {/* Firm up the glyph mask first, so no renderer can leave faint seams where contours overlap. */}
          <feComponentTransfer in="SourceAlpha" result="solid">
            <feFuncA type="linear" slope="3" intercept="-0.5" />
          </feComponentTransfer>
          <feMorphology in="SourceGraphic" operator="dilate" radius="1" result="grown" />
          <feComposite in="grown" in2="solid" operator="out" result="ring" />
          <feColorMatrix in="ring" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.3 0" result="outline" />
          <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.15 0" result="fill" />
          <feMerge>
            <feMergeNode in="fill" />
            <feMergeNode in="outline" />
          </feMerge>
        </filter>
      </svg>
      <div aria-hidden="true" className="@container overflow-hidden px-5 select-none sm:px-8 lg:px-12">
        <div data-reveal="wordmark" data-delay="130" className="wordmark-fade h-[14.3cqw] overflow-hidden">
          <p className="translate-y-[-4.27cqw] text-center font-headline text-[30.5cqw] leading-none font-semibold tracking-[-0.04em] whitespace-nowrap lowercase">
            Helicon
          </p>
        </div>
      </div>
    </footer>
  );
}
