# PS Drishti: technical blueprint (Phase 1)

Prepared 2 November 2026 from the consolidated dossier, the Phase 1 SOW, the commercial proposal and the estate spreadsheets (30-06-26 and 27-07-26). It describes the code in this repository: every rule below is implemented and covered by a test unless it is listed under "Not built yet".

---

## 1. How P.S. Enterprise operates (as the software needs to see it)

- **The asset is the face, not the structure.** P.S. Enterprise sells advertising space on about 1,000 structures across 10 districts of North Bengal and Sikkim. A one-sided hoarding is one sellable unit. A both-sided board is two (some booths are four). A kiosk or pole site is a **pool of units**: Darjeeling Town has 386 poles, and clients take allocations from it ("75 of 286").
- **Revenue comes from bookings.** Each booking is one client on one face for a period at a monthly rate. Occupancy is high (86% in the dossier), so what matters most is knowing **what frees up next** and **whether a "free" board is really free**. A board whose booking has ended still carries the old client's flex until the field team removes it.
- **Sources of truth today:** the site list (Excel, maintained by the office) and Tally for accounts. The site list holds one status per row ("client name" or "Dispute"). It has no booking dates, no GPS and no lease data, and client names are inconsistent. Double bookings are written as "Client A / Client B" in a single cell.
- **Control problem:** the owner needs base prices open to the office and **actual booked rates closed**. Changes to the master need the owner's sign-off, and everything has to be attributable to a person.
- **Landlords:** the land under a structure belongs to a private owner or to the government. Only 21 of 1,050 records currently name the owner.

Business-level figures supplied separately (47 ongoing clients, top 4 = 52.2% of revenue) are not forced onto the data. The master holds 52 clients, and the dashboard reports what the records say.

## 2. Phase 1 feature breakdown

| # | Module | What is built | Where |
|---|---|---|---|
| 1 | Property & inventory master | Unique `DISTRICT-NNNN` codes kept from the template. Every field in the brief, with area calculated and composite sizes (`11x5+6x5`) kept verbatim. Faces generated from side, face count and quantity. Searchable list with district, type, status, lighting, side and flex filters. Detail page with photos, faces, bookings, commercial block, landlord and lease, routine edits and history. Add and edit go through approval. | `properties`, `property_faces`, `property_photos`, `/properties` |
| 2 | Client master & 360 | Configurable segments, agency flag, GSTIN/PAN validation, 12-month rollups. The 360 page has a selectable period, bookings, active boards, distinct boards, average duration, history, the client's boards on a map and value (admin only). | `clients`, `client_summary()`, `client_value()`, `/clients` |
| 3 | Bookings | Create with client, property, face, units, dates, amount, PO number and PO file. Live clash check shows the conflicting client and dates and offers the earliest free start. Views: Active, Ending in 30 days, Flex not removed, Dates pending, Upcoming, Ended, Cancelled. Actions: mark flex removed, enter or change dates, cancel. | `bookings`, `create_booking()`, `/bookings` |
| 4 | Availability & vacancy PDF | Free now, within 30 days, within 60 days, or on a chosen date. Filters for district, city, locality, type, lighting, side and minimum area. One-page-per-property PDF with photo, code, location, specification and base rate only. Each export is logged. | `property_state()`, `/availability`, `/availability/pdf` |
| 5 | Dashboard & estate map | Status tiles, free-to-sell list, needs-attention pane and district table, all computed live by `estate_summary()`. Leaflet map coloured by status with district, type, status and client filters, plus a "Location pending" list for properties without GPS. Nothing is placed at a guessed location. | `/`, `/map` |
| 6 | Roles & money visibility | Four roles built from 24 permissions held as data. Money sits in separate tables that only `money.view` can read, so it is enforced in Postgres, not just hidden on screen. | migrations 0100, 0500 |
| 7 | Owner approval & activity log | Change requests store before and after values and leave the live record untouched. Approve, reject or send back. A request becomes stale if the property changed underneath it, and nobody can approve their own request. The log is append-only, enforced by a trigger, and keeps money values in a separate admin-only table. | `property_change_requests`, `activity_log`, `/approvals`, `/activity` |
| 8 | Landlord master | Private or government type, tax name and rate, boards held with lease and rent. Bank details are admin only and the log records "changed", never the numbers. | `landlords`, `landlord_bank_accounts`, `/landlords` |
| 9 | Disputes | Register with reason, age and resolution. A property can have only one open dispute. Disputed boards cannot be booked and drop out of availability. History is kept after resolution. | `disputes`, `/disputes` |
| + | Data quality & import | Dry-run report, a single-transaction commit, refusal to import the same file twice, findings stored per import, a reconciliation queue, and completeness counters. | `scripts/import`, `/data-quality` |

