# Official forms

Faida fills in the issuing body's **own** form (NG-CDF bursary forms, for a
start) and sends it to the user as a PDF on WhatsApp. Each form lives in its
own folder:

```
forms/<form-id>/
  template.pdf   the official form, exactly as published (never edited)
  spec.json      the map: questions, where each answer goes, what's left blank
```

`src/forms/registry.js` loads every folder that has both files. A form only
goes live when its `template.pdf` matches the `source.sha256` in its spec, so a
changed PDF can't be filled at the wrong positions.

## How a form is used

1. The user starts an application for an offer listed in `offerIds`
   (e.g. `ngcdf-bursary`).
2. Faida asks which constituency; `scope.constituency` picks the form. If
   none is stored for that place, Faida fetches that constituency's form from
   its NG-CDF site and maps it while the user waits (about 2–3 minutes;
   `src/forms/ondemand.js`), then messages them with the first question.
   The map is stored, so the next person from there gets it straight away.
   If nothing is published, the map is held for review, or the user replies
   SKIP, Faida falls back to its own summary.
3. The questions come from `questions` (English + Kiswahili; `askIf` skips
   follow-ups that don't apply).
4. At the end, `src/forms/fill.js` writes each answer at its `placements`
   position in pen-blue, ticks boxes, and sends the PDF with the
   `leaveBlank` steps (signatures, chief, school) and `documents` to attach.
   An encrypted copy is kept for `FAIDA_FORM_RETENTION_DAYS`; the user can
   reply *MY FORM* to get it again. *DELETE MY DATA* removes it.
5. If `validUntil` has passed, Faida says the form is from an earlier cycle
   and to check with the office.

## Adding a form

Mapping is automatic. Download the official PDF from the body's own site, then:

```bash
node scripts/map-form.js <form.pdf> ngcdf-<place>-secondary ngcdf-bursary "<Constituency>" <source-url>
```

It takes a minute or two (`src/forms/mapper.js`):

1. **Measure.** `src/forms/geometry.js` finds every blank on the form
   (dotted lines, underlines, tick boxes, brackets, empty table cells) and its
   exact position.
2. **Draft.** Claude reads the form, writes the questions (English and
   Kiswahili) and says which blank each answer goes in. Positions come from
   the measured blank, not from Claude's estimate.
3. **Check.** `src/forms/checks.js` measures the map: no answer on top of
   printed text, every required question written somewhere, ticks inside
   boxes, nothing off the page. An answer sitting on its own label is moved
   off it automatically.
4. **Look.** The form is filled with fictional answers and rendered, and
   Claude checks the pages and fixes anything that's off. Steps 3–4 repeat up
   to three times.
5. **Publish or hold.**
   - Clean checks and a confident visual pass: it's saved as `spec.json` and
     is live.
   - Anything else (including scanned forms, which can't be measured): it's
     held as `spec.draft.json`, with the reasons in `mapping.json`.

     Look at the preview in `data/form-previews/<id>.pdf` and, if it's right,
     approve it with:

     ```bash
     node scripts/map-form.js --approve <id>
     ```

Either way, `mapping.json` records each round, the model and token use.
Restart the bot (`pm2 restart faida`) to load new forms.

If the PDF hasn't changed since the live map was made, the script does
nothing; pass `--force` to map it again.

To measure the mapper against a map you trust (e.g. after changing the
model or prompts):

```bash
node scripts/compare-form-specs.js forms/<id>/spec.json <other>/spec.json
```

## Settings

| Variable | Default | |
|---|---|---|
| `FAIDA_FORMS_ON_DEMAND` | on | `off` stops fetching forms during chats |
| `FAIDA_FORM_MAPS_PER_DAY` | 10 | New forms mapped per day, at most (each costs one mapping run) |
| `FAIDA_FORMS_MODEL` | `claude-sonnet-5-5` | Model for drafting and reviewing maps |
| `FAIDA_FORM_RETENTION_DAYS` | 30 | Days each filled form is kept, encrypted, for *MY FORM* (`src/lib/formstore.js`) |

A constituency with no published form isn't looked up again for 24 hours.

## Spec reference

| Field | Meaning |
|---|---|
| `offerIds` | Offers this form is for |
| `scope.constituency` | The place it applies to (matched against what the user types) |
| `financialYear`, `validUntil` | The cycle, and the last day the form is accepted (YYYY-MM-DD) |
| `source` | Where it came from, when, and the template's SHA-256 |
| `returnTo` | Where to hand it in (`en`, `sw`) |
| `questions[]` | `key`, `type` (`text`, `choice`, `money`, `number`, `phone`, `kenyanId`, `date`), `options`, `optional`, `askIf` (`"key"` or `"key=value"`), `noneIf`, `label.en`, `label.sw` |
| `computed` | Derived values, e.g. `"balance": "totalFees - feesPaid"` |
| `placements[]` | `page`, `x`, `y` (PDF points from the bottom-left; `y` is the baseline), then either `key` (with optional `maxWidth`, `format`: `money`/`upper`/`title`, `size`, `default`) or `tick: { key, equals }`. `slot` is the measured blank it was placed on |
| `leaveBlank[]` | What Faida doesn't fill, and who completes it |
| `documents[]` | Attachments the form asks for |

Identity fields (student, parent, IDs, phones) are listed in
`PII_FIELD_KEYS` in `src/lib/privacy.js`, so they're encrypted while an
application is in progress and redacted once it's stored. Add new keys there
when a form introduces them.
