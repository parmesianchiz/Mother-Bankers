# Banker's Algorithm Simulator (pastel yellow theme)

Python backend + HTML/CSS front end. No packages to install (standard library only).

    python app.py          # opens http://localhost:8000 automatically
    python app.py 5000     # or choose another port

If the port is busy, it automatically tries the next one (watch the console for the address).

Files
- `banker.py`       – the algorithm (safety check + resource-request) in pure Python
- `app.py`          – tiny web server: serves `static/` and the `/api/check`, `/api/request` endpoints
- `static/index.html`, `style.css` – layout and design
- `static/script.js` – draws the tables, calls the Python API
- `static/logo.svg`  – logo

How to use: Step 1 set processes/resources and totals -> Step 2 fill Allocation and Max
(Need and Available are computed) -> Step 3 "Check Safe State" or "Submit a request".
A granted request updates the Allocation matrix; an unsafe one is denied and rolled back.
"Load example" fills in the textbook example. "Reset Data" clears everything.

Good to know
- Always start it with `python app.py`. If the page is opened some other way (Live Server,
  `python -m http.server`, or double-clicking index.html) the app still works: it detects that the
  Python server is missing and runs the same algorithm in the browser (a small note appears under the result).
- Processes are labelled P0, P1, ... like the lecture slides (change `PBASE` in banker.py and `BASE` in script.js to 1 for P1, P2, ...).
- Each iteration picks the lowest-numbered unfinished process whose Need <= Work, then Work = Work + Allocation (same method as the slides).
- Blank cells count as 0. Only digits can be typed in the cells.

New in this version
- "i" button (upper right): asks English or Tagalog, then a guided tour that highlights each part of the page.
  It also opens by itself the first time the page is visited.
- "+" / "-" buttons for the number of processes and resources, plus a "Random" button for practice data.
- Result tabs: Summary, Step table, Matrices - choose what to see.
- "Explain how this happened" button: step-by-step explanation of the result (safety check or request),
  switchable between English (EN) and Tagalog (TL).
- Texts live in `static/i18n.js` - edit that file to change or add translations.
- Start page: after the intro, choose the number of processes/resources and their totals, then press Start to build the
  Process Table. "Edit setup" (top bar) goes back; "Reset Data" returns to the start page.
- Tutorial spotlight: the part being explained stays sharp, the rest of the page is blurred and dimmed.
- Two separate tutorials: the "i" on the start page explains only the setup (4 steps); the "i" inside the simulator explains the
  Process Table, checks, requests and results (7 steps). Each one is offered automatically the first time its page is shown.
- The start page is static: the card keeps the same size and position whatever the number of resources.