## 3. Database schema

Migrations are in `supabase/migrations`, applied in order:

| Migration | Contents |
|---|---|
| `0100_foundation` | `roles`, `permissions`, `role_permissions`, `profiles`; helpers `app.has_perm()`, `app.require_perm()`, `my_permissions()` |
| `0200_core_tables` | `districts`, `holding_types` (with `is_pooled`), `client_segments`, `activity_log` + `activity_log_money`, `landlords` + `landlord_bank_accounts`, `properties`, `property_rates`, `property_financials`, `property_faces`, `property_photos`, `clients`, `client_aliases`, `disputes`, `property_change_requests`, `import_jobs`, `import_issues` |
| `0300_bookings` | `bookings` (with exclusion constraint), `booking_financials`, `booking_attachments`, capacity functions, `face_state()`, `property_state()`, `estate_summary()`, `client_summary()`, `client_value()`, views `property_overview`, `booking_overview` |
| `0400_write_api` | Every mutation, as SECURITY DEFINER functions |
| `0500_security` | RLS policies and grants |
| `0600_storage` | Private buckets `property-photos` and `purchase-orders` with permission-checked policies |

```mermaid
erDiagram
  districts ||--o{ properties : contains
  holding_types ||--o{ properties : types
  landlords ||--o{ properties : "owns land under"
  landlords ||--o| landlord_bank_accounts : "admin only"
  properties ||--|| property_rates : "base rate"
  properties ||--o| property_financials : "admin only"
  properties ||--|{ property_faces : "sold as"
  properties ||--o{ property_photos : has
  properties ||--o{ disputes : "flagged by"
  properties ||--o{ property_change_requests : "edited via"
  client_segments ||--o{ clients : groups
  clients ||--o{ client_aliases : "spelt as"
  clients ||--o{ bookings : books
  property_faces ||--o{ bookings : "occupied by"
  bookings ||--o| booking_financials : "admin only"
  bookings ||--o{ booking_attachments : "PO files"
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : ""
  roles ||--o{ profiles : "assigned to"
  activity_log ||--o| activity_log_money : "admin only"
  import_jobs ||--o{ import_issues : found
```

Design choices worth knowing:

- **Status is derived, never typed in.** "Booked / Partly booked / Available" comes from bookings and faces. "Disputed" comes from an open dispute. Only `maintenance` and `construction` are set by hand (`op_status`). So a property can never show Available while it has an active booking: there is no field to get out of step.
- **Bookings keep the client's name at booking time** (`client_name_snapshot`), so renaming a client does not rewrite history.
- **Original spreadsheet values** are kept in `source jsonb` on every imported property, booking, client and landlord.
- **Ready for Phase 2 and 3 without a rewrite.** Expenses, maintenance jobs and stock key on `property_id`. Invoices key on `booking_id` (with `booking_financials` as the amount source). Rate cards get their own versioned table, and installation projects become properties through the existing `apply_property_change`. New roles (maintenance, field, billing) are inserts into `roles` and `role_permissions`.

## 4. Application architecture

```
Browser (desktop + phone)
   │  Next.js 15 App Router (server components; React 19)
   │  ├─ pages read via Supabase as the signed-in user  → RLS applies to every query
   │  ├─ server actions call database functions (rpc)    → permission check + validation + log, one transaction
   │  ├─ /availability/pdf renders the vacancy PDF on the server (@react-pdf/renderer)
   │  └─ service-role key used in exactly one place: creating a staff sign-in (Settings → Users)
   ▼
Supabase (client-owned account)
   ├─ Postgres: schema, constraints, RLS, write API, derived status
   ├─ Auth: phone + OTP, no passwords, sign-up disabled (shouldCreateUser=false)
   └─ Storage: private buckets, signed URLs only
Map tiles: OpenStreetMap via Leaflet (no key; switch to a paid tile provider if usage grows)
```

The browser only ever gets the anon key and the user's session. The service-role key and `DATABASE_URL` stay on the server or on the import machine (`.env.example`).

## 5. Permission matrix (enforced by RLS and the write API)

| Capability | Super Admin | Sales | Stock Manager | View Only |
|---|:-:|:-:|:-:|:-:|
| See properties, faces, photos, bookings, clients, landlords, disputes | ✓ | ✓ | ✓ | ✓ |
| See base rate | ✓ | ✓ | ✓ | — |
| See booked rates, booking/client values, rent paid out, money in the log | ✓ | — | — | — |
| See and edit landlord bank details | ✓ | — | — | — |
| Create clients and bookings, enter booking dates and amounts (write-only for Sales) | ✓ | ✓ | — | — |
| Cancel bookings | ✓ | ✓ | — | — |
| See PO files | ✓ | ✓ | — | — |
| Export vacancy PDF | ✓ | ✓ | — | — |
| Submit new properties and core edits | ✓ (applies directly) | — | ✓ (goes to approval) | — |
| Routine edits and photos; maintenance or construction status | ✓ | — | ✓ | — |
| Mark flex removed | ✓ | — | ✓ | — |
| Raise a dispute | ✓ | ✓ | ✓ | — |
| Resolve a dispute | ✓ | — | — | — |
| Approve, reject or return changes | ✓ (never own) | — | — | — |
| Full activity log, imports, data quality, users and settings | ✓ | — | — | — |

