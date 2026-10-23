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
   there's none for that place, Faida falls back to its own summary.
3. The questions come from `questions` (English + Kiswahili; `askIf` skips
   follow-ups that don't apply).
4. At the end, `src/forms/fill.js` writes each answer at its `placements`
   position in pen-blue, ticks boxes, and sends the PDF with the
   `leaveBlank` steps (signatures, chief, school) and `documents` to attach.
5. If `validUntil` has passed, Faida says the form is from an earlier cycle
   and to check with the office.

## Adding a form

1. Download the official PDF from the body's own site.
2. Draft the map with Claude:

   ```bash
   node scripts/draft-form-spec.js <form.pdf> ngcdf-<place>-secondary ngcdf-bursary "<Constituency>" <source-url>
   ```

   It writes `forms/<id>/template.pdf`, `forms/<id>/spec.draft.json` and a
   preview filled with sample answers in `data/form-previews/<id>.pdf`.
3. **Check the preview page by page.** Fix any `x` / `y` in the draft that
   misses its line or box. Placements are in PDF points from the bottom-left
   of the page, and `y` is the text baseline.
4. Check `validUntil`, `returnTo` (just the office name) and the Kiswahili.
5. Rename `spec.draft.json` to `spec.json`. Only `spec.json` is live.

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
| `placements[]` | `page`, `x`, `y`, then either `key` (with optional `maxWidth`, `format`: `money`/`upper`/`title`, `size`, `default`) or `tick: { key, equals }` |
| `leaveBlank[]` | What Faida doesn't fill, and who completes it |
| `documents[]` | Attachments the form asks for |

Identity fields (student, parent, IDs, phones) are listed in
`PII_FIELD_KEYS` in `src/lib/privacy.js`, so they're encrypted while an
application is in progress and redacted once it's stored. Add new keys there
when a form introduces them.
