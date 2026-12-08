# TradeLog

## Server setup

The app serves the frontend and API from one FastAPI origin. Configure a persistent PostgreSQL `DATABASE_URL` before deploying; Render's `render.yaml` provisions a PostgreSQL database and a web service.

New users create accounts from the sign-in screen. Passwords are stored as PBKDF2 hashes; session tokens are HTTP-only cookies. Trades and balance snapshots are filtered by the authenticated user. Rows from older databases that have no owner remain unassigned and are not shown to new accounts.

For local development, set `DATABASE_URL` (or use the SQLite default) and run:

```powershell
.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --reload --port 8000
```

Serve `frontend/` from `http://127.0.0.1:5500` as before. API-backed pages now require an account and a running backend.

## PayPal subscriptions

Checkout stays disabled until PayPal credentials and plan IDs are configured. Create monthly ($9.99) and yearly ($89.99) subscription plans in the PayPal account, then set these server environment variables:

- `PAYPAL_MODE`: `sandbox` while testing; set to `live` only for a verified merchant account.
- `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET`.
- `PAYPAL_MONTHLY_PLAN_ID` and `PAYPAL_YEARLY_PLAN_ID`.
- `PAYPAL_WEBHOOK_ID` for a webhook pointed at `/api/billing/paypal-webhook`.
- `APP_BASE_URL`, the public HTTPS site URL used for PayPal return and cancellation links.

The webhook verifies signatures with PayPal before changing the account's plan. Successful recurring payments refresh the subscription's next billing date from PayPal, so duplicate webhook deliveries do not extend access twice. Pro status is derived from the server-side subscription and expiry; browser storage cannot grant Pro. Keep credentials only in the hosting provider's secret environment settings, never in frontend files or Git.

Before public live billing:

1. Configure and verify a PayPal seller account in the country where you actually live and receive payouts. PayPal features vary by country.
2. Create and activate the monthly and yearly subscription plans at the prices shown in the app.
3. Create a webhook for `https://YOUR-SITE/api/billing/paypal-webhook` in the same PayPal REST app. Subscribe to `BILLING.SUBSCRIPTION.ACTIVATED`, `BILLING.SUBSCRIPTION.CANCELLED`, `BILLING.SUBSCRIPTION.EXPIRED`, `BILLING.SUBSCRIPTION.SUSPENDED`, and `PAYMENT.SALE.COMPLETED`.
4. Add the environment variables above to the Render web service. Use sandbox credentials and plans first; switch `PAYPAL_MODE` to `live` only after a successful sandbox checkout and webhook test.
5. Publish the site's privacy, terms, refund, and subscription-cancellation information before accepting public payments.

The repository includes the account, ownership, and PayPal server foundations, but live credentials, plan IDs, and a PayPal webhook ID must be supplied in Render before checkout can accept subscriptions.