Deactivating a user (`profiles.active = false`) removes every permission on the next request.

## 6. Booking and availability logic

**Faces.** One-sided boards have face `A`. Both-sided boards have `A`, `B` and so on up to the face count. Pooled types (kiosk, kiosk + high mast, electric pole) with quantity above 1 get a single `POOL` face whose capacity is the quantity, and bookings take `units` from it.

**Double-booking prevention, three layers:**
1. **Exclusive faces:** the `EXCLUDE USING gist (face_id WITH =, period WITH &&)` constraint. Postgres refuses an overlap whatever the write path (tested by inserting past the API).
2. **Pools:** a trigger locks the face row and checks peak concurrent units over the new period. The row lock serialises two people booking the same pool at once. "75 of 286" leaves 211 sellable, and non-overlapping allocations don't add up against each other.
3. **`check_booking()` / `create_booking()`** return a readable refusal: the clashing bookings (client, dates, units) and the earliest start date for the same duration.

**Lifecycle (derived):** `dates_pending` → `upcoming` → `active` → `ended_flex_up` → `ended` (after flex removal), plus `draft` and `cancelled`.

**Flex removal.** After the end date the face stays occupied for "free now" until someone with `booking.flex_mark` records the removal (who and when are logged). Forward availability ("free in 30 days") is worked out from end dates. A new booking for the next client is **allowed with a warning** while the old flex is up (see decision D6).

**Undated bookings.** All 920 imported bookings have no dates, because the source has none. They occupy the face with an open-ended period, so a board is never sold twice because a date is missing. "Free from" shows *Dates pending* until someone enters dates in Bookings → Dates pending.

**Property status precedence:** disputed > construction > maintenance > booked > partly booked > available. *Flex up* and *needs reconciliation* show as separate flags.

## 7. Approval workflow

1. A Stock Manager saves a new property or a change to a core field. Core fields are district, city, place, GPS, holding type, size, side, faces, quantity, lighting, landlord, lease dates and base rate.
2. `submit_property_change()` type-checks the values, drops fields that didn't change, stores the proposal with a snapshot of the live values, and logs it. The live record is untouched.
3. The owner sees the request in **Approvals** (oldest first, current next to proposed, works on a phone).
4. **Approve** applies the change, regenerates faces if side or quantity changed (refused if that would orphan a booking) and logs it. A new property gets the next estate-wide code. **Reject** and **Send back** need a reason. Both leave the record as it was.
5. If the property changed after submission, approval is refused as stale and the request has to be sent back.
6. The owner's own edits apply immediately and are still logged. Nobody can approve their own request.

Routine edits (remarks, landmark, description, photos) and maintenance status don't need approval.

## 8. Data import and reconciliation

**Pipeline:** `normalize.ts` (pure, no database) → dry-run report → `commit.ts`, which runs in **one transaction** over a direct Postgres connection.
- It refuses a file that was already imported, and refuses to run into a non-empty master.
- Missing values stay empty. Nothing is merged on similar spelling, and the template's default "Monthly" rent cycle is not imported as if it were a fact.

**Result on the real template** (`Drishti-Master-Data-Template.xlsx`, tested end to end against Postgres):

| | |
|---|---|
| Imported | 1,050 properties, 920 bookings, 52 clients, 19 landlords, 30 open disputes |
| Status after import | 763 booked, 142 partly booked, 115 available, 30 disputed. This matches the dossier's 905 / 115 / 30. |
| Held back (errors) | **7 bookings** where a second client sits on a face the board doesn't have: JAL-0030, COB-0270, SIL-0478, DAR-0499, DAR-0527, SIL-0561, DAR-1043. They are the "double booking" sites from the Empty List. |
| Pool totals that don't add up | JAL-0222 (50 of 246 allocated), COB-0313 (84 of 85), DAR-0418 (75 of 286 + 100 of 311 on 386 poles), COB-0688 (50 + 50 of "150" on 200) |
| Pool totals unknown | ALI-0352, ALI-0353, JAL-0585 ("40 of ?") |
| Flagged "needs reconciliation" | 14 properties. They can't take new bookings and stay out of availability until the owner clears them with a note. |
| Gaps reported, not filled | GPS 0/1,050 · lease dates 0/1,050 · base rate missing 258 · booking dates 0/920 · booking rate missing 192 · segments 0/52 · landlord bank details 0/19 · photos 0 |

