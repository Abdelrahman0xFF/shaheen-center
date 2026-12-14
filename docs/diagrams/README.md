# Shaheen Center (MVP) — Formal UML & ERD Diagrams (`draw.io`)

> **Standard:** UML 2.5 & Crow's Foot ER · **Language:** English · **Scope:** Strictly active MVP code (`server/prisma/schema.prisma`, `server/src/`, `client/src/`).

All diagrams are provided as clean, zero-crossing **`.drawio`** workbooks with manually positioned grids and unclipped labels.

---

## Diagram Workbooks (`docs/diagrams/drawio/`)

| Workbook                                                                    | Tabs Included                                                                                                                  | Scope                                                                                                             |
| :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| [erd_diagrams.drawio](./drawio/erd_diagrams.drawio)                         | `0. Full Overview`, `1. Identity & Org`, `2. Academic`, `3. Students & Attendance`, `4. Finance & Notifications`               | Formal Crow's Foot ERD (PK / FK / UK badges, PostgreSQL/Prisma column types, UTC timestamps, `Decimal(10,2)` EGP) |
| [class_diagrams.drawio](./drawio/class_diagrams.drawio)                     | `0. Overview`, `1. Identity & Org`, `2. Academic`, `3. Students & Attendance`, `4. Finance & Notifications`, `5. Enumerations` | Full 21-entity domain model + 9 MVP enums with visibility, types, methods, named relations & multiplicities       |
| [use_case_overview.drawio](./drawio/use_case_overview.drawio)               | `Use Case Overview (MVP)`                                                                                                      | System-level UML 2.5 Use Case Diagram with Actor Generalization (`Admin --\|> Branch Manager --\|> Secretary`)    |
| [use_case_subsystems.drawio](./drawio/use_case_subsystems.drawio)           | `UC-1 Auth & Academic`, `UC-2 Students & Attendance`, `UC-3 Finance & Notifications`                                           | 3 focused subsystem diagrams covering all active MVP use cases with `«include»` & `«extend»`                      |
| [sequence_diagrams_1_to_4.drawio](./drawio/sequence_diagrams_1_to_4.drawio) | `SQ-01 QR Attendance Scan`, `SQ-02 Auth & Refresh`, `SQ-03 In-Center Payment`, `SQ-04 Student Privacy`                         | First 4 concise active-MVP sequence flows with numbered messages and `alt`/`opt` frames                           |
| [sequence_diagrams_5_to_8.drawio](./drawio/sequence_diagrams_5_to_8.drawio) | `SQ-05 Group & Sessions`, `SQ-06 Enrollment Override`, `SQ-07 Session Close`, `SQ-08 Cash Closing & Void`                      | Remaining 4 concise active-MVP sequence flows with `alt`/`opt`/`loop` frames                                      |

---

## How to View & Export for Your Course Report

- **Inside VS Code:** Install **Draw.io Integration** (`hediet.vscode-drawio`), click any `.drawio` file, switch between tabs at the bottom, and use **File → Export as → PNG / SVG / PDF**.
- **In Browser (no install):** Open [app.diagrams.net](https://app.diagrams.net) → **File → Open From → Device** → select any `.drawio` file → export high-resolution **PNG / SVG / PDF**.
