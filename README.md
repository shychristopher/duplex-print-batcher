# Duplex Print Batch Studio

Duplex turns a long document into paired Odd and Even PDFs for smaller manual two-sided print runs. Files are processed in your browser.

1. Add a document and continue once Duplex verifies it and shows its printable page count.
2. Duplex sets the number of physical sheets per batch based on printable page count. A 1,000-page document starts with 50 sheets per batch across 10 pairs. Adjust the size if needed and set the even pass to **Forward** or **Reverse**. Select a pair to preview the first page of each pass. Use **Try a sample** with a two-sheet batch to check your printer’s feed direction and orientation.
3. Scroll through **Document pages** or use **Go to page** to jump by original page number. Use the controls above each page to include or skip it and choose its color treatment. **Remove dark backgrounds** turns broad dark areas white and darkens enclosed light lettering. Individual page edits apply automatically. Check the live preview, especially on photos or mixed backgrounds. Use the bulk controls above the viewer to apply one setting to **All pages** or a **Page range**. After edits are applied, skipped pages are removed before pairing and treated pages are rendered as printable images.
4. Continue to the download stage. The passes are numbered in print order: Batch 1 Odd, Batch 2 Even, Batch 3 Odd, and so on. Choose **Print** beside a batch to open the actual PDF, then use the PDF viewer’s Print command. Mark each batch **Done** once it prints. You can also download individual PDFs or the full ZIP. Print single-sided and reload the stack after each odd batch before printing the next even batch.
5. Leave any printer setting that skips blank pages turned off. If the document ends on an odd page, the app generates a blank back so both passes have the same number of sheets.

PDF imports retain the printable page layout and dimensions. DOCX, RTF, and TXT imports use a plain-text layout on US Letter. Export those documents to PDF first to retain original pagination, images, and formatting. Encrypted PDFs must be unlocked before import.

## Development

Use Node 24 or newer.

```sh
npm ci
npm run dev
npm test
npm run build
```

## GitHub Pages

Under **Settings → Pages**, select **GitHub Actions** as the source. The included workflow tests and deploys the static build on pushes to `main`. The build also supports deployment in a repository subdirectory and needs no backend.
