<p align="center">
  <img src="https://raw.githubusercontent.com/AhmedIbrahim-tech/flatron/main/hero.png" alt="Flatron" width="180" />
</p>

<h1 align="center">Flatron</h1>

<p align="center">
  Build full-stack, backend, and frontend applications from one CLI.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/flatron"><img src="https://img.shields.io/npm/v/flatron.svg?style=flat&color=7c3aed" alt="npm version" /></a>
  <a href="https://github.com/AhmedIbrahim-tech/flatron/stargazers"><img src="https://img.shields.io/github/stars/AhmedIbrahim-tech/flatron?style=flat&color=7c3aed" alt="GitHub stars" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%3E%3D20-7c3aed.svg?style=flat" alt="node version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-7c3aed.svg?style=flat" alt="license" /></a>
</p>

---

## Quick Start

Create a new project instantly with the interactive wizard:

```bash
npx flatron MyApp
```

Or install globally:

```bash
npm install -g flatron
flatron MyApp
```

---

## Features

- **Clean Architecture by Default**: Modular domain, application, infrastructure, and presentation layers.
- **Full Stack Flexibility**: Scaffold full-stack apps, standalone APIs, or modern frontend clients.
- **Modern Ecosystem**: ASP.NET Core, React (Next.js / Vite), Angular, Tailwind CSS, EF Core, and more.
- **Fast & Interactive**: Guided interactive prompts with support for one-line non-interactive flags (`--yes`).

---

## What Can Flatron Create?

| Mode | Description | Key Technologies |
| :--- | :--- | :--- |
| **Full Stack** | Unified solution with separated `Backend/` and `Frontend/` workspaces | .NET 10 + React / Angular |
| **Backend Only** | ASP.NET Core Clean Architecture API with CQRS or Service patterns | EF Core, Dapper, SQL Server, PostgreSQL, SQLite, JWT Auth |
| **Frontend Only** | Modern SPA or SSR web application ready for production | Next.js, Vite (React), Angular, Tailwind CSS, shadcn/ui |

---

## CLI Usage

### Project Scaffolding

```bash
# Interactive mode
npx flatron MyApp

# Non-interactive with recommended defaults
npx flatron MyApp --yes

# Backend-only API with PostgreSQL and JWT auth
npx flatron my-api --type backend --db postgresql --auth jwt --yes

# Frontend-only app with React, Vite, and Tailwind
npx flatron my-ui --type frontend --frontend react --frontend-tooling vite --styling tailwind --yes
```

### Feature & Module Generation

Inside a Flatron project:

```bash
# Generate a business entity feature (interactive wizard)
flatron create feature Product

# Install an application module
flatron create module
flatron create module auth
```

A dashboard feature is for signed-in people. Add `--surface public` or `--surface both` to give visitors a list page and a details page they can read without signing in. Creating, editing and deleting always require sign-in when the project has authentication.

Both commands accept:

| Flag | Effect |
| :--- | :--- |
| `--dry-run` | Print the files that would change, without writing them |
| `--migration` | Create an EF Core migration as part of the command (requires `dotnet-ef`). The database is never updated for you |
| `--force` | Replace files you have edited (modules keep a copy in `.flatron/backup`) |
| `--yes` | Skip the prompts |

Flatron checks that a combination is supported before it writes anything. If a command fails halfway, your source files go back to how they were. `.flatron/generated-files.json` records the files Flatron wrote, so a later command can tell them apart from your edits. Commit it with your project.

*(Legacy `create-fullstack-feature` and `create-fullstack-module` remain supported for backward compatibility.)*

To see all available flags and options:

```bash
npx flatron --help
```

---

## Adding Modules to Older Projects

Projects created with 1.1.0 can run `flatron create module auth --yes --migration` without `--force`.

- Flatron repairs known 1.1.0 defects in the generated files and prints every file it repairs.
- Sign-in is merged into the pages, layouts, and permission list you already have. Your edits, features, and data stay.
- If a page no longer looks like the generated one, nothing is written. The message lists the change to make by hand; make it and run the command again.
- Add `--dry-run` to see the repairs and conflicts first.
- Dapper-only projects cannot use authentication because Identity requires EF Core.

## Secrets in Generated Projects

Generated settings contain no passwords or signing keys.

- **PostgreSQL password**: use `dotnet user-secrets` locally and the `ConnectionStrings__DefaultConnection` environment variable in production.
- **JWT signing key**: set `Jwt__SigningKey` (at least 32 bytes) in production. The API does not start without it. In Development a random key is created on each run, so sign-ins end when the API restarts.
- **First administrator**: set `Auth__SeedAdmin__Enabled`, `Auth__SeedAdmin__Email` and `Auth__SeedAdmin__Password` for the first run.

---

## Requirements

- **Node.js** ≥ 20
- **.NET SDK** ≥ 10.0 *(for .NET backend projects)*

---

## Development

```bash
npm run lint
npm test
npm run test:e2e -- --list          # generates real projects and builds them
npm run test:e2e -- --group backend
```

---

## License

[MIT](LICENSE) © [Ahmed Ibrahim](https://github.com/AhmedIbrahim-tech)
