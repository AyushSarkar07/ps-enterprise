# PS Enterprise (formerly PS Drishti)

Internal outdoor-media operations platform for P.S. Enterprise (Siliguri). Phase 1 covers property, clients and bookings. See [docs/BLUEPRINT.md](docs/BLUEPRINT.md) for the design, rules and open decisions.

Stack: Next.js 15 (App Router, TypeScript, Tailwind v4) · Supabase (Postgres, Auth with phone OTP, Storage) · Leaflet/OpenStreetMap · @react-pdf/renderer.

## Run the tests

```bash
npm install
npm test
```

The tests apply the real migrations to an in-process Postgres (PGlite) and check every Phase 1 rule. They also import the real master template if it is found at `~/PS-DRISHTI/Drishti-Master-Data-Template.xlsx`; set `DRISHTI_TEMPLATE` to point elsewhere.

## Set up a Supabase project

1. Create a project on the client's own Supabase account (region: Mumbai).
2. Apply the migrations in `supabase/migrations` in order: `supabase db push` with the Supabase CLI, or paste each file into the SQL editor.
3. SMS sign-in through MSG91. MSG91 is not one of Supabase's built-in SMS providers, so it is connected through the **Send SMS hook** in `supabase/functions/send-sms-msg91`:
   - In MSG91, register the sender ID and an OTP template with DLT (mandatory in India; allow a few days). The template's variable must be `##OTP##`.
   - Under Authentication → Providers → Phone, enable phone sign-in and **disable sign-ups**.
   - Under Authentication → Hooks, add a **Send SMS** hook of type HTTPS and copy its secret.
   - Set the function's secrets and deploy it:
     ```bash
     supabase secrets set SEND_SMS_HOOK_SECRET="v1,whsec_…" MSG91_AUTH_KEY="…" MSG91_TEMPLATE_ID="…"
     supabase functions deploy send-sms-msg91 --no-verify-jwt
     ```
   - Point the hook at `https://<project>.supabase.co/functions/v1/send-sms-msg91`.
   - Until DLT approval comes through, use Supabase's test phone numbers (Authentication → Providers → Phone → test OTPs) for development. The dashboard will not save the Phone provider without SMS provider fields, so `ps-drishti-dev` has placeholder Twilio values (`not-used-dev-test-only`); test numbers never reach the provider. The dev Super Admin test login (number and code) is in `.env.local` as `DEV_TEST_PHONE` / `DEV_TEST_OTP`, and its test OTP expires on 3 Dec 2026.
4. Create the owner's sign-in under Authentication → Users → Add user, using their phone number. Then run:
   ```sql
   insert into public.profiles (user_id, full_name, phone, role_key)
   values ('<auth user id>', '<Owner name>', '+91XXXXXXXXXX', 'super_admin');
   ```
   The owner adds everyone else from Settings → Users.
5. Copy `.env.example` to `.env.local` and fill in the URL, the anon key and the service-role key (the service-role key is server only).
6. Start the app:
   ```bash
   npm run dev
   ```

## Import the estate

```bash
npm run import:dry -- --file "/path/Drishti-Master-Data-Template.xlsx"
```

Read `reports/import-preview.md`, settle the errors and warnings, then run the commit:

```bash
DATABASE_URL="postgres://…" npm run import:commit -- --file "/path/Drishti-Master-Data-Template.xlsx"
```

If you have no database connection string (for example, only dashboard access), the same data can be loaded through a temporary one-time gate: create `supabase/import_master_data.sql` plus a token-guarded `public.import_master_gate` function, run `npx tsx scripts/import/send-via-gate.ts --file … --token-file …`, then drop the gate. This is how `ps-drishti-dev` was loaded on 3 Nov 2026 (job `247eefc7`); the gate was removed straight after.

The commit runs as one transaction. It refuses a file that has already been imported and refuses to run into a non-empty master. Findings appear in the app under Data quality.

## Rules that live in the database, not the UI

- There are no direct table writes for signed-in users. Every change is a function that checks permissions and writes the activity log.
- Overlapping bookings on a face are blocked by an exclusion constraint. Pools are capacity-checked under a row lock.
- Money (booked rates, values, rent paid, bank details) sits in separate tables that only the Super Admin can read.
- The activity log is append-only.
