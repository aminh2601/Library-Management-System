# Hosting Folio for COMP3030

Use a separate staging database. Keep the branch local until the team approves a deployment. Never upload .env, the mailbox, database dumps or private keys.

## Choose the deployment

Ask the university for a Linux VM, DNS name and backups first. An existing allocation may have no additional cost. For a self-managed alternative the [DigitalOcean price list](https://www.digitalocean.com/pricing/droplets) lists a 2 GiB Basic Droplet at USD 12 per month. Budget for backups, domain, mail and usage separately. Aiven has [retired new free MySQL services](https://aiven.io/free-mysql-database-retired). Its USD 5 Developer plan is worth investigating only if the provider confirms the required account, role, grant, trigger and routine privileges. No managed plan was provisioned or verified.

**Lowest-cost architecture for this schema.** Place Express and MySQL on one VM. Route Vercel /api requests over HTTPS to the VM. Keep MySQL on loopback. This avoids buying [Vercel Static IPs](https://vercel.com/docs/networking/static-ips), listed at USD 100 per project per month on Pro plus transfer. Direct Vercel Functions access is covered below.

## A. VM and Vercel frontend

1. Create an Ubuntu 24.04 VM near the users. Use SSH keys and a non-root operator. Restrict SSH to your address and expose only HTTP/HTTPS publicly. Keep ports 3306 and 3000 closed externally. Configure off-machine encrypted backups and a restore test. Point an API DNS name at the VM. See [VM setup](https://docs.digitalocean.com/products/droplets/getting-started/recommended-droplet-setup/).
2. Install Node 24 system-wide, npm, Caddy and MySQL 8. On Ubuntu with the corresponding repositories enabled run the following.

~~~sh
sudo apt update
sudo apt install mysql-server caddy
sudo systemctl enable --now mysql
node --version
sudo mysql -e "SELECT VERSION(); SHOW VARIABLES LIKE 'bind_address';"
~~~

3. Confirm MySQL listens on loopback. Copy a clean export of the reviewed commit to /srv/folio and create an unprivileged service user named folio. Run npm ci --omit=dev at the repository root as a non-root user. Do not run npm installation as root. Keep the application files read-only to the service. The Vercel build serves the frontend and audio.
4. Prepare a mode-600 setup file outside the checkout. Generate **different** values with `openssl rand -hex 32` for every secret. Set the following values in a private editor. Use the local socket only for the one-time bootstrap with Ubuntu socket-authenticated root. If your MySQL installation uses password authentication instead, omit MYSQL_SETUP_SOCKET and use MYSQL_SETUP_USER and MYSQL_ROOT_PASSWORD for the authorized setup account.

~~~dotenv
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=library
DB_ACCOUNT_HOST=127.0.0.1
MYSQL_SETUP_SOCKET=/var/run/mysqld/mysqld.sock
DB_PASSWORD=<bootstrap fallback>
DB_GUEST_PASSWORD=<unique>
DB_READER_PASSWORD=<unique>
DB_LIBRARIAN_PASSWORD=<unique>
DB_ADMIN_PASSWORD=<unique>
DB_AUTH_PASSWORD=<unique>
ADMIN_EMAIL=<administrator address>
ADMIN_PASSWORD=<unique>
FIELD_ENC_KEY=<64 hex characters>
~~~

5. On a **fresh** server, from /srv/folio run `sudo node --env-file=/root/folio-setup.env backend/setup.js` only with trusted, reviewed, root-owned code and dependencies. This creates the schema, catalog and five accounts. Never pass --demo-users. For existing data use [the migration runbook](release.md). Inspect the grants using the account host you configured.

~~~sh
sudo mysql -e "SELECT COUNT(*) FROM library.books; SELECT User,Host FROM mysql.user WHERE User LIKE 'folio%';"
~~~

6. Create /etc/folio.env readable only to the service manager. Retain DB_HOST, DB_PORT, DB_NAME, the five role passwords and FIELD_ENC_KEY. Remove setup variables and the fallback. Store the bootstrap secrets in a secure vault. Add NODE_ENV=production, COOKIE_SECURE=true, PORT=3000, PUBLIC_ORIGIN=https://YOUR-VERCEL-HOST, MAIL_WEBHOOK and MAIL_TOKEN. Use the exact browser origin with no path or trailing slash. Use separate API instances and databases for staging and production.
7. Install this service as /etc/systemd/system/folio.service, adjusting the node executable to the result of `command -v node`.

~~~ini
[Unit]
After=network.target mysql.service

[Service]
User=folio
WorkingDirectory=/srv/folio
EnvironmentFile=/etc/folio.env
ExecStart=/usr/bin/node backend/server.js
Restart=on-failure
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
~~~

~~~sh
sudo systemctl daemon-reload
sudo systemctl enable --now folio
curl -fsS http://127.0.0.1:3000/api/health
~~~

8. In /etc/caddy/Caddyfile configure the actual DNS name, then run `sudo systemctl reload caddy`. Verify HTTPS from outside the VM. Caddy must connect to Express over loopback. [Caddy proxy defaults](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) avoid trusting incoming forwarded headers. Behind Vercel several clients can share an egress IP and therefore a rate limit. Test the expected traffic before class demonstrations.

~~~caddyfile
api.example.org {
    reverse_proxy /api/* 127.0.0.1:3000
    respond 404
}
~~~

9. In a deployment copy of vercel.json replace only the first rewrite with the following object, preserving its position before the SPA fallback. Keep DB and mail secrets off Vercel for this architecture. See [external rewrites](https://vercel.com/docs/routing/rewrites).

~~~json
{ "source": "/api/:path*", "destination": "https://api.example.org/api/:path*" }
~~~

10. Use the repository root and its build settings. When authorized, run `vercel link` and `vercel deploy` for a [preview](https://vercel.com/docs/projects/deploy-from-cli). Copy its exact origin into the staging PUBLIC_ORIGIN and restart folio. Confirm that /api/health returns JSON, sign-in sets a Secure HttpOnly cookie, and the browser sends it back to /api/me. Verify that personalized responses have Cache-Control no-store and that a request from another Origin is rejected. Check password delivery and data after a backend restart. Do not promote until verified.

## B. Direct Vercel Functions connection

1. Keep vercel.json unchanged. Select a single function region near the database. In Settings > Networking enable static outbound IPs for that region if the plan supports it. Record **every** address. Allow only those addresses and the maintenance host through the database firewall. Do not expose port 3306 to the entire internet.
2. Have the database operator configure [MySQL TLS](https://dev.mysql.com/doc/refman/8.0/en/using-encrypted-connections.html) with a server certificate whose DNS identity matches DB_HOST. Enable require_secure_transport and test with `mysql --ssl-mode=VERIFY_IDENTITY --ssl-ca=ca.pem -h DB_HOST -u SETUP_USER -p`. Confirm role creation, CREATE USER, GRANT, routines, views, triggers and database creation privileges.
3. Bootstrap from the authorized maintenance host using step 4 credentials, replacing DB_HOST with the database DNS name and DB_ACCOUNT_HOST with the comma-separated outbound IPs, excluding spaces. Omit the local socket. Supply the setup principal and password and DB_TLS_CA if the CA is private. Run `npm run setup` once. Existing accounts require separate grant and SSL checks. A change in egress addresses requires provisioning and testing the new accounts before retiring old ones.
4. Set Preview environment variables for DB_HOST, DB_PORT, DB_NAME, DB_TLS_CA if needed, all five DB_*_PASSWORD role secrets, FIELD_ENC_KEY, COOKIE_SECURE=true, MAIL_WEBHOOK and MAIL_TOKEN. Do not set PUBLIC_ORIGIN, TEST_LIBRARY, FOLIO_VERCEL_DEMO, setup credentials or the fallback. Vercel always verifies TLS. Budget up to ten connections per warm instance.
5. Redeploy the preview and perform the step 10 checks. Run the same review with separate production credentials when authorized. A successful health probe verifies all pools can connect. It does not validate every grant, mail delivery or persistence.
