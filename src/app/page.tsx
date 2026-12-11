import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import {
  ArrowRight,
  ChevronLeft,
  CircleCheck,
  CreditCard,
  Gauge,
  MapPin,
  Printer,
  Receipt,
  ShieldCheck,
  Users,
  Zap,
} from "lucide-react";
import { auth } from "@/auth";
import { getRoleHomePage } from "@/server/auth/routes";
import "@/styles/home.css";

/* Outline of Lebanon, drawn from real border and coastline coordinates (smoothed) */
const LEBANON_PATH =
  "M44 551 C37 549 50 550 54 542 C58 534 64 508 67 500 C70 492 67 502 72 491 C77 480 89 451 96 436 C103 421 108 416 115 401 C122 386 132 359 136 347 C140 335 141 337 142 328 C143 319 140 298 142 292 C144 286 150 293 155 291 C160 289 167 284 171 280 C175 276 178 277 181 267 C184 257 185 237 187 222 C189 207 189 189 192 179 C195 169 200 165 203 161 C206 157 204 162 208 155 C212 148 221 123 227 116 C233 109 239 118 245 113 C251 108 259 93 264 84 C269 75 273 64 276 59 C279 54 277 54 282 54 C287 54 296 59 304 59 C312 59 321 58 330 56 C339 54 350 48 359 49 C368 50 376 56 383 59 C390 62 394 62 401 70 C408 78 421 93 428 107 C435 121 439 140 442 155 C445 170 454 180 445 196 C436 212 406 235 389 251 C372 267 356 281 341 292 C326 303 312 301 300 316 C288 331 277 362 269 382 C261 402 256 418 250 436 C244 454 244 482 235 492 C226 502 209 493 197 494 C185 495 172 491 164 496 C156 501 154 517 150 526 C146 535 148 548 139 552 C130 556 112 552 96 552 C80 552 51 553 44 551 Z";

const cities = [
  { name: "Tripoli", x: 240, y: 123, side: "left" },
  { name: "Baalbek", x: 338, y: 257, side: "right" },
  { name: "Beirut", x: 152, y: 296, side: "left" },
  { name: "Zahle", x: 256, y: 308, side: "right" },
  { name: "Sidon", x: 120, y: 401, side: "left" },
  { name: "Tyre", x: 75, y: 494, side: "left" },
] as const;

const features = [
  {
    icon: Gauge,
    title: "Meter readings",
    text: "Readers submit readings on their routes, and unusual ones are flagged for review.",
  },
  {
    icon: Receipt,
    title: "Monthly bills",
    text: "Bills are generated from the month's tariff, with itemized charges.",
  },
  {
    icon: CreditCard,
    title: "Payments & receipts",
    text: "Collectors record full or partial payments and print a receipt on the spot.",
  },
];

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`home-brand${dark ? " home-brand-dark" : ""}`}>
      <div className="home-logo">
        <Zap size={22} strokeWidth={2.2} />
      </div>
      <span className="home-brand-name">
        Watt<span className="home-brand-accent">Pay</span>
      </span>
    </div>
  );
}

/* Decorative phone showing the subscriber portal, with callouts around it */
function HeroStage() {
  return (
    <div className="home-stage" aria-hidden="true">
      <div className="home-stage-ring home-stage-ring-outer" />
      <div className="home-stage-ring home-stage-ring-inner" />
      <div className="home-stage-arc" />


      {/* Phone */}
      <div className="home-phone">
        <div className="home-phone-notch" />
        <div className="home-phone-screen">
          <div className="home-phone-header">
            <span className="home-phone-back">
              <ChevronLeft size={14} strokeWidth={2.2} />
            </span>
            <span>My bills</span>
          </div>

          <div className="home-phone-bill">
            <div className="home-phone-bill-top">
              <span>December bill</span>
              <Zap size={16} strokeWidth={2.2} />
            </div>
            <p className="home-phone-amount">USD 78.60</p>
            <p className="home-phone-meta">212 kWh · 10A plan</p>
            <div className="home-phone-progress">
              <span />
            </div>
            <div className="home-phone-bill-bottom">
              <span>USD 45.00 paid</span>
              <span>Partial</span>
            </div>
          </div>

          <p className="home-phone-section">Recent receipts</p>
          <div className="home-phone-row">
            <CircleCheck size={16} strokeWidth={2} />
            <span>November · paid in full</span>
          </div>
          <div className="home-phone-row">
            <CircleCheck size={16} strokeWidth={2} />
            <span>October · paid in full</span>
          </div>
          <div className="home-phone-row">
            <CircleCheck size={16} strokeWidth={2} />
            <span>September · paid in full</span>
          </div>
        </div>
      </div>

      {/* Callouts */}
      <div className="home-callout home-callout-mint">
        <Gauge size={20} strokeWidth={2} />
        <p>Readings checked before billing</p>
      </div>

      <div className="home-callout home-callout-orange">
        <Receipt size={18} strokeWidth={2} />
        <p className="home-callout-amount">USD 33.60</p>
        <span className="home-callout-tag">Outstanding</span>
      </div>

      <div className="home-callout home-callout-blue">
        <ShieldCheck size={20} strokeWidth={2} />
        <p>Every payment is safe and gets a receipt.</p>
      </div>

      <div className="home-callout-pill">
        <Printer size={16} strokeWidth={2} />
        Receipt printed
      </div>
    </div>
  );
}

