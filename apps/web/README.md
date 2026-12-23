# Port Token Service

A stateless Next.js app that mints short-lived GitHub installation tokens for port pipeline sessions. It lives at `apps/web` and deploys on Vercel.

## Endpoints

### `POST /token`

Mints a one-hour installation token scoped to a single repository.

**Request**

```
Authorization: Bearer <github-user-token>
Content-Type: application/json

{ "repo": "owner/name" }
```

**Responses**

| Status | Body | Meaning |
|--------|------|---------|
| 200 | `{ token, expires_at }` | Token minted |
| 400 | `{ error }` | Malformed request |
| 401 | `{ error }` | Invalid user token |
| 403 | `{ error, install_url? }` | Not installed, no access, or insufficient access |
| 429 | `{ error }` | Rate limit exceeded (60 per user per hour) |
| 502 | `{ error }` | GitHub upstream error |

### `POST /refresh`

Exchanges a refresh token for a new user token. The client secret stays server-side.

**Request**

```
Content-Type: application/json

{ "refresh_token": "<token>" }
```

**Responses**

| Status | Body |
|--------|------|
| 200 | `{ access_token, refresh_token, expires_in, ... }` |
| 400/401 | `{ error }` |
| 429 | `{ error }` (20 per token per hour) |

## Rate limits

Both limits are best-effort in-memory per function instance and reset on cold start. They are not shared across Vercel instances — a hard distributed limit would need a database, which this service deliberately avoids.

| Endpoint | Limit |
|----------|-------|
| `POST /token` | 60 per GitHub user per hour |
| `POST /refresh` | 20 per refresh token per hour |

## Deploying to Vercel

1. Import the repository into Vercel.
2. Set **Root Directory** to `apps/web`.
3. Add the following environment variables:

| Variable | Description |
|----------|-------------|
| `GITHUB_APP_ID` | Numeric ID from the GitHub App's settings page |
| `GITHUB_APP_PRIVATE_KEY` | PEM private key (newlines as `\n`) |
| `GITHUB_CLIENT_ID` | OAuth client ID |
| `GITHUB_CLIENT_SECRET` | OAuth client secret |
| `POSTHOG_AUDIT_KEY` | Project API key for the Port Token Service PostHog project |
| `POSTHOG_HOST` | PostHog ingestion host (e.g. `https://app.posthog.com`) |

4. Deploy. The service has no build-time dependency on the secrets — `next build` needs none of them.

**Plan for public use:** start on Vercel Hobby (non-commercial), upgrade to Pro before making the service public.

## Key-rotation runbook

When rotating the GitHub App private key:

1. Generate a new private key on the GitHub App's settings page (keep the old key active).
2. In Vercel, update `GITHUB_APP_PRIVATE_KEY` to the new PEM value.
3. Trigger a redeployment (or wait for the next deploy).
4. Once the new deployment is live and confirmed working, delete the **old** key on the GitHub App settings page.

The two-key overlap window means no requests are dropped during rotation.
