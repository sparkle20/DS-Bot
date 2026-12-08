# Installing Approval Center

This document describes installation only. The development branch does **not** install the plugin into the live DSH profile.

## What the user must approve

Installing a local DSH bundle:

1. modifies the profile's plugin configuration;
2. runs Host code from this package;
3. creates a SQLite database under the profile data directory.

The install therefore needs the user's explicit approval and Full access (or the equivalent approval in the DSH client). Do not install it silently, and do not hand-edit the profile's `package.json` or `cordis.patch.yml` as a workaround.

## Install with the DSH client

1. Open **Plugins > Add plugin** in DSH Web.
2. Choose the absolute package directory:
   `/data07/liuhaoqiang/wt/dsbot-approval-center/plugins/approval-center`
3. Approve the installation when the client asks for Full access.
4. Reload the DSH Web page. The client module registers a right-sidebar guide entry named **Approvals**.
5. Open **Approvals** from the sidebar guide. An empty list is expected before the first `approval_submit`.

If the profile exposes the plugin manager tool instead, use its `install_bundle` action with the same absolute directory as the target. The package name is `@local/dsbot-approval-center`.

## Verify after install

- The sidebar guide **Approvals** opens a page with a **Refresh** button.
- `GET /approval-center/api/health` is a same-origin, browser-authenticated route. It returns `{ "ok": true, "schemaVersion": 2 }` in the authenticated page context. A bare `curl` without browser authentication should be rejected; that is expected. The rejection mechanism has been verified by source inspection and unit tests; an end-to-end bare-`curl` response remains to be recorded after installation into a real profile.
- The database file appears at `$DSH_HOME/plugin-data/approval-center/approvals.db` after the Host half starts. Existing schema-v1 databases are migrated in place; pending rows and audit events are preserved.

## Configuration

The plugin accepts one optional config key:

```yaml
dataDir: /absolute/path/to/approval-center-data
```

The default is `$DSH_HOME/plugin-data/approval-center`. The directory is created when the Host starts.

## Uninstall

Remove the bundle through the same Plugins UI (or the plugin manager's uninstall action). The SQLite database is intentionally not deleted automatically, so pending audit data is not lost. Delete `$DSH_HOME/plugin-data/approval-center` manually only after the user confirms that the data is no longer needed.

## Scope reminder

This is P1 only:

- no Inbox integration;
- no group Approval Island integration;
- no batch-level approve-all;
- no execution of the approved action by the page;
- no automatic wake-up of the submitting Bot. The Bot reads decisions with `approval_show`.