function LebanonMap() {
  return (
    <svg className="home-map" viewBox="0 0 480 600" role="img" aria-label="Map of Lebanon">
      <defs>
        <linearGradient id="home-map-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5eead4" />
          <stop offset="100%" stopColor="#0d9488" />
        </linearGradient>
      </defs>

      {/* Smooth country shape with a soft shadow */}
      <path d={LEBANON_PATH} className="home-map-shadow" />
      <path d={LEBANON_PATH} fill="url(#home-map-fill)" className="home-map-shape" />

      {cities.map((city, index) => (
        <g key={city.name}>
          <circle
            cx={city.x}
            cy={city.y}
            r="16"
            className="home-map-pulse"
            style={{ animationDelay: `${index * 0.5}s` }}
          />
          <circle cx={city.x} cy={city.y} r="7" className="home-map-dot" />
          <text
            x={city.side === "left" ? city.x - 16 : city.x + 16}
            y={city.y + 5}
            textAnchor={city.side === "left" ? "end" : "start"}
            className="home-map-label"
          >
            {city.name}
          </text>
        </g>
      ))}
    </svg>
  );
}

function Landing() {
  return (
    <main className="home-page">
      {/* ===== HERO (navy, centered) ===== */}
      <section className="home-hero">
        <div className="home-hero-glow" />

        <nav className="home-nav" aria-label="Main">
          <Brand />
          <div className="home-nav-links">
            <a href="#lebanon">Lebanon</a>
            <a href="#features">Features</a>
          </div>
        </nav>

        <div className="home-hero-body">
          <div className="home-hero-content">
            <div className="home-hero-line" />
            <h1 className="home-hero-heading">
              Powering smarter
              <span className="home-hero-heading-accent">electricity management.</span>
            </h1>
            <p className="home-hero-description">
              Meter readings, monthly bills and payment collection for private
              generators, in one simple platform.
            </p>

            <Link href="/login" className="wp-button wp-button-primary home-cta">
              Sign in
              <ArrowRight size={18} strokeWidth={2} />
            </Link>

            <p className="home-hero-note">
              <ShieldCheck size={15} strokeWidth={1.8} />
              Accounts are created by your generator operator.
            </p>
          </div>

          <HeroStage />
        </div>
      </section>

      {/* ===== LEBANON ===== */}
      <section id="lebanon" className="home-section home-lebanon">
        <div>
          <p className="home-eyebrow">Made for Lebanon</p>
          <h2 className="home-title">Built for the generators that keep the lights on.</h2>
          <p className="home-text">
            Across Lebanon, neighborhood generators power homes when the grid
            can&apos;t. WattPay gives operators one clear place to follow
            readings, bills and payments, from Tripoli to Tyre and across the
            Bekaa.
          </p>

          <ul className="home-checklist">
            <li>
              <CircleCheck size={18} strokeWidth={2} />
              Amounts in USD, with a monthly tariff for each ampere plan
            </li>
            <li>
              <CircleCheck size={18} strokeWidth={2} />
              Routes and buildings that match how collectors really work
            </li>
            <li>
              <Users size={18} strokeWidth={2} />
              Subscribers can check their own bills and receipts
            </li>
          </ul>
        </div>

        <div className="home-map-panel">
          <p className="home-map-chip">
            <MapPin size={14} strokeWidth={2.2} />
            Lebanon
          </p>
          <LebanonMap />
        </div>
      </section>

      {/* ===== FEATURES ===== */}
      <section id="features" className="home-section home-features">
        <div className="home-feature-grid">
          {features.map(({ icon: Icon, title, text }) => (
            <article key={title} className="home-feature">
              <div className="home-feature-icon">
                <Icon size={18} strokeWidth={2} />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>

        <div className="home-features-heading">
          <h2 className="home-title">Everything from reading to receipt, easily.</h2>
          <p className="home-text">
            One workflow that follows each month from the meter to the payment.
          </p>
        </div>
      </section>

      {/* ===== FOOTER ===== */}
      <footer className="home-footer">
        <Brand dark />
        <p>© 2026 WattPay. All rights reserved.</p>
      </footer>
    </main>
  );
}

async function HomeContent() {
  await connection();
  const session = await auth();
  const role = session?.user?.role;

  if (role) {
    redirect(getRoleHomePage(role));
  }

  return <Landing />;
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="home-loading">
          Loading…
        </p>
      }
    >
      <HomeContent />
    </Suspense>
  );
}