Allocations such as "43 of 43" that add up to the property quantity across co-tenants are treated as consistent. Only real mismatches are flagged.

## 9. Screens

`/login` (phone OTP) · `/` Overview · `/properties` list, `/properties/[id]` detail, `/properties/new`, `/properties/[id]/edit` · `/bookings` (views), `/bookings/new` (search → form with live clash check and PO upload) · `/clients`, `/clients/[id]` (360), `/clients/new`, `/clients/[id]/edit` · `/availability` + `/availability/pdf` · `/map` · `/landlords`, `/landlords/[id]` · `/approvals` · `/disputes` · `/activity` · `/data-quality` · `/settings` (users, role matrix, segments).

Navigation is built from the permission set. Each page checks the permission again, and the database checks it a third time.

## 10. Development sequence

Done in this pass:
1. Schema, constraints, RLS and write API.
2. Rule tests: 23 scenarios, plus a full import of the real template, 24 tests in all against real Postgres.
3. Importer with dry-run report.
4. App shell and all Phase 1 screens. The app typechecks and passes a production build.

Next:
5. Create the client's Supabase project, apply the migrations, set up the SMS provider and register the first owner account.
6. Settle the decisions below, then reconcile the data and commit the import.
7. Walk through every screen per role on desktop and phone with real data, and fix what that turns up.
8. Field capture of GPS and photos, then booking dates, then lease and landlord details.
9. Bengali/Hindi strings, once screen coverage is agreed.
10. One cycle running alongside Excel, then retire the spreadsheet.

## 11. Not built yet / not verified

- **Not run against a live Supabase project.** RLS and the write API are tested in Postgres (PGlite) with a stand-in for Supabase Auth. Storage policies, phone OTP and the screens themselves have not been exercised end to end.
- **Language switching (Bengali/Hindi):** `profiles.locale` exists, but no strings are translated.
- **Browser upload wizard for imports:** the import runs from a trusted machine (`npm run import:dry`, then `import:commit`). Findings and reconciliation are handled in the app.
- **Editing a booking's client or face:** done today by cancelling and rebooking (both logged).
- **Notifications:** the approval count shows as a badge only. There is no SMS or push.

## 12. Decisions (settled 3 November 2026)

| # | Decision | Answer | What it means in the code |
|---|---|---|---|
| D1 | Which snapshot to load | **30-06-26 template, as is** | Import `Drishti-Master-Data-Template.xlsx` unchanged. The July changes in the 27-07-26 list (about 217 status changes, 13 new sites, the new client "Sikhar") are then made in the app as normal bookings, cancellations, new properties (through approval) and a new client, so each one is logged and attributed. |
| D2 | Booking dates for the 920 imported bookings | **Sales enters them in the app** | Import undated. Sales works through Bookings → Dates pending, using POs and agreements. Undated bookings keep their boards blocked until dated. |
| D3 | The 7 face clashes | **Owner decides each one** | First client imported, second held, board flagged for reconciliation. Resolved on Data quality by correcting the face count (through approval) or rebooking, then clearing the flag with a note. |
| D4 | Pole and kiosk sites | **Sold per pole** | One unit = one pole regardless of sides; capacity = quantity. The 7 sites with inconsistent or unknown totals stay blocked until reconciled. |
| D5 | Siliguri | **Its own district** | `SIL-` codes kept for the 79 sites. |
| D6 | Flex still up | **Allow the next booking, with a warning** | Current behaviour unchanged. |
| D7 | SMS / OTP provider | **MSG91** | MSG91 is not a built-in Supabase provider, so it is wired through Supabase's Send SMS hook: `supabase/functions/send-sms-msg91`. Needs DLT registration of the sender ID and OTP template on the client's MSG91 account (see README). Not yet deployed or tested against MSG91. |
| D8 | Relationship to the Appycodes build | **This codebase replaces it** | This is the production system. Nothing from the Appycodes demo is reused; its shared demo logins must not be carried into production. |

Defaults kept, to confirm when convenient:
- Sales can cancel bookings.
- Agencies are recorded on the booking (`agency_name`) and can also be flagged as a client.
- Lighting, faces and quantity count as core (approval) fields.
- Client value is the monthly rate pro-rated by day.
- Imported disputes use the import date because the real date is unknown, and the screen says so.

Follow-up the business needs to handle (not software): because this replaces the Appycodes build, the existing Phase 1 agreement with Appycodes (₹2,35,000 + GST, 50% advance) needs to be settled with them directly.
