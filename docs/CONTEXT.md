# Docs — user documentation

## Inputs

- `docs/user-guide-ar.html` — Arabic, non-technical user guide source.
- App version in `package.json`.

## Process

Generate the PDF from the HTML with the embedded Tajawal font (Edge headless print),
then `scripts/finalize-release.mjs` copies it into `release/<version>/`.

## Outputs

- `docs/user-guide-ar.html`
- `docs/AlRahmaHospital-User-Guide-AR.pdf`
- `release/<version>/AlRahmaHospital-User-Guide-AR.pdf`

## Check

Open the PDF and confirm Arabic text renders correctly, pages are in order, and it contains
no technical/installer jargon.
