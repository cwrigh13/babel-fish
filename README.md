# Georges River Libraries Babel Fish

A phrasebook web app that helps library staff and customers who speak different languages communicate at the service desk. Staff pick a common phrase and play recorded audio of it in the customer's language; customers can do the same to ask staff for help.

It is a prototype built for Georges River Libraries, not yet an official council service.

Live site: https://cwrigh13.github.io/babel-fish/ (published from the `gh-pages` branch).

## What it does now

- **Two modes.** *For Staff* (21 phrases) and *For Customers* (31 phrases), grouped and filterable by category.
- **Languages.** English plus Mandarin, Cantonese, Nepali, Greek, Arabic, Macedonian, Spanish, Italian and Indonesian (`ENABLED_LANGUAGE_CODES` in `src/App.jsx`). A phrase shows in a language only when it has a translation for it, so the four Mandarin/Cantonese-only phrases appear only in those two. Arabic text is laid out right to left. The translations were drafted on 22 December 2026 and are listed with reviewer notes in `babel-fish-app/translations/drafts/`.
- **Recorded audio.** MP3s generated with ElevenLabs live in `public/audio`. The play button appears only where a recording exists. English and Mandarin have clips; the other languages get theirs from `scripts/generate-audio.mjs` (see `babel-fish-app/README.md`). 34 Mandarin lines were reworded on 22 December 2026 and their old clips still play the previous wording until they are regenerated.
- **Directions to Centrelink Hurstville.** The customer phrase "How do I get to Centrelink?" opens a QR code and a link to Google Maps directions from Hurstville Library.
- **Feedback.** A feedback button sends comments to a Formspree form for user testing.

## Planned, not built

- Audio for the eight new languages, and regenerated audio for the reworded Mandarin lines.
- AI phrase suggestions (Google Gemini). The code is present but switched off (`AI_SUGGESTIONS_ENABLED = false`) until there is a server-side way to keep the API key private.

## Run it locally

Requires Node.js 18 or later.

```
cd babel-fish-app
npm install
npm run dev
```

Open the address Vite prints (http://localhost:3000/ by default).

Other scripts, run from `babel-fish-app/`:

- `npm run build` builds into `build/`.
- `npm run preview` serves the build at http://localhost:4173/babel-fish/.
- `npm run deploy` builds and publishes `build/` to the `gh-pages` branch.

## Publish to GitHub Pages

GitHub Actions is not used. Run `npm run deploy` from `babel-fish-app/`, and keep Settings, Pages set to "Deploy from a branch", branch `gh-pages`, folder `/ (root)`.

## Project documents

- `PRD.md` - product requirements.
- `user-testing-scenarios.md` - scenarios for staff and customer testing.

## Author

Built by [Court Laszlo Wright](https://www.cwrigh13.com/babel-fish).

## Licence

MIT. See [LICENSE](LICENSE).
