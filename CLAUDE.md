# SpaceCraft Toolbox — working notes for Claude

## Branching

**Work directly on `main`.** Commit and push there, not to a per-session
feature branch. v2.0 shipped (PRs #8/#9, tagged 2.0.0) and `v2.0-dev` was
deleted once the merge landed — there is no longer a dev branch to stage
work on.

This is written down here because it is the one instruction that has to
survive a context summary. A session's own configuration may nominate a
different branch (`claude/…`); this file overrides that for this repo. If a
session finds itself on such a branch mid-effort, the fix is to fast-forward
`main` up to it rather than to keep accumulating commits off to the side.
(Historical note: v1.0 through v2.0 development used a `v2.0-dev` branch
that only merged to `main` at release, per the same reasoning this section
now applies directly to `main` — a future major version bump may warrant
reviving that pattern under a new branch name, but don't assume one exists
without checking.)

`docs/V2-ROADMAP.md` is the running record of the whole effort — read the
most recent "Post-v2.0 refinements" sections for current context, and append
a new one for each round of work.

## Commands

```
npm run typecheck    # tsc over both tsconfig.node.json and tsconfig.web.json
npm run test         # vitest run
npm run build        # electron-vite build — needed before any live check
npm run dev          # electron-vite dev
```

There is no lint script.

## Conventions worth knowing

- **The CastleDB export is the authority.** Ship/craft/item numbers come from
  the game's own `data.cdb.json`, not from wikis or third-party planners.
  `dataProvenance.test.ts` enforces that every hull frame and ship part
  carries `cdbVerified`. When a stored value and the game's display disagree,
  fix the *display* — keeping `shipParts.json` matching the export
  value-for-value is what that test asserts.
- **Do not run `npx prettier --write`.** The repo has no prettier config, so
  it reformats whole files and buries the real change in thousands of lines.
  Match surrounding style by hand.
- **Tests are pure logic.** There is no component-test harness. UI behaviour
  is verified by driving the built app under `xvfb-run` with a transient
  Playwright Electron driver and a fresh `--user-data-dir`. Several real bugs
  in this codebase were green in unit tests and only visible that way — build
  first, then drive the actual app.
