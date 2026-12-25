# web/ - Local SW-Hub Web Console

> *"Where we're going, we don't need IIS."*

This folder contains the standalone PowerShell HTTP server (`Start-SwHubWeb.ps1`), the single-page web interface (`index.html`), and its zero-dependency frontend assets (`assets/swhub.css` and `assets/swhub.js`).

---

## How to Run

From `C:\Dev\SW-Hub`:

```powershell
# Default port (http://localhost:8085) and auto-open browser
.\web\Start-SwHubWeb.ps1 -OpenBrowser

# Custom port
.\web\Start-SwHubWeb.ps1 -Port 8086 -OpenBrowser
```

Press `Ctrl+C` in the terminal or click **Stop** in the top-right bar of the console to shut the listener down cleanly.

---

## Console Views

<details open>
  <summary><strong>Overview Dashboard & Live Health</strong></summary>
  <br />
  <img src="../docs/images/overview-hub.png" alt="SW-Hub Overview Dashboard" width="100%" />
</details>

<details>
  <summary><strong>Auto-Registered Preview / Drop-In Module Stage</strong></summary>
  <br />
  <p>Any script in <code>modules/&lt;Category&gt;/</code> with <code>#HUB_META_*</code> headers automatically appears in the sidebar and routes here until a custom UI stage is built.</p>
  <img src="../docs/images/roadmap-placeholder.png" alt="SW-Hub Placeholder Module Stage" width="100%" />
</details>

<!-- FUTURE SCREENSHOT SLOT
<details>
  <summary><strong>2-Server Dev/Prod Toggle & Telemetry KPIs</strong></summary>
  <br />
  <img src="../docs/images/hub-kpis.png" alt="Hub KPIs" width="100%" />
</details>
-->