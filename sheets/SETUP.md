# Set up the progress sheet (about 5 minutes)

This connects Spelling Star to a Google Sheet in your account. Every finished
test is copied to the sheet, the app restores her history from it on any
device, and you get two kinds of email: a reminder at about 6 pm on days with
no practice, and a summary on Sunday evening.

You only do this once.

## Where ours lives

- **The sheet:** [Spelling Star progress](https://docs.google.com/spreadsheets/d/1eW3rt_wbtfx_AQpM8hPh9ZQy-WX-Nu2Fet6lHAsGq7c/edit)
- **Its script:** [Apps Script project](https://script.google.com/u/0/home/projects/1ldFI6maLIFmwuQcacwZU5g5m1vCsJYavBVR9xtY_dolu2CPuysvGAc_Y/edit)

Both open only for the Google account that owns them. To change the script,
edit it there (or paste in a new [Code.gs](Code.gs)), then publish it as
described under "Good to know" below so the app's URL stays the same.

## 1. Make the sheet and paste in the script

1. Go to [sheets.new](https://sheets.new) to make a blank Google Sheet. Name
   it something like **Spelling Star progress**.
2. In the sheet, choose **Extensions → Apps Script**. A code editor opens in
   a new tab.
3. Delete what's in the editor, paste in the whole of
   [Code.gs](Code.gs), and click the **Save** icon.
4. Optional: in the editor's left bar, open **Project Settings** (the gear)
   and check that the **Time zone** is yours. The reminder times use it.

## 2. Give the sheet the password

1. Go back to the sheet's tab and **reload** it. After a few seconds a
   **Spelling Star** menu appears next to Help.
2. Choose **Spelling Star → Set password…**.
3. Google asks you to authorize the script. It's your own script, so choose
   your account, then **Advanced → Go to (project name)** → **Allow**. Google
   shows this warning for any script it hasn't reviewed.
4. Run **Set password…** again if needed, and type the same password she uses
   to log in to the app.

The sheet keeps only a scrambled key made from the password, never the
password itself. The **Summary**, **Tests** and **Missed** tabs appear.

## 3. Turn on the reminder emails

Choose **Spelling Star → Install reminders**. To see what the emails look
like, choose **Spelling Star → Send test emails now**. They go to your Gmail.

## 4. Publish the script as a web app

1. In the Apps Script tab, click **Deploy → New deployment**.
2. Click the gear next to **Select type** and choose **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**. "Anyone" is needed
   because her iPad isn't signed in to your Google account. The password key
   is what protects the scores.
4. Click **Deploy**, then copy the **Web app URL**. It starts with
   `https://script.google.com/macros/s/` and ends with `/exec`.

## 5. Give the URL to the app

In a terminal, run this and paste the URL when it asks:

```bash
gh secret set SHEETS_URL --repo johnisanerd/spelling-star
```

Then redeploy the site:

```bash
gh workflow run deploy.yml --repo johnisanerd/spelling-star
```

## 6. Log in once on each device

After the deploy finishes (about a minute), open the app on her iPad. It asks
for the password once more, which makes the device's key. Her earlier tests
upload to the sheet by themselves. **Settings → Progress sheet** shows whether
everything is saved.

## Good to know

- **Changing the script later:** after you paste a new `Code.gs`, choose
  **Deploy → Manage deployments**, edit the existing deployment, and set
  **Version: New version**. That keeps the same URL. A *new* deployment would
  get a new URL, and then you'd need to repeat step 5.
- **Changing the app password:** after you update the `SPELLING_PASSWORD`
  secret, run **Spelling Star → Set password…** in the sheet with the new
  password too.
- **Deleting tests:** "Erase all progress" in the app clears only that
  device, and the tests come back from the sheet. To remove a test for good,
  delete its row on the **Tests** tab (and its rows on **Missed**).
- **To stop the emails,** delete them under **Triggers** (the alarm clock
  icon) in Apps Script. **Install reminders** turns them back on.
