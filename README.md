# Faida — Kenya's Services Agent

Faida is an agent that captures everything on offer to Kenyans, from every source:
national government, counties and wards, NGOs, foundations, SACCOs, co-operatives,
employers and colleges. Grants, jobs, training, bursaries, cash transfers, health
cover, farm inputs, tenders, unclaimed money, permits and tax. It messages people
when something fits them or falls due, then takes it up end to end with their
consent (using browser-use agents where there's no API, and guiding them where it
has to be USSD, paper or in person) and tracks every case. Organisations list an
offer once and Faida brings it to the people it's for. Nobody has to know what to
ask for. WhatsApp is its first channel.

See [`docs/PRODUCT.md`](docs/PRODUCT.md) for the full product doc.

## Projects

| Folder | Description |
|--------|-------------|
| [`faida-export/`](faida-export/) | The agent's WhatsApp channel and backend (Node.js + Baileys) |
| [`faida-dashboard/`](faida-dashboard/) | Next.js app: the public site (static, in `public/site/`), with the organisations page at `/` and the people page at `/people`; the admin dashboard at `/admin`; and the partner workspace at `/org` (docs/PILOT.md) |

## Docs

- [`docs/PRODUCT.md`](docs/PRODUCT.md) — product vision, delegation model, roadmap
- [`docs/OPPORTUNITY-MATRIX.md`](docs/OPPORTUNITY-MATRIX.md) — everything Faida can match and take up, and who offers it
- [`docs/AGENT-ARCHITECTURE.md`](docs/AGENT-ARCHITECTURE.md) — state machine audit and the Claude agent design
- [`docs/PILOT.md`](docs/PILOT.md) — pilot spec: one partner programme followed end to end, in WhatsApp and the organisation dashboard, on shared records
- [`docs/landing/BRIEF.md`](docs/landing/BRIEF.md) — landing page design brief; [`README`](docs/landing/README.md) for run and deploy
- [`docs/landing/COPY-REVIEW.md`](docs/landing/COPY-REVIEW.md) — copy and presentation review of the landing page, with proposed rewrites
- [`docs/landing/MESSAGING.md`](docs/landing/MESSAGING.md) — the opportunity matrix mapped to messages for organisations, programme teams and people; the structure of both pages
- [`docs/landing/PLAIN-LANGUAGE-AUDIT.md`](docs/landing/PLAIN-LANGUAGE-AUDIT.md) — plain-language audit of both pages: findings by impact, with what can be fixed now and what needs a decision
- [`.agents/product-marketing.md`](.agents/product-marketing.md) — positioning, audience, objections and voice, read by the marketing skills
- [`docs/archive/`](docs/archive/) — early build conversations

## Quick start (agent backend)

```bash
cd faida-export
npm install
npm run simulate   # test in terminal
npm test           # run tests
npm start          # connect to WhatsApp
```

See [`faida-export/README.md`](faida-export/README.md) for full documentation.

## Quick start (dashboard)

```bash
cd faida-dashboard
cp .env.local.example .env.local   # set SUPABASE_* and ADMIN_PASSWORD
npm install
npm run dev                        # http://localhost:3001 (organisations), /people, and /admin after signing in
```

Database setup: [`faida-export/supabase/migrations/README.md`](faida-export/supabase/migrations/README.md).

Built by [Munene](https://munene.dev) · Kenya 🇰🇪
