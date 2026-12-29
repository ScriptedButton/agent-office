# Configuration

Back to the [README](../README.md).

## Where the office keeps things

The office keeps its data in `~/agent-office` (`--home` or `AGENT_OFFICE_HOME` to move it) and clones projects next to it, as `~/agent-office/<owner>/<repo>`. To clone them somewhere else, like `~/Workspace`, an admin picks the **Workspace folder** in ⚙️ Settings → **🏢 Building** (or start with `--projects` or `AGENT_OFFICE_PROJECTS`). Floors you already have stay where they are, and a checkout of the same repository that's already in the new folder is used as it is. The building's map is in `~/agent-office/.agent-office/map.json`, and maps of your own go in `~/agent-office/.agent-office/maps/` (see [Maps](maps.md)). Whether extras are on is `~/agent-office/.agent-office/extras.json` (off until someone turns them on in ⚙️ Settings). The list of floors is `~/agent-office/.agent-office/floors.json`, and each account's own Claude and GitHub sign-ins are in `~/agent-office/.agent-office/homes/<account>/` (revoking the account deletes them). Each floor keeps its workers, queue, pictures and worktrees in its own checkout's `.agent-office/`.

Already have a checkout? Pick its repository anyway: a checkout of it that's already where the workspace folder would clone it is used as it is. You can still start the office in a project, `agent-office ~/code/my-project`: that project becomes a floor, and the office keeps its data in `~/code/my-project/.agent-office` as it did before there were floors. An office that already ran in a project carries on in it when you start `agent-office` there again. An admin can take that project off the building in the elevator like any other floor.

## Command line

```
agent-office [dir] [options]

      --home <dir>        Where the office keeps its data without a [dir] (default ~/agent-office)
      --projects <dir>    Where new floors are cloned, as <dir>/<owner>/<repo> (default ~/agent-office;
                          also settable from ⚙️ Settings)
  -p, --port <n>          Port (default 4600, env PORT)
  -H, --host <addr>       Bind address (default 127.0.0.1; 0.0.0.0 lets your network in)
      --password <pw>     Office password (env AGENT_OFFICE_PASSWORD)
      --no-open           Don't open the office in your browser when it starts
      --agent <cmd>       Default agent command (default "claude")
      --agent-args <str>  Extra args for the harness --agent starts, e.g. "--model opus".
                          Each harness can also get its own command and args in ⚙️ Settings
      --dsh-profile <n>   DeepSeek Harness profile over ACP (default "acp")
      --strata            Point Claude Code, Codex, OpenCode and Pi at a local Strata server
                          (env AGENT_OFFICE_STRATA=1). See [Agents](agents.md#strata)
      --strata-url <url>  Strata server root (default http://127.0.0.1:8080, env
                          AGENT_OFFICE_STRATA_URL or STRATA_URL). The key is STRATA_API_KEY
      --tls-cert <file>   Serve HTTPS with this cert…
      --tls-key <file>    …and key
      --self-signed       Serve HTTPS with a generated self-signed cert
      --trust-proxy       Trust X-Forwarded-* (behind Caddy/nginx)
      --turn <url>        Add a TURN server for voice, e.g. turn:user:pass@host:3478
                          (env AGENT_OFFICE_TURN, several separated by spaces)
      --budget <usd>      Daily tracked Claude Code budget (OpenCode/Codex/Grok/Muse/DSH excluded)
      --budget-pause      ...and nobody can hire a new worker until the next day
      --max-workers <n>   Run at most n workers at once, across every floor (env AGENT_OFFICE_MAX_WORKERS)
      --webhook <url>     Post to this Slack / Discord webhook when a worker needs input or finishes
      --city <name>       Put the office in a real city: its sun and live weather (open-meteo.com)
      --weather <kind>    Pin the weather: clear, cloudy, rain, storm, snow or fog
      --real-time-sky     Start the sky on the real clock, not a day an hour (env AGENT_OFFICE_SKY_CLOCK=real; ⚙️ Settings can switch it)

agent-office setup [--projects <dir>] [--project <owner/repo>]... [--home <dir>]

  The first-start walkthrough again: the workspace folder, GitHub sign-in and
  repositories to clone as floors. With --projects / --project it asks nothing.
  Run it while the office is stopped.

agent-office prune [dir] [-n|--dry-run] [-f|--force]

  Removes leftover worker worktrees under .agent-office/worktrees/ and their
  office/* branches, in one floor's checkout (dir). Anything with uncommitted changes or unpushed commits is
  kept unless --force is given. A worker across several projects has worktrees of them in its
  own floor's workspace: prune each project to clear those out.

agent-office accounts [list | invite [name] [--admin] | revoke <name> | role <name> admin|member | password on|off] [-d <dir>]

  Invite, list and revoke people's own accounts, and switch the shared password
  off or on. Works while the office runs.

agent-office tunnel [office@address | url] [--port <n>] [--office-port <n>] [--name <name>] [--password <pw>] [--no-open] [--insecure] [-- <ssh options>]

  On your own computer, for an office that runs somewhere else: every web server
  a worker starts there opens on the same port here, by itself, and closes when
  the worker stops it. Given an SSH address it opens the tunnel to the office too.
  See docs/tunnel.md.

agent-office wizard [--port <n>] [--no-open]

  A desktop window on this computer for setting up and managing the office.
  It covers the options above, the environment those options read (`PORT`,
  `AGENT_OFFICE_HOME`, `AGENT_OFFICE_PASSWORD`, `AGENT_OFFICE_TURN`, …), and
  keys workers inherit: `CURSOR_API_KEY` (a Cursor worker signs in with it
  when it is set), `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, and
  `STRATA_API_KEY` when `--strata` is on.
  Start, stop and restart the office from the same window. Restart sends
  SIGTERM, so workers keep running for the next office; stop is the same
  close as Ctrl+C.

  The wizard listens on 127.0.0.1 only. It is not a page office visitors
  can open. Settings and secrets are saved in
  `~/.config/agent-office/wizard/wizard.json` (or `$XDG_CONFIG_HOME`), mode
  0600. A saved key is shown only as its last four characters. The next
  `agent-office` start picks the saved values up when the command line and
  the environment leave them unset.

agent-office live [options]

  A development office on the usual port (4600 unless --port says otherwise).
  Leave it running on a clone that is on main: when a pull request merges,
  it fetches origin/main, fast-forwards a clean checkout, rebuilds the client
  if the page changed, and restarts the server on the same port if the server
  changed. The open page reloads or reconnects. It does not move a dirty
  checkout, a feature branch, or local commits. npm run office starts the same
  thing. Options after live are the office's own (--port, --password, --home…).
```

`CURSOR_API_KEY` on the office machine lets the office list and watch existing Grok Build / Cursor cloud-agent tasks. The key stays on the server: it is never sent to the browser and is not logged.
