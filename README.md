# LearnLayer

A Chrome extension that turns the technical page you're reading into source-linked explanations, interactive visualizations and quizzes. See [docs/SPEC.md](docs/SPEC.md) for the design.

## Demo

[![Watch the LearnLayer demo on YouTube](demo/thumbnail.png)](https://www.youtube.com/watch?v=o7YuD8uta50)

[Watch the demo on YouTube](https://www.youtube.com/watch?v=o7YuD8uta50)

## Setup (Windows, PowerShell)

Needs Python 3.12, Node 22 and Chrome 120 or newer. Run these from the project folder.

### 1. Backend

```powershell
python -m venv backend\.venv
```

```powershell
backend\.venv\Scripts\python -m pip install -r backend\requirements-dev.txt
```

```powershell
Copy-Item backend\.env.example backend\.env
```

Then add your key. The default AI is Google Gemini's free tier:

1. Create a free key at https://aistudio.google.com/apikey.
2. Open `backend\.env` and paste it after `GEMINI_API_KEY=`. Keep this file private.

To use Claude instead (paid), set `LEARNLAYER_PROVIDER=anthropic` and `LEARNLAYER_MODEL=claude-opus-5-6`, then `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`

To try the interface without any AI calls, set `LEARNLAYER_PROVIDER=fake`. Restart the backend after changing `.env`.

Start it by double-clicking `start-backend.bat`, or run this, and leave it running:

```powershell
backend\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

### 2. Extension

```powershell
npm --prefix extension install
```

```powershell
npm --prefix extension run build
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `extension\dist`. Pin LearnLayer to the toolbar.

## Using it

- **Explain something:** select text, right-click, **Explain with LearnLayer**. For a figure, right-click it and choose **Explain this diagram with LearnLayer**.
- **Study a page:** click the toolbar icon, **Start learning session**, then **Build the concept list**.
- **Equations:** select them, or open **Page outline** and click the equation.
- If LearnLayer says it can't read a tab, click the toolbar icon on that tab again.

## Cost, limits and privacy

Explanations, concept lists, quizzes, follow-ups and short-answer grading each call the AI. Visualizations don't. The backend logs token counts. Page content is sent only when you ask for one of these.

**Gemini free tier (default).** No charge, but limited requests per minute and per day: see https://aistudio.google.com/rate-limit. Google may use what you send and receive to improve its products, and human reviewers may read it, so use it only on public pages with nothing personal or confidential. LearnLayer asks Google not to store the interaction. You must be 18 or older, and offering the app to users in the EEA, UK or Switzerland requires the paid service. Terms: https://ai.google.dev/gemini-api/terms

The default model is `gemini-3.5-flash-lite`. If it is busy or out of quota, the backend tries `gemini-3.8-flash`, then `gemini-helium` (limited to 20 requests a day on the free tier when last seen). Set `LEARNLAYER_MODEL` in `.env` to change the first choice.

**Claude (optional).** Billed to your account. If a request is declined, the API's server-side fallback may answer with another Claude model.

## Tests

```powershell
npm --prefix extension test
```

```powershell
npm --prefix extension run typecheck
```

```powershell
Push-Location backend; .venv\Scripts\python -m pytest; Pop-Location
```

End to end, in a throwaway Chrome profile with the demo backend (needs ports 8000 and 8123 free):

```powershell
npm --prefix extension run e2e
```

## Check by hand

The automated test can't drive Chrome's own menus and side panel. After loading the extension, check that:

1. The toolbar icon opens the side panel.
2. Right-clicking a selection explains it.
3. Right-clicking a diagram explains it.
4. Clicking a quote highlights it on the page.

## Known limits

- No PDFs. For arXiv, use the HTML version.
- Pages behind a bot check or paywall can only be read once their content is visible to you.
- On pages that keep only MathML (MathJax 3), equations are rebuilt from it and may be formatted slightly differently.
