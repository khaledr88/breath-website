# Breath. — Barbershop Website (Supabase-backed)

A premium barbershop booking site: landing page, full booking flow,
cancel-a-booking flow, and a password-protected admin dashboard — backed
by a real hosted database (Supabase), so it works across devices.

## Folder structure

```
breath-project/
├── index.html                 → the whole site (landing + booking + cancel + admin)
├── css/
│   └── style.css               → all styling (design tokens at the top)
├── js/
│   ├── supabase-config.js       → YOUR project URL + anon key go here
│   └── app.js                   → all app logic (routing, booking engine, admin)
├── supabase/
│   └── schema.sql                → run this once in Supabase to set everything up
└── README.md
```

## Setup — full walkthrough

See the step-by-step guide provided in chat for the complete Supabase +
Vercel setup. Short version:

1. Create a free Supabase project.
2. Run `supabase/schema.sql` in the Supabase SQL Editor.
3. Create an admin user under Authentication → Users.
4. Paste your Project URL + anon key into `js/supabase-config.js`.
5. Deploy the folder to Vercel (or open `index.html` locally to test).

## Admin panel

Footer → **Admin** → sign in with the email/password you created in
Supabase Authentication.

## Security model

- Public visitors can only ever **create** a booking. They cannot read the
  full reservation list — RLS (Row Level Security) blocks it at the
  database level, not just in the UI.
- Cancelling/looking up a booking as a customer goes through narrow
  database functions (`lookup_bookings_by_phone`, `lookup_bookings_by_code`,
  `cancel_booking_public`) that only ever touch the matching row(s) — never
  the whole table.
- Only an authenticated admin (logged in via Supabase Auth) can read, edit,
  or delete reservations, and manage services/blocked hours.

## Editing

- **Colors, spacing, fonts** — CSS custom properties at the top of
  `css/style.css` under `:root`.
- **Copy / page structure** — `index.html`.
- **Booking logic, admin logic, validation** — `js/app.js`.
- **Database schema & security rules** — `supabase/schema.sql`.
