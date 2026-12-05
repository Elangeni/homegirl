# Foundation setup

One-time steps that need your accounts. Everything else is built by agents.

## 1. Supabase (Free plan for now)

1. Create a project at [supabase.com](https://supabase.com). Note its **project ref**.
2. Link and push the schema from this repo:

   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```

   This creates the pattern tables with their unique keys, owner-only row-level security, and the private `pattern-images` bucket.
3. **Authentication → Sign In / Providers:** turn **off** "Allow new users to sign up". Homegirl has exactly one user.
4. **Authentication → Users → Add user:** create yourself with email and a password of at least 12 characters. Tick "Auto confirm user".
5. **Authentication → URL Configuration:** set Site URL to your Vercel address and add `https://<your-vercel-address>/auth/confirm` to the redirect URLs.
6. **Authentication → Emails → Reset password:** paste the body of [`supabase/templates/recovery.html`](../supabase/templates/recovery.html).
7. **Project Settings → API keys:** copy the project URL and the **publishable** key. Never use the secret key in the app.

## 2. Local development

```bash
cp .env.example .env.local   # fill in the two Supabase values
npm install
npm run dev
```

Open <http://localhost:3000>. You land on the sign-in screen. Every page needs a session, and signed out, nothing loads.

Checks that CI also runs:

```bash
npm run lint && npm run typecheck && npm test && npm run check:secrets && npm run build
```

## 3. Vercel (Hobby)

1. Import the GitHub repository in Vercel. The framework preset is detected as Next.js.
2. Add the environment variables from `.env.example`. Set `NEXT_PUBLIC_SITE_URL` to the Vercel address.
3. Every merge to `main` deploys. Pull requests get preview deployments.

## 4. Devices

- **Laptop and phone:** open the Vercel address and sign in once.
- **Raspberry Pi:** see [pi-kiosk.md](pi-kiosk.md).

## Receipt fixtures

When a receipt fails to parse, turn it into a sanitized fixture before anything is committed:

```bash
printf 'Your Name\n123 Your Street\n' > .fixture-redactions   # gitignored
npm run fixture:sanitize -- path/to/raw-receipt.eml shop-slug
```

The script replaces names, addresses, email addresses, order numbers, download links and tracking tokens with placeholders. It refuses to write the fixture if anything secret-looking survives. CI blocks any commit that still contains an email address, token or signed URL.
