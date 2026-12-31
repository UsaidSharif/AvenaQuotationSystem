# Using one Avena data file

Open the same JSON file in desktop Chrome or Edge each time you start or refresh the app. Allow editing. Only create a new file if you are starting from scratch.

Use each form’s Save button. Status changes and other actions that update records also write directly to the file. Wait for **Saved** in the header before closing the tab. The app checks the written file before confirming. Unsubmitted form fields disappear when the page closes.

Use one editor at a time. When switching browsers, open the same file at the same path. An already open tab does not refresh automatically. If the file changed elsewhere, copy any unfinished work, reload, reopen the file and reapply your edits. If access was denied, allow editing and retry.

The app keeps no browser copy of new records, file links or drafts and creates no backups. The offline cache contains app assets only.

## Recover a quotation from the previous version

In the original browser profile at the original site, open the app with `?recover=1` appended to the home address. Select the original file. The app checks the previous browser database in read-only mode. It offers missing quotations for the same filename and company individually. Confirm only the ones you want. It skips matching IDs and quotation number/revision pairs, and leaves previous browser data untouched. It does not migrate other master data or unsaved form fields.
