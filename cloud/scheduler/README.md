# Optional independent UnderTag scan scheduler

GitHub Pages remains the public, no-login website. GitHub Actions already accepts workflow_dispatch and owns all data collection and publishing. Native scheduling can be delayed or dropped. This optional Cloudflare Worker checks GitHub's workflow status each minute and requests a run if none is active and the most recent start was at least five minutes ago. It does not host the website, cache prices, perform retailer requests, or expose an HTTP endpoint. Use Workers Free only; it requires an authorized Cloudflare account and a repository-scoped GitHub fine-grained token. GitHub may still queue dispatches; this is a fallback, not a hard SLA.

From the repository root on an authorized computer:

1. Log in with `npx wrangler login` (free Cloudflare account; do not upgrade or enter billing).
2. In GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens, create a token scoped to **only MattKHering/UnderTag** with repository permission Actions: Read and write. Choose an expiration and rotate it before expiry. Do not paste it into chat, code, or a repository file.
3. Run `npx wrangler deploy --config cloud/scheduler/wrangler.toml`.
4. Run `npx wrangler secret put UNDERTAG_ACTIONS_TOKEN --config cloud/scheduler/wrangler.toml`; enter the token in the secure terminal prompt.

The worker is disabled until a valid secret is configured. The code never logs the token, response bodies or credentials. Set no public routes. Keep the existing five-minute GitHub Actions schedule as fallback. Worker cron propagation can take time; verify a real `workflow_dispatch` run after deploying. Test locally using `node --test cloud/scheduler/worker.test.mjs`. To stop the scheduler, remove its cron trigger or delete the Worker; revoke the token in GitHub. Never commit credentials or use a broad-scoped token.
