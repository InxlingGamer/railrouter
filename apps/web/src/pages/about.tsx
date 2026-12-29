import Head from "next/head";
import { Logo } from "@/components/icons";

// Every claim is checked
// against the code: storage keys (lib/storage.ts), on-device location (StationInput), the relay's
// per-IP counter (apps/edge withinRtBudget), map tiles (OpenFreeMap). Keep them true when code changes.
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-[17px] font-semibold tracking-tight">{title}</h2>
      <div className="space-y-3 text-[14px] leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

export default function About() {
  return (
    <>
      <Head>
        <title>About &amp; privacy — RailRouter</title>
        <meta name="description" content="What RailRouter is, where its times come from, and what it does (and doesn't do) with your data." key="description" />
        <link rel="canonical" href="https://railrouter.app/about" key="canonical" />
      </Head>
    <div className="rr-gutter mx-auto flex min-h-dvh max-w-2xl flex-col pb-16 [--page-max:42rem] pt-[calc(max(1rem,env(safe-area-inset-top))+var(--rr-top-clear))]">
      <header className="flex items-center justify-between py-4">
        <a href="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="text-[17px] font-semibold tracking-tight">RailRouter</span>
        </a>
        <a href="/" className="rounded-lg px-2 py-1.5 text-[13px] font-medium text-accent hover:bg-accent-soft">
          Plan a trip
        </a>
      </header>

      <main className="flex-1">
        <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-tight sm:text-[30px]">About &amp; privacy</h1>

        <Section title="About RailRouter">
          <p>
            RailRouter plans train-only trips across NJ Transit rail, PATH, the LIRR, the NYC Subway and Hudson-Bergen
            Light Rail. It never suggests buses.
          </p>
          <p>
            Every time it shows comes from the agencies’ published timetables or their live feeds, and each trip says
            whether its times are <strong className="font-semibold text-ink">scheduled</strong> or{" "}
            <strong className="font-semibold text-ink">live</strong>. Changing trains at the same stop always leaves at least 5
            minutes. When a change means walking to another platform or station, it leaves the walking time plus 2
            minutes by default; you can set that extra time from 0 to 15 minutes in the trip settings.
          </p>
          <p>
            Fares are estimates for an adult one-way ticket bought before boarding. When a fare isn’t published,
            RailRouter says “Fare not listed” rather than guessing.
          </p>
          <p className="rounded-xl bg-surface p-3 text-ink">
            <strong className="font-semibold">RailRouter is independent and not affiliated with NJ TRANSIT, the MTA or
            the Port Authority of NY &amp; NJ.</strong> Live data can be late or missing, so check the agency’s own app,
            website or station boards before you travel, especially during disruptions.
          </p>
        </Section>

        <Section title="Privacy">
          <ul className="list-disc space-y-2 pl-5 marker:text-ink-3">
            <li><strong className="font-semibold text-ink">No account, no cookies, no ads, no analytics.</strong></li>
            <li>
              <strong className="font-semibold text-ink">Your favourites, pinned trips, recent searches, settings and the
              journey you’re following stay in this browser.</strong> They’re stored on your device and never sent to us. Clearing your browser’s site
              data removes them.
            </li>
            <li>
              <strong className="font-semibold text-ink">“Near me” works on your device.</strong> Your browser shares your
              location with the page only when you allow it. RailRouter uses it on your device to find the nearest
              stations and doesn’t send it anywhere.
            </li>
            <li><strong className="font-semibold text-ink">Timetables are saved on your device</strong> so you can plan offline.</li>
            <li>
              <strong className="font-semibold text-ink">Live train data</strong> comes through our relay at
              rt.railrouter.app, which asks the agencies on your behalf. Each request names the feeds and station boards
              needed for your search, not your trip or who you are. Like any website, the relay sees your IP address. Our
              code uses it only to count requests per minute (to stop abuse) and doesn’t keep it.
            </li>
            <li>
              <strong className="font-semibold text-ink">The site and relay run on Cloudflare</strong>, which processes
              requests to deliver them (see Cloudflare’s privacy policy). Cloudflare Web Analytics is turned off.
            </li>
            <li><strong className="font-semibold text-ink">The map</strong> loads from OpenFreeMap, which sees your IP address and the map area you view.</li>
          </ul>
        </Section>

        <Section title="Data & credits">
          <p>
            Timetables and live data: NJ TRANSIT, MTA (LIRR, NYC Subway), Port Authority of NY &amp; NJ (PATH). Map: ©
            OpenStreetMap contributors, OpenMapTiles, OpenFreeMap. Fares: the agencies’ published fares (see each fare’s
            basis line). PATH times come from the official timetable file PATH publishes on panynj.gov. For any date
            that file doesn’t cover, they come from the timetables on PATH’s website (its regular schedule plus the
            holiday timetables it posts; planned work isn’t included).
          </p>
        </Section>
      </main>
    </div>
    </>
  );
}
