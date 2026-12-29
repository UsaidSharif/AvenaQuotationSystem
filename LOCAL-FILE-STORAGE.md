# Working data and backups in v2.3

Each browser profile keeps one working session per site in IndexedDB. It includes company and bank details, master data and saved quotations. Switching browser profiles, computers or site addresses does not transfer that session.

## Save and recover

- Save your edits before closing. **Close session** keeps saved records and the current disk link. Choose **Resume saved session** to reopen them.
- **Download backup** exports a complete JSON copy. Keep dated copies outside the browser, especially before clearing site data or replacing a session. The quotation CSV is only a register.
- **Open existing data file** and **Import other file** validate the selected JSON before asking to replace the working session. Confirming replaces the previous browser copy, including a closed session. The imported file stays unlinked.
- **Create new data file** starts a browser session with demo records. To create a disk copy, use **Link disk file** or **Download backup**.

## Optional disk copy

Use **Data File & Backups → Link disk file** in Chrome or Edge on HTTPS or localhost. Select a new file or a file you intend to overwrite. Linking writes the browser copy to disk. To read an existing file, import it first.

The browser and disk save times are separate. If a disk update fails, the browser copy remains available. Retry with **Save now** or download a backup. Avoid editing the linked JSON externally while working.

## Upgrading and working in several tabs

Close older versions in other tabs before using v2.3. Older browser sessions remain available. For safety, v2.3 ignores disk links created by earlier releases. Check your records and link the intended file again.

If another tab saves first, a stale tab cannot overwrite its changes. Copy any unsaved edits, reload, and reapply them to the current records. This protection applies within the same browser profile and site.
