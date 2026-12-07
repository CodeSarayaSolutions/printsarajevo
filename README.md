# Print Sarajevo

Print Sarajevo combines the apparel, gift and wall-art editors with a Bosnian storefront, customer accounts and an order desk. The 3D files ship with the app under `public`. Guest carts use the browser's IndexedDB. Signing in merges the guest cart into the customer's Print Sarajevo cart.

## Backend rollout

1. Run the complete file `supabase/migrations/202612070001_commerce.sql` manually in the shared project's SQL Editor. This is the standalone migration for both a fresh install and an installation with the original Print Sarajevo tables. Skip the historical November migration on a fresh install. The commerce migration creates objects and permissions in `printsarajevo`. It uses the project's existing Supabase Auth identities and roles. It creates no Storage bucket.
2. In the Supabase Data API settings, add `printsarajevo` to the project's existing exposed schemas. In Auth settings, allow the storefront's exact `/account` and `/account?mode=recovery` redirect URLs for each deployment, including localhost on port 3087 for development. Check email sign-in, email confirmations and recovery delivery for this project. Identity and Auth email settings are project-wide. Shop profiles, orders and staff membership belong to Print Sarajevo.
3. Create `.env.local` manually in this app directory using `.env.example`. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and server-only `SUPABASE_SERVICE_ROLE_KEY` from the intended project. Leave `NEXT_PUBLIC_ARTWORK_STORAGE` empty. Restart dev or rebuild production after changing public variables.
4. Register and confirm the first administrator at `/account`. Copy their user UUID from Supabase Authentication and run the following once in SQL Editor.

   ```sql
   insert into printsarajevo.staff (user_id)
   values ('REPLACE_WITH_THE_AUTH_USER_UUID'::uuid)
   on conflict do nothing;
   ```

5. Open `/admin` to review prices, courier fees, pickup address and coupons. Courier delivery starts at 12 KM. A blank pickup address hides pickup at checkout. A zero-priced item sends the whole cart for a quote. The shop confirms its price with the customer. Review the default apparel, canvas and wallpaper prices before accepting orders.
6. Test one guest order and one signed-in order with the same editor you use for production. Sign out and back in, reopen a saved design, verify the order total and history, and download the print files from the order desk. Check that a second customer only sees their own orders. Confirm password recovery from the deployed domain.
7. Activate order email and cards separately when the shop's credentials are ready. Keep cash on delivery enabled while validating a Bankart test payment, cancellation, callback and reconciliation.

## Operations

Customers use `/account`, `/korpa` and `/checkout`. The server calculates prices and discounts, and saves quantities, contact information and artwork with the order. Repeating the same checkout request returns the existing receipt. Admins use `/admin` for orders, status updates, production files, customer profiles, company inquiries, prices, discounts and delivery settings.

Artwork stays inline while storage is disabled. The signed-in cart accepts up to 32 MiB of serialized data per item and checkout accepts 40 MiB per request, including encoded artwork. Check your hosting provider's request-size limit before launch. Provision dedicated storage and migrate large artwork separately when ready.

Order email uses the SMTP and notification values in `.env.example`. Configure a scheduler to POST to `/api/internal/order-mail` with `Authorization: Bearer <ORDER_JOBS_SECRET>` every few minutes to retry queued messages. Jobs may include orders placed before SMTP was configured. Supabase Auth sends its own confirmation and password-reset messages.

For cards, configure Print Sarajevo's Bankart test merchant variables, set `BANKART_CALLBACK_BASE_URL` to the public HTTPS storefront origin, then enable `BANKART_ENABLED`. The gateway calls `/api/payments/bankart/callback`. The order desk can also reconcile a payment. Enable live credentials only after end-to-end merchant testing.

## Local development

Use Node.js 24 in this app directory.

```powershell
npm ci
npm run dev -- --port 3087
```

For a production build, run `npm run build` followed by `npm start -- --port 3087`. Run `npm run typecheck` for TypeScript validation.
