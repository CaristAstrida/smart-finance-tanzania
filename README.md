# Smart Financial Tracking and Reconciliation System

A responsive web prototype for the proposed offline-first Android financial application for Tanzania.

## Adopted framework

The project uses **data matching and entity resolution concepts** (Christen, 2012), implemented through:

- provider-specific rule-based extraction
- validation and normalisation
- duplicate detection
- weighted multi-attribute transaction matching
- internal-transfer recognition
- unmatched-item confidence review

The Android architecture described in the concept note is **MVVM with the Repository pattern**. This web prototype mirrors that separation through screen components and application state.

## Cross-document consistency decisions

- The approved title in the concept note and project work is **Smart Financial Tracking and Reconciliation System**. The title-certificate wording, “Smart Personal Finance Monitor”, is treated as an administrative naming inconsistency and should be corrected on a revised certificate.
- The full and short literature reviews are conceptually consistent. The short version omits the detailed privacy and provider discussion, but not a contradictory claim.
- All screens use Tanzanian financial providers and TZS.
- The system remains offline-first and does not imply direct bank or mobile-money API access.
- Unmatched records remain user-directed; they are not labelled as fraud or loss.

## Running

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```
