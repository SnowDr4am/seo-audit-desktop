export type Migration = { version: number; name: string; sql: string };

/**
 * Forward-only and idempotent: every migration that already appears in `schema_migrations`
 * is skipped, so re-running against an existing database is a no-op (ADR-0005).
 */
export const migrations: Migration[] = [
  {
    version: 1,
    name: 'init',
    sql: `
      CREATE TABLE audits (
        audit_id       TEXT PRIMARY KEY,
        status         TEXT NOT NULL,
        schema_version TEXT NOT NULL,
        app_version    TEXT NOT NULL,
        profile        TEXT NOT NULL,
        input_url      TEXT NOT NULL,
        final_url      TEXT,
        host           TEXT NOT NULL,
        http_status    INTEGER,
        title          TEXT,
        h1             TEXT,
        text_chars     INTEGER,
        created_at     TEXT NOT NULL,
        started_at     TEXT NOT NULL,
        finished_at    TEXT,
        updated_at     TEXT NOT NULL,
        result_path    TEXT,
        pdf_path       TEXT
      );

      CREATE INDEX idx_audits_created_at ON audits (created_at DESC);

      CREATE TABLE stages (
        audit_id         TEXT NOT NULL,
        stage            TEXT NOT NULL,
        status           TEXT NOT NULL,
        started_at       TEXT,
        completed_at     TEXT,
        progress_current INTEGER NOT NULL DEFAULT 0,
        progress_total   INTEGER NOT NULL DEFAULT 1,
        label_code       TEXT NOT NULL,
        attempt          INTEGER NOT NULL DEFAULT 0,
        errors           TEXT NOT NULL DEFAULT '[]',
        warnings         TEXT NOT NULL DEFAULT '[]',
        output_ref       TEXT,
        position         INTEGER NOT NULL,
        PRIMARY KEY (audit_id, stage),
        FOREIGN KEY (audit_id) REFERENCES audits (audit_id) ON DELETE CASCADE
      );

      CREATE TABLE provider_usage (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        audit_id      TEXT NOT NULL,
        provider      TEXT NOT NULL,
        operation     TEXT NOT NULL,
        request_count INTEGER NOT NULL,
        cost_usd      REAL NOT NULL,
        occurred_at   TEXT NOT NULL,
        FOREIGN KEY (audit_id) REFERENCES audits (audit_id) ON DELETE CASCADE
      );

      CREATE TABLE llm_usage (
        id                       INTEGER PRIMARY KEY AUTOINCREMENT,
        audit_id                 TEXT NOT NULL,
        stage                    TEXT NOT NULL,
        skill                    TEXT NOT NULL,
        prompt_version           TEXT NOT NULL,
        provider                 TEXT NOT NULL,
        model_class              TEXT NOT NULL,
        model_id                 TEXT NOT NULL,
        request_count            INTEGER NOT NULL,
        input_tokens             INTEGER,
        output_tokens            INTEGER,
        cached_input_tokens      INTEGER,
        credits_reported         REAL,
        cost_usd                 REAL NOT NULL,
        cost_basis               TEXT NOT NULL,
        pricing_snapshot_version TEXT NOT NULL,
        occurred_at              TEXT NOT NULL,
        FOREIGN KEY (audit_id) REFERENCES audits (audit_id) ON DELETE CASCADE
      );

      CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: 'cp1_technical_columns',
    sql: `
      ALTER TABLE audits ADD COLUMN pages_crawled INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audits ADD COLUMN pages_rendered INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audits ADD COLUMN findings_total INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audits ADD COLUMN findings_error INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audits ADD COLUMN findings_warning INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 3,
    name: 'cp3_search_intelligence',
    sql: `
      ALTER TABLE audits ADD COLUMN search_coverage INTEGER;
      ALTER TABLE audits ADD COLUMN search_clusters INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audits ADD COLUMN search_opportunities INTEGER NOT NULL DEFAULT 0;

      /*
       * Provider responses outlive a single audit on purpose: search demand does not change
       * between two runs ten minutes apart, and every call is billed. The row keeps when it
       * was fetched so a report can state the age of its evidence (CP3 § 17, § 43).
       */
      CREATE TABLE provider_cache (
        cache_key  TEXT PRIMARY KEY,
        provider   TEXT NOT NULL,
        operation  TEXT NOT NULL,
        payload    TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX idx_provider_cache_expires ON provider_cache (expires_at);
    `,
  },
  {
    version: 4,
    name: 'r10_search_console_accounts',
    sql: `
      /*
       * R10. The non-secret half of a connection: which engine, which account, which scopes,
       * which property the user picked for a host. The tokens are NOT here — they live in the
       * secret store (SECURITY.md § 9), so a copy of this database links an account to a site
       * and grants nothing. 'property_id' is the user's explicit choice; NULL means "resolve
       * it from the host each run", which is the default.
       */
      CREATE TABLE oauth_accounts (
        provider       TEXT PRIMARY KEY,
        account_label  TEXT NOT NULL,
        scopes         TEXT NOT NULL,
        connected_at   TEXT NOT NULL,
        expires_at     TEXT NOT NULL,
        has_refresh    INTEGER NOT NULL DEFAULT 0,
        updated_at     TEXT NOT NULL
      );

      CREATE TABLE search_console_properties (
        provider     TEXT NOT NULL,
        host         TEXT NOT NULL,
        property_id  TEXT NOT NULL,
        chosen_at    TEXT NOT NULL,
        PRIMARY KEY (provider, host)
      );
    `,
  },
  {
    version: 5,
    name: 'r12_previous_audit_relation',
    sql: `
      /*
       * R12. Which completed audit of the same site this run is compared against. Only the
       * relation lives here: the comparison itself is computed from the two stored snapshots
       * on open, so it can never disagree with a result that a newer schema re-parsed.
       *
       * 'host_key' is the host the relation is keyed on — lower-cased, without 'www.' — so
       * 'example.com' and 'www.example.com' are one site and two different sites can never
       * be paired. It is back-filled from the existing rows, which changes no audit's content.
       */
      ALTER TABLE audits ADD COLUMN previous_audit_id TEXT REFERENCES audits (audit_id);
      ALTER TABLE audits ADD COLUMN host_key TEXT;

      UPDATE audits SET host_key =
        CASE WHEN lower(host) LIKE 'www.%' THEN substr(lower(host), 5) ELSE lower(host) END;

      CREATE INDEX idx_audits_host_key ON audits (host_key, status, created_at DESC);
    `,
  },
  {
    version: 6,
    name: 'r10_account_requires_reauth',
    sql: `
      /*
       * R10 hardening. Whether this connection needs the user to consent again — a revoked
       * refresh token, a withdrawn consent, a 401 that survived a refresh. It is not a
       * secret and not a token: it is the one bit of connection state the settings panel
       * needs in order to offer the only button that fixes the situation, instead of showing
       * "connected" over an account that answers nothing.
       *
       * Back-filled to 0 for every existing row. That is the true answer: those connections
       * were working when they were stored, and marking them stale would send users to
       * reconnect accounts that are fine.
       */
      ALTER TABLE oauth_accounts ADD COLUMN requires_reauth INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE oauth_accounts ADD COLUMN reauth_reason TEXT;
    `,
  },
];